import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkCircuit, describeAnalysis, describeComponent, parseProbe } from "../../circuit/circuit";
import { buildPlot, measure, traces, type Measurement, type PlotSpec } from "../../circuit/measure";
import { writeNetlist } from "../../circuit/netlist";
import { parseRaw, RawError } from "../../circuit/raw";
import { formatEng, parseQuantity } from "../../circuit/units";
import { findNgspice, NGSPICE_HELP, solve, type Ngspice, type SolveResult } from "./ngspice";

/**
 * v0.13: circuit simulation as a service (independent of MCP, like the FEM service): a circuit document is checked,
 * written as a netlist, solved by ngspice, measured, and remembered — so "make R1 22k" changes the circuit on the bench
 * instead of rebuilding it, and the result says what changed.
 */
export interface CircuitRequest {
  circuit?: unknown;
  /** Changes to the circuit on the bench: { "R1": "22k", "Vg.wave.duty": 0.4 } (an id alone is its value). */
  set?: Record<string, unknown>;
  analysis?: unknown;
  probes?: unknown;
  /** The part of a transient to measure over (default: all that was kept). */
  measure?: { from?: unknown; to?: unknown };
}
export interface CircuitReply { ok: boolean; message: string; data: Record<string, unknown>; plot?: PlotSpec; title?: string; readings?: string[] }

interface Bench { document: Record<string, unknown>; last?: { analysis: string; probes: string[]; measurements: Record<string, Record<string, number>> } }
const BENCH_FILE = "bench.json";
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const round = (value: number) => Number(value.toPrecision(6));

export interface CircuitServiceOptions {
  root: string; env?: NodeJS.ProcessEnv;
  /** The solver (injectable for tests): find it, and run a netlist. */
  find?: () => Promise<Ngspice | null>;
  solve?: (ngspice: Ngspice, netlist: string) => Promise<SolveResult>;
}

export class CircuitService {
  constructor(private readonly options: CircuitServiceOptions) {}

  private readonly find = () => this.options.find ? this.options.find() : findNgspice(this.options.env);

  async status(): Promise<{ available: boolean; version?: string; path?: string; help?: string }> {
    const ngspice = await this.find();
    return ngspice ? { available: true, version: ngspice.version, path: ngspice.path } : { available: false, help: NGSPICE_HELP };
  }

  /**
   * v0.17: a number of the last circuit run for a field study — what a component dissipates (the mean of p(X) over a
   * transient, or its value at the operating point) or the current that heats a conductor (the RMS of i(X)). Only what
   * the run measured: a probe it did not have is asked for, never estimated.
   */
  reading(reference: string, want: "power" | "current"): { ok: true; value: number; unit: "W" | "A"; probe: string; words: string } | { ok: false; message: string } {
    const bench = this.bench();
    const name = typeof bench?.document.name === "string" ? bench.document.name.slice(0, 60) : "the circuit";
    if (!bench?.last) return { ok: false, message: "no-circuit-result: no circuit has been simulated yet (simulate circuit), so there is no number to take from it." };
    const kind = want === "power" ? "p" : "i";
    const text = /^[A-Za-z0-9_]+$/.test(reference.trim()) ? `${kind}(${reference.trim()})` : reference.trim();
    const probe = parseProbe(text);
    if (!probe || probe.kind !== kind) return { ok: false, message: `circuit-reference: ${want === "power" ? "a heat source takes a power: p(R1), or the component's id" : "a terminal current takes a current: i(L1), or the component's id"} (got "${reference.slice(0, 40)}").` };
    const key = Object.keys(bench.last.measurements).find(k => k.toLowerCase() === probe.text.toLowerCase());
    if (!key) return { ok: false, message: `circuit-reference: the last run of ${name} did not measure ${probe.text} (it has ${Object.keys(bench.last.measurements).join(", ") || "no probes"}). Run the circuit with ${probe.text} among its probes, then set this again.` };
    const values = bench.last.measurements[key], analysis = bench.last.analysis;
    if (analysis !== "tran" && analysis !== "op") return { ok: false, message: `circuit-reference: the last run of ${name} was a ${analysis} analysis, which has no single ${want}; run a transient (tran) or the operating point (op).` };
    const value = analysis === "op" ? (want === "power" ? values.value : Math.abs(values.value)) : want === "power" ? values.mean : values.rms;
    if (!Number.isFinite(value)) return { ok: false, message: `circuit-reference: ${key} has no ${want === "power" ? "mean" : "RMS"} in the last run.` };
    if (!(value > 0)) return { ok: false, message: `circuit-reference: ${key} is ${formatEng(value, want === "power" ? "W" : "A")}${want === "power" ? " — it delivers power rather than dissipating it, so it is not a heat source" : ""}.` };
    const how = analysis === "op" ? "at the operating point" : want === "power" ? "mean over the transient" : "RMS over the transient";
    return { ok: true, value: Number(value.toPrecision(6)), unit: want === "power" ? "W" : "A", probe: key, words: `${key} of ${name}, ${how}` };
  }

  private bench(): Bench | null {
    try { const value: unknown = JSON.parse(readFileSync(join(this.options.root, BENCH_FILE), "utf8")); return isRecord(value) && isRecord(value.document) ? value as unknown as Bench : null; } catch { return null; }
  }
  private keep(bench: Bench) {
    mkdirSync(this.options.root, { recursive: true, mode: 0o700 });
    writeFileSync(join(this.options.root, BENCH_FILE), JSON.stringify(bench), { mode: 0o600 });
  }

  /** The circuit on the bench with a request's changes applied (to the host's own document, so they are checked like any other). */
  private revise(base: Record<string, unknown>, request: CircuitRequest): { document: Record<string, unknown> } | { problem: string } {
    const document = structuredClone(base);
    const components = Array.isArray(document.components) ? document.components as unknown[] : [];
    for (const [key, value] of Object.entries(request.set ?? {})) {
      const [id, ...path] = key.split(".");
      const component = components.find(c => isRecord(c) && typeof c.id === "string" && c.id.toLowerCase() === id.toLowerCase()) as Record<string, unknown> | undefined;
      if (!component) return { problem: `set: there is no component "${id}" (components: ${components.map(c => isRecord(c) ? String(c.id) : "?").slice(0, 30).join(", ")})` };
      const fields = path.length ? path : ["value"];
      if (!path.length && !["resistor", "capacitor", "inductor"].includes(String(component.type))) return { problem: `set: say which field of ${id} to change, e.g. "${id}.dc" or "${id}.wave.duty"` };
      if (fields.some(field => !/^[a-z_][a-z0-9_]{0,23}$/i.test(field) || ["__proto__", "constructor", "prototype"].includes(field)) || fields.length > 3) return { problem: `set: "${key}" is not a field path` };
      let target = component;
      for (const field of fields.slice(0, -1)) { if (!isRecord(target[field])) return { problem: `set: ${id} has no ${field} to change` }; target = target[field] as Record<string, unknown>; }
      target[fields[fields.length - 1]] = value;
    }
    if (request.analysis !== undefined) document.analysis = request.analysis;
    if (request.probes !== undefined) document.probes = request.probes;
    return { document };
  }

  async handle(request: CircuitRequest): Promise<CircuitReply> {
    const refuse = (message: string, data: Record<string, unknown> = {}): CircuitReply => ({ ok: false, message, data });
    const bench = this.bench();
    let document: Record<string, unknown>;
    if (request.circuit !== undefined) {
      if (!isRecord(request.circuit)) return refuse("circuit-invalid: circuit must be an object: { name, components, analysis, probes }. Nothing was simulated.");
      const revised = this.revise(request.circuit, request);
      if ("problem" in revised) return refuse(`circuit-invalid: ${revised.problem}. Nothing was simulated.`);
      document = revised.document;
    } else {
      if (!bench) return refuse("no-circuit: there is no circuit on the bench yet: give circuit ({ name, components, analysis, probes }). Nothing was simulated.");
      if (!request.set && request.analysis === undefined && request.probes === undefined && !request.measure) return refuse("nothing-to-do: give set (changes), analysis, probes or measure for the circuit on the bench, or a new circuit.");
      const revised = this.revise(bench.document, request);
      if ("problem" in revised) return refuse(`circuit-invalid: ${revised.problem}. Nothing was changed or simulated.`);
      document = revised.document;
    }
    const checked = checkCircuit(document);
    if (!checked.ok) {
      const list = checked.issues.map((issue, i) => `${i + 1}. ${issue.where}: ${issue.problem}`).join(" ");
      return refuse(`circuit-invalid: ${checked.issues.length} problem${checked.issues.length > 1 ? "s" : ""} — ${list} Fix these and send it again; nothing was simulated, and the circuit on the bench is unchanged.`, { issues: checked.issues });
    }
    const circuit = checked.circuit;
    let window: { from?: number; to?: number } | undefined;
    if (request.measure) {
      const from = request.measure.from === undefined ? undefined : parseQuantity(request.measure.from, "time"), to = request.measure.to === undefined ? undefined : parseQuantity(request.measure.to, "time");
      if (from === null || to === null || circuit.analysis.type !== "tran" || (from !== undefined && to !== undefined && !(to > from))) return refuse("circuit-invalid: measure takes from and to (times, from < to) and applies to a transient analysis. Nothing was simulated.");
      window = { ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) };
    }
    const ngspice = await this.find();
    if (!ngspice) return refuse(`backend-unavailable: ${NGSPICE_HELP} The circuit was checked (${circuit.components.length} components) but not simulated: say so, and never estimate the result.`);
    const netlist = writeNetlist(circuit);
    const solved = await (this.options.solve ?? solve)(ngspice, netlist.text);
    const words = circuit.components.map(describeComponent);
    if (!solved.ok) return refuse(`${solved.code}: ${solved.message} Nothing is shown; the circuit on the bench is unchanged.`, { circuit: circuit.name, components: words.slice(0, 40) });
    let measurements: Measurement[], plot: PlotSpec | null, points: number;
    try {
      const raw = parseRaw(solved.raw), list = traces(raw, netlist, circuit.analysis);
      points = raw.points;
      if (!points) return refuse("no-output: the solver returned no points. Nothing is shown.");
      measurements = measure(list, circuit.analysis, window);
      plot = buildPlot(circuit, list, measurements, [...solved.warnings, ...checked.notes], words);
    } catch (error) {
      return refuse(`output-unreadable: ${error instanceof RawError || error instanceof Error ? error.message : "the solver's output could not be read"}. Nothing is shown.`);
    }
    const analysis = describeAnalysis(circuit.analysis);
    // What changed since the last run of the same kind, for "make R1 22k": the same reading before and after.
    const previous = bench?.last && bench.last.analysis === circuit.analysis.type && request.circuit === undefined ? bench.last.measurements : null;
    const values = Object.fromEntries(measurements.map(m => [m.probe, Object.fromEntries(Object.entries(m.values).map(([k, v]) => [k, round(v)]))]));
    this.keep({ document, last: { analysis: circuit.analysis.type, probes: circuit.probes, measurements: values } });
    const data: Record<string, unknown> = {
      circuit: circuit.name, analysis, solver: `ngspice ${ngspice.version}`, points, seconds: Math.round(solved.seconds * 100) / 100,
      components: words.length > 40 ? [...words.slice(0, 40), `…and ${words.length - 40} more`] : words,
      measurements: measurements.map(m => ({ probe: m.probe, unit: m.unit, ...values[m.probe] })),
      ...(previous ? { before: Object.fromEntries(Object.entries(previous).filter(([probe]) => values[probe])) } : {}),
      ...(solved.warnings.length ? { warnings: solved.warnings } : {}),
      ...(checked.notes.length ? { notes: checked.notes } : {}),
    };
    const readings = measurements.map(m => m.text);
    const message = `Simulated "${circuit.name}" with ngspice ${ngspice.version}: ${analysis} (${points.toLocaleString("en")} points, ${data.seconds} s). ${readings.join(". ")}.`
      + `${solved.warnings.length ? ` WARNING: ${solved.warnings.join(" ")}` : ""}${checked.notes.length ? ` ${checked.notes.join(" ")}` : ""}`
      + `${previous ? " `before` has the same readings from the previous run: say what changed." : ""}`
      + " These numbers are the solver's; report them as computed, with their units, and say what the models are (ideal parts unless parameters were given).";
    return { ok: true, message, data, ...(plot ? { plot } : {}), title: circuit.name, readings };
  }
}
