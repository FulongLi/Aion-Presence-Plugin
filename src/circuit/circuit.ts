import { formatEng, parseQuantity, type QuantityKind } from "./units";

/**
 * Circuits (v0.13): a circuit is data the host writes — components, the nodes they join, their values — and one
 * analysis to run. Aion checks it, writes the netlist itself and gives it to ngspice on the user's machine; nothing the
 * host writes is ever netlist text, so no solver directive, file include or shell command can ride in on a value.
 *
 * Pure: the document, its checker and the words that say back what was understood. src/circuit/netlist.ts writes the
 * netlist, src/host/circuit runs the solver.
 */
export const CIRCUIT_LIMITS = { components: 200, nodes: 120, id: 12, node: 12, name: 60, pwl: 200, probes: 8, points: 200_000, steps: 2_000_000, sweep: 2_001, decades: 12 } as const;

export const COMPONENT_TYPES = ["resistor", "capacitor", "inductor", "coupling", "vsource", "isource", "diode", "switch", "mosfet", "bjt", "opamp", "vcvs", "vccs"] as const;
export type ComponentType = typeof COMPONENT_TYPES[number];
export const ANALYSIS_TYPES = ["op", "dc", "ac", "tran"] as const;
export type AnalysisType = typeof ANALYSIS_TYPES[number];

export type Wave =
  | { kind: "sine"; offset: number; amplitude: number; frequency: number; delay: number; phase: number }
  | { kind: "pulse"; low: number; high: number; period: number; width: number; rise: number; fall: number; delay: number }
  | { kind: "pwl"; points: [number, number][] };

/** A component as Aion understood it: every value in SI units. `params` are the numbers of its kind (see SPEC). */
export interface Component {
  id: string; type: ComponentType;
  /** The nodes it joins, in its kind's order (a diode: anode, cathode; a MOSFET: drain, gate, source; an op-amp: +, −, out). */
  nodes: string[];
  /** The two nodes whose voltage controls it (switch, vcvs, vccs). */
  control?: [string, string];
  params: Record<string, number>;
  /** A named variant: a diode's preset, a transistor's polarity or channel. */
  variant?: string;
  wave?: Wave;
  /** coupling: the two inductors it couples. */
  inductors?: [string, string];
}

export type Analysis =
  | { type: "op" }
  | { type: "dc"; source: string; from: number; to: number; step: number }
  | { type: "ac"; from: number; to: number; pointsPerDecade: number }
  | { type: "tran"; stop: number; step: number; start: number; maxStep?: number; uic: boolean };

export interface Circuit { name: string; components: Component[]; analysis: Analysis; probes: string[] }

type Field = { kind: QuantityKind; required?: boolean; fallback?: number; positive?: boolean; nonNegative?: boolean; min?: number; max?: number };
interface Spec { letter: string; nodes: number; nodeNames: string[]; control?: boolean; fields: Record<string, Field>; variants?: readonly string[]; variantKey?: string; wave?: QuantityKind }

export const DIODE_PRESETS: Record<string, Record<string, number>> = {
  /** Generic values, not a part: a silicon junction, a Schottky barrier, and a near-ideal diode for idealised converters. */
  silicon: { is: 1e-14, n: 1, rs: 0.05 },
  schottky: { is: 1e-7, n: 1.05, rs: 0.03 },
  ideal: { is: 1e-12, n: 0.05, rs: 0.001 },
};

export const SPEC: Record<ComponentType, Spec> = {
  resistor: { letter: "R", nodes: 2, nodeNames: ["a", "b"], fields: { value: { kind: "resistance", required: true, positive: true } } },
  capacitor: { letter: "C", nodes: 2, nodeNames: ["+", "−"], fields: { value: { kind: "capacitance", required: true, positive: true }, ic: { kind: "voltage" } } },
  inductor: { letter: "L", nodes: 2, nodeNames: ["a", "b"], fields: { value: { kind: "inductance", required: true, positive: true }, ic: { kind: "current" } } },
  coupling: { letter: "K", nodes: 0, nodeNames: [], fields: { k: { kind: "number", required: true, positive: true, max: 1 } } },
  vsource: { letter: "V", nodes: 2, nodeNames: ["+", "−"], fields: { dc: { kind: "voltage" }, ac: { kind: "voltage", nonNegative: true }, ac_phase: { kind: "number", min: -360, max: 360 } }, wave: "voltage" },
  isource: { letter: "I", nodes: 2, nodeNames: ["from", "to"], fields: { dc: { kind: "current" }, ac: { kind: "current", nonNegative: true }, ac_phase: { kind: "number", min: -360, max: 360 } }, wave: "current" },
  diode: { letter: "D", nodes: 2, nodeNames: ["anode", "cathode"], variants: Object.keys(DIODE_PRESETS), variantKey: "model",
    fields: { is: { kind: "current", positive: true }, n: { kind: "number", positive: true, max: 10 }, rs: { kind: "resistance", nonNegative: true }, cjo: { kind: "capacitance", nonNegative: true }, bv: { kind: "voltage", positive: true } } },
  switch: { letter: "S", nodes: 2, nodeNames: ["a", "b"], control: true,
    fields: { on_resistance: { kind: "resistance", fallback: 0.01, positive: true }, off_resistance: { kind: "resistance", fallback: 1e6, positive: true }, threshold: { kind: "voltage", fallback: 0.5 }, hysteresis: { kind: "voltage", fallback: 0, nonNegative: true } } },
  mosfet: { letter: "M", nodes: 3, nodeNames: ["drain", "gate", "source"], variants: ["n", "p"], variantKey: "channel",
    fields: { vto: { kind: "voltage" }, kp: { kind: "number", positive: true }, rds_on: { kind: "resistance", positive: true }, vgs_on: { kind: "voltage" }, lambda: { kind: "number", fallback: 0, nonNegative: true } } },
  bjt: { letter: "Q", nodes: 3, nodeNames: ["collector", "base", "emitter"], variants: ["npn", "pnp"], variantKey: "polarity",
    fields: { bf: { kind: "number", fallback: 100, positive: true }, is: { kind: "current", fallback: 1e-14, positive: true }, vaf: { kind: "voltage", positive: true } } },
  opamp: { letter: "B", nodes: 3, nodeNames: ["in+", "in−", "out"],
    fields: { gain: { kind: "number", fallback: 1e5, positive: true }, rail_high: { kind: "voltage" }, rail_low: { kind: "voltage" }, output_resistance: { kind: "resistance", fallback: 1, positive: true } } },
  vcvs: { letter: "E", nodes: 2, nodeNames: ["+", "−"], control: true, fields: { gain: { kind: "number", required: true } } },
  vccs: { letter: "G", nodes: 2, nodeNames: ["from", "to"], control: true, fields: { gain: { kind: "conductance", required: true } } },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const ID = /^[A-Za-z][A-Za-z0-9]{0,11}$/;
const NODE = /^[A-Za-z0-9][A-Za-z0-9_]{0,11}$/;
const GROUND = /^(?:0|gnd|ground)$/i;
export const nodeName = (value: string) => GROUND.test(value) ? "0" : value.toLowerCase();

export interface CircuitIssue { where: string; problem: string }
export type CircuitCheck = { ok: true; circuit: Circuit; notes: string[] } | { ok: false; issues: CircuitIssue[] };

function checkWave(value: unknown, kind: QuantityKind, where: string, issues: CircuitIssue[]): Wave | undefined {
  const bad = (problem: string) => { issues.push({ where, problem }); return undefined; };
  if (!isRecord(value)) return bad("wave must be { kind: \"sine\" | \"pulse\" | \"pwl\", … }");
  const q = (key: string, k: QuantityKind, fallback?: number) => {
    if (value[key] === undefined) { if (fallback === undefined) issues.push({ where, problem: `wave.${key} is required` }); return fallback ?? 0; }
    const n = parseQuantity(value[key], k);
    if (n === null) { issues.push({ where, problem: `wave.${key}: "${String(value[key]).slice(0, 20)}" is not a ${k}` }); return 0; }
    return n;
  };
  const allow = (keys: string[]) => { for (const key of Object.keys(value)) if (key !== "kind" && !keys.includes(key)) issues.push({ where, problem: `wave.${key} is not a field of a ${String(value.kind)} wave (${keys.join(", ")})` }); };
  if (value.kind === "sine") {
    allow(["offset", "amplitude", "frequency", "delay", "phase"]);
    const wave: Wave = { kind: "sine", offset: q("offset", kind, 0), amplitude: q("amplitude", kind), frequency: q("frequency", "frequency"), delay: q("delay", "time", 0), phase: q("phase", "number", 0) };
    if (!(wave.frequency > 0)) issues.push({ where, problem: "wave.frequency must be greater than zero" });
    return wave;
  }
  if (value.kind === "pulse") {
    allow(["low", "high", "period", "duty", "width", "rise", "fall", "delay"]);
    const period = q("period", "time");
    if (!(period > 0)) { issues.push({ where, problem: "wave.period must be greater than zero" }); return undefined; }
    const rise = q("rise", "time", period / 1000), fall = q("fall", "time", period / 1000);
    if (value.duty !== undefined && value.width !== undefined) issues.push({ where, problem: "give wave.duty (0–1) or wave.width (a time), not both" });
    const duty = value.duty === undefined ? null : parseQuantity(value.duty, "number");
    if (value.duty !== undefined && (duty === null || duty <= 0 || duty >= 1)) issues.push({ where, problem: "wave.duty must be between 0 and 1 (0.5 is half the period)" });
    // The width is the time at the high level; duty counts from mid-rise to mid-fall, as a designer means it.
    const width = value.width !== undefined ? q("width", "time") : Math.max(0, (duty ?? 0.5) * period - (rise + fall) / 2);
    if (rise < 0 || fall < 0 || width < 0 || rise + width + fall > period) issues.push({ where, problem: "the pulse's rise, width and fall do not fit in its period" });
    return { kind: "pulse", low: q("low", kind, 0), high: q("high", kind), period, width, rise: Math.max(rise, period * 1e-9), fall: Math.max(fall, period * 1e-9), delay: q("delay", "time", 0) };
  }
  if (value.kind === "pwl") {
    allow(["points"]);
    const raw = value.points;
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > CIRCUIT_LIMITS.pwl) return bad(`wave.points must be 2–${CIRCUIT_LIMITS.pwl} [time, value] pairs`);
    const points: [number, number][] = [];
    for (const [i, pair] of raw.entries()) {
      const t = Array.isArray(pair) && pair.length === 2 ? parseQuantity(pair[0], "time") : null, v = Array.isArray(pair) && pair.length === 2 ? parseQuantity(pair[1], kind) : null;
      if (t === null || v === null) return bad(`wave.points[${i}] must be [time, value]`);
      if (t < 0 || (i > 0 && t <= points[i - 1][0])) return bad(`wave.points[${i}]: times must increase from zero`);
      points.push([t, v]);
    }
    return { kind: "pwl", points };
  }
  return bad("wave.kind must be sine, pulse or pwl");
}

function checkComponent(value: unknown, index: number, issues: CircuitIssue[]): Component | null {
  const at = `components[${index}]`;
  if (!isRecord(value)) { issues.push({ where: at, problem: "must be an object: { id, type, nodes, … }" }); return null; }
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const where = id || at;
  if (!ID.test(id)) { issues.push({ where: at, problem: `id must be a letter then up to ${CIRCUIT_LIMITS.id - 1} letters or digits, e.g. "R1"` }); return null; }
  if (typeof value.type !== "string" || !(COMPONENT_TYPES as readonly string[]).includes(value.type)) { issues.push({ where, problem: `type must be one of ${COMPONENT_TYPES.join(", ")}` }); return null; }
  const type = value.type as ComponentType, spec = SPEC[type];
  const allowed = ["id", "type", ...(spec.nodes ? ["nodes"] : []), ...(spec.control ? ["control"] : []), ...Object.keys(spec.fields), ...(spec.variantKey ? [spec.variantKey] : []), ...(spec.wave ? ["wave"] : []), ...(type === "coupling" ? ["inductors"] : [])];
  for (const key of Object.keys(value)) if (!allowed.includes(key)) issues.push({ where, problem: `${key} is not a field of a ${type} (${allowed.slice(2).join(", ")})` });
  const before = issues.length;
  const nodes: string[] = [];
  if (spec.nodes) {
    if (!Array.isArray(value.nodes) || value.nodes.length !== spec.nodes || !value.nodes.every(n => (typeof n === "string" || typeof n === "number") && NODE.test(String(n)))) {
      issues.push({ where, problem: `nodes must be ${spec.nodes} node names in the order [${spec.nodeNames.join(", ")}] (letters, digits, _; "0" or "gnd" is ground)` });
    } else nodes.push(...value.nodes.map(n => nodeName(String(n))));
  }
  let control: [string, string] | undefined;
  if (spec.control) {
    if (!Array.isArray(value.control) || value.control.length !== 2 || !value.control.every(n => (typeof n === "string" || typeof n === "number") && NODE.test(String(n)))) issues.push({ where, problem: "control must be the two nodes whose voltage controls it: [+, −]" });
    else control = [nodeName(String(value.control[0])), nodeName(String(value.control[1]))];
  }
  const params: Record<string, number> = {};
  for (const [key, field] of Object.entries(spec.fields)) {
    if (value[key] === undefined) {
      if (field.required) issues.push({ where, problem: `${key} is required (a ${field.kind})` });
      else if (field.fallback !== undefined) params[key] = field.fallback;
      continue;
    }
    const n = parseQuantity(value[key], field.kind);
    if (n === null) { issues.push({ where, problem: `${key}: "${String(value[key]).slice(0, 20)}" is not a ${field.kind} (e.g. ${field.kind === "resistance" ? "\"10k\"" : field.kind === "capacitance" ? "\"100n\"" : field.kind === "time" ? "\"5 ms\"" : "a number"})` }); continue; }
    if ((field.positive && !(n > 0)) || (field.nonNegative && n < 0) || (field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max)) { issues.push({ where, problem: `${key} = ${n} is out of range` }); continue; }
    params[key] = n;
  }
  let variant: string | undefined;
  if (spec.variantKey) {
    const given = value[spec.variantKey];
    if (given !== undefined && (typeof given !== "string" || !spec.variants!.includes(given))) issues.push({ where, problem: `${spec.variantKey} must be one of ${spec.variants!.join(", ")}` });
    else variant = (given as string | undefined) ?? spec.variants![0];
  }
  const wave = spec.wave && value.wave !== undefined ? checkWave(value.wave, spec.wave, where, issues) : undefined;
  let inductors: [string, string] | undefined;
  if (type === "coupling") {
    if (!Array.isArray(value.inductors) || value.inductors.length !== 2 || !value.inductors.every(n => typeof n === "string" && ID.test(n)) || value.inductors[0] === value.inductors[1]) issues.push({ where, problem: "inductors must name the two inductors it couples, e.g. [\"L1\", \"L2\"]" });
    else inductors = [value.inductors[0] as string, value.inductors[1] as string];
  }
  if (type === "diode" && variant) for (const [key, n] of Object.entries(DIODE_PRESETS[variant])) params[key] ??= n;
  if (type === "mosfet") {
    const p = variant === "p";
    params.vto ??= p ? -3 : 3;
    if ((params.vto < 0) !== p && params.vto !== 0) issues.push({ where, problem: `vto must be ${p ? "negative for a p-channel" : "positive for an n-channel"} MOSFET` });
    if (params.kp !== undefined && params.rds_on !== undefined) issues.push({ where, problem: "give kp (A/V²) or rds_on with vgs_on, not both" });
    if (params.rds_on !== undefined) {
      // On-resistance of a level-1 device deep in the linear region: 1 / (kp · (Vgs − Vto)).
      const vgs = params.vgs_on ?? (p ? -10 : 10), drive = Math.abs(vgs - params.vto);
      if (!(drive > 0.1) || (vgs < params.vto) !== p) issues.push({ where, problem: "vgs_on must drive the gate beyond vto" });
      else params.kp = 1 / (params.rds_on * drive);
      params.vgs_on = vgs;
    }
    params.kp ??= 2;
  }
  if (type === "opamp" && (params.rail_high === undefined) !== (params.rail_low === undefined)) issues.push({ where, problem: "give both rail_high and rail_low, or neither (an unlimited output)" });
  if (type === "opamp" && params.rail_high !== undefined && !(params.rail_high > params.rail_low)) issues.push({ where, problem: "rail_high must be above rail_low" });
  if ((type === "vsource" || type === "isource") && params.dc === undefined && params.ac === undefined && !wave) issues.push({ where, problem: "a source needs dc, ac or a wave" });
  if (issues.length > before) return null;
  return { id, type, nodes, ...(control ? { control } : {}), params, ...(variant ? { variant } : {}), ...(wave ? { wave } : {}), ...(inductors ? { inductors } : {}) };
}

/** A probe as the host writes it: v(node), v(a,b), i(ID) or p(ID). */
export type Probe = { kind: "v"; a: string; b?: string; text: string } | { kind: "i" | "p"; id: string; text: string };
export function parseProbe(text: string): Probe | null {
  const match = /^\s*([vip])\(\s*([A-Za-z0-9_]+)\s*(?:,\s*([A-Za-z0-9_]+)\s*)?\)\s*$/i.exec(text);
  if (!match) return null;
  const kind = match[1].toLowerCase() as "v" | "i" | "p";
  if (kind === "v") { const a = nodeName(match[2]), b = match[3] ? nodeName(match[3]) : undefined; return { kind, a, ...(b ? { b } : {}), text: `v(${a}${b ? `,${b}` : ""})` }; }
  return match[3] ? null : { kind, id: match[2], text: `${kind}(${match[2]})` };
}

/** Components whose current ngspice reports as one number (an op-amp is several elements; a coupling carries none). */
export const HAS_CURRENT: readonly ComponentType[] = ["resistor", "capacitor", "inductor", "vsource", "isource", "diode", "switch", "mosfet", "bjt", "vcvs", "vccs"];

function checkAnalysis(value: unknown, components: Component[], issues: CircuitIssue[]): Analysis | null {
  const where = "analysis";
  const bad = (problem: string) => { issues.push({ where, problem }); return null; };
  if (!isRecord(value) || typeof value.type !== "string" || !(ANALYSIS_TYPES as readonly string[]).includes(value.type)) return bad(`analysis.type must be one of ${ANALYSIS_TYPES.join(", ")} (op: the DC operating point; dc: a sweep; ac: a frequency response; tran: over time)`);
  const allow = (keys: string[]) => { for (const key of Object.keys(value)) if (key !== "type" && !keys.includes(key)) issues.push({ where, problem: `${key} is not a field of a ${String(value.type)} analysis (${keys.join(", ") || "none"})` }); };
  const q = (key: string, kind: QuantityKind, fallback?: number): number => {
    if (value[key] === undefined) { if (fallback === undefined) issues.push({ where, problem: `${key} is required` }); return fallback ?? NaN; }
    const n = parseQuantity(value[key], kind);
    if (n === null) issues.push({ where, problem: `${key}: "${String(value[key]).slice(0, 20)}" is not a ${kind}` });
    return n ?? NaN;
  };
  switch (value.type) {
    case "op": allow([]); return { type: "op" };
    case "dc": {
      allow(["source", "from", "to", "step"]);
      const source = components.find(c => c.id === value.source && (c.type === "vsource" || c.type === "isource"));
      if (!source) return bad("dc.source must name a voltage or current source of the circuit");
      const kind = source.type === "vsource" ? "voltage" : "current";
      const from = q("from", kind), to = q("to", kind);
      const step = value.step === undefined ? (to - from) / 100 : q("step", kind);
      if (!(Number.isFinite(from) && Number.isFinite(to) && Number.isFinite(step))) return null;
      if (from === to || step === 0 || Math.sign(step) !== Math.sign(to - from)) return bad("the sweep needs from ≠ to and a step toward to");
      if (Math.abs((to - from) / step) > CIRCUIT_LIMITS.sweep) return bad(`the sweep has more than ${CIRCUIT_LIMITS.sweep} points: use a larger step`);
      return { type: "dc", source: source.id, from, to, step };
    }
    case "ac": {
      allow(["from", "to", "points_per_decade"]);
      const from = q("from", "frequency"), to = q("to", "frequency"), points = q("points_per_decade", "number", 20);
      if (!(from > 0 && to > from)) return bad("ac needs 0 < from < to (frequencies)");
      if (!(Number.isInteger(points) && points >= 2 && points <= 100)) return bad("points_per_decade must be a whole number from 2 to 100");
      if (Math.log10(to / from) > CIRCUIT_LIMITS.decades) return bad(`at most ${CIRCUIT_LIMITS.decades} decades`);
      if (!components.some(c => (c.type === "vsource" || c.type === "isource") && (c.params.ac ?? 0) > 0)) return bad("an ac analysis needs a source with ac (its small-signal amplitude, usually 1)");
      return { type: "ac", from, to, pointsPerDecade: points };
    }
    default: {
      allow(["stop", "step", "start", "max_step", "uic"]);
      const stop = q("stop", "time"), start = q("start", "time", 0);
      const step = value.step === undefined ? stop / 1000 : q("step", "time");
      const maxStep = value.max_step === undefined ? undefined : q("max_step", "time");
      if (![stop, step, start].every(Number.isFinite)) return null;      // already said which is missing or unreadable
      if (!(stop > 0 && step > 0 && start >= 0 && start < stop)) return bad("tran needs stop > 0, step > 0 and 0 ≤ start < stop");
      // What is kept (from start) and what must be computed (from zero) are bounded separately: a converter is often
      // simulated for thousands of periods to settle, and only its last few are kept.
      if ((stop - start) / step > CIRCUIT_LIMITS.points) return bad(`${Math.round((stop - start) / step).toLocaleString("en")} points would be kept; at most ${CIRCUIT_LIMITS.points.toLocaleString("en")}: use a larger step, a shorter stop, or a later start`);
      if (stop / step > CIRCUIT_LIMITS.steps) return bad(`stop / step is ${Math.round(stop / step).toLocaleString("en")} steps; at most ${CIRCUIT_LIMITS.steps.toLocaleString("en")}: use a larger step or a shorter stop`);
      if (maxStep !== undefined && !(maxStep > 0)) return bad("max_step must be greater than zero");
      if (value.uic !== undefined && typeof value.uic !== "boolean") return bad("uic must be true or false");
      return { type: "tran", stop, step, start, ...(maxStep !== undefined ? { maxStep } : {}), uic: value.uic === true };
    }
  }
}

/** A circuit as Aion will simulate it — every value in SI units — or every problem found, each saying what to fix. */
export function checkCircuit(value: unknown): CircuitCheck {
  const issues: CircuitIssue[] = [], notes: string[] = [];
  if (!isRecord(value)) return { ok: false, issues: [{ where: "circuit", problem: "must be an object: { name, components, analysis, probes }" }] };
  for (const key of Object.keys(value)) if (!["name", "components", "analysis", "probes"].includes(key)) issues.push({ where: "circuit", problem: `${key} is not a field (name, components, analysis, probes)` });
  const name = typeof value.name === "string" && value.name.trim() ? value.name.replace(/\p{Cc}/gu, " ").trim().slice(0, CIRCUIT_LIMITS.name) : "Circuit";
  if (!Array.isArray(value.components) || !value.components.length) return { ok: false, issues: [...issues, { where: "components", problem: "list at least one component: [{ id, type, nodes, value }]" }] };
  if (value.components.length > CIRCUIT_LIMITS.components) return { ok: false, issues: [{ where: "components", problem: `at most ${CIRCUIT_LIMITS.components} components (${value.components.length} given)` }] };
  const components: Component[] = [];
  for (const [i, raw] of value.components.entries()) { const c = checkComponent(raw, i, issues); if (c) components.push(c); }
  const seen = new Map<string, string>();
  for (const c of components) { const key = c.id.toLowerCase(); if (seen.has(key)) issues.push({ where: c.id, problem: `the id is used twice (ids differ regardless of case)` }); seen.set(key, c.id); }
  for (const c of components) if (c.inductors) for (const id of c.inductors) if (!components.some(o => o.type === "inductor" && o.id === id)) issues.push({ where: c.id, problem: `${id} is not an inductor of this circuit` });
  // Connectivity: a ground, and no node that only one terminal touches (a dangling node cannot be solved).
  const touches = new Map<string, string[]>();
  for (const c of components) for (const node of c.nodes) touches.set(node, [...(touches.get(node) ?? []), c.id]);
  for (const c of components) for (const node of c.control ?? []) if (!touches.has(node) && node !== "0") issues.push({ where: c.id, problem: `control node "${node}" is not connected to anything` });
  // A node that something senses (a switch's control, a controlled source's input) is in use, though no current flows there.
  const sensed = new Set(components.flatMap(c => c.control ?? []));
  if (components.length && issues.length === 0) {
    if (!touches.has("0")) issues.push({ where: "circuit", problem: "nothing is connected to ground: name one node \"0\" (or \"gnd\") — every voltage is measured from it" });
    for (const [node, ids] of touches) if (node !== "0" && ids.length < 2 && !sensed.has(node)) issues.push({ where: ids[0], problem: `node "${node}" is connected only to ${ids[0]}: connect it, or it is a misspelt node name` });
    if (touches.size > CIRCUIT_LIMITS.nodes) issues.push({ where: "circuit", problem: `at most ${CIRCUIT_LIMITS.nodes} nodes` });
  }
  const analysis = checkAnalysis(value.analysis, components, issues);
  const probes: string[] = [];
  const given = value.probes === undefined ? [] : value.probes;
  if (!Array.isArray(given) || given.length > CIRCUIT_LIMITS.probes || !given.every(p => typeof p === "string")) issues.push({ where: "probes", problem: `probes must be up to ${CIRCUIT_LIMITS.probes} of v(node), v(a,b), i(ID), p(ID)` });
  else for (const text of given as string[]) {
    const probe = parseProbe(text);
    if (!probe) { issues.push({ where: "probes", problem: `"${text.slice(0, 24)}" is not a probe: use v(node), v(a,b), i(ID) or p(ID)` }); continue; }
    if (probe.kind === "v") { for (const node of [probe.a, probe.b].filter(Boolean) as string[]) if (node !== "0" && !touches.has(node)) issues.push({ where: "probes", problem: `${probe.text}: there is no node "${node}" (nodes: ${[...touches.keys()].filter(n => n !== "0").slice(0, 12).join(", ")})` }); }
    else {
      const component = components.find(c => c.id.toLowerCase() === probe.id.toLowerCase());
      // A component that was itself refused is already a problem: its probe is not a second one.
      const refused = (value.components as unknown[]).some(c => isRecord(c) && typeof c.id === "string" && c.id.toLowerCase() === probe.id.toLowerCase());
      if (!component && refused) continue;
      if (!component) issues.push({ where: "probes", problem: `${probe.text}: there is no component ${probe.id}` });
      else if (!HAS_CURRENT.includes(component.type)) issues.push({ where: "probes", problem: `${probe.text}: a ${component.type} has no single current to probe` });
      else if (probe.kind === "p" && analysis?.type === "ac") issues.push({ where: "probes", problem: `${probe.text}: power is not a small-signal quantity (probe v and i in an ac analysis)` });
      else { probes.push(`${probe.kind}(${component.id})`); continue; }
      continue;
    }
    probes.push(probe.text);
  }
  if (issues.length || !analysis) return { ok: false, issues: issues.slice(0, 12) };
  if (!probes.length) {
    // Nothing asked for: the node voltages (a few), which is what a first look wants.
    for (const node of [...touches.keys()].filter(n => n !== "0").slice(0, 4)) probes.push(`v(${node})`);
    notes.push(`No probes were given: showing ${probes.join(", ")}.`);
  }
  const generic = [components.some(c => c.type === "mosfet") ? "a level-1 MOSFET" : "", components.some(c => c.type === "diode") ? "a junction diode" : "", components.some(c => c.type === "bjt") ? "a Gummel–Poon BJT" : "", components.some(c => c.type === "opamp") ? "a behavioural op-amp (gain and rails only, no bandwidth or slew limit)" : ""].filter(Boolean);
  if (generic.length) notes.push(`Generic models with the parameters shown (${generic.join(", ")}), not a manufacturer's part.`);
  return { ok: true, circuit: { name, components, analysis, probes: [...new Set(probes)] }, notes };
}

const WAVE_WORDS = (wave: Wave, unit: string): string => wave.kind === "sine" ? `sine ${formatEng(wave.amplitude, unit)} at ${formatEng(wave.frequency, "Hz")}${wave.offset ? `, offset ${formatEng(wave.offset, unit)}` : ""}`
  : wave.kind === "pulse" ? `pulse ${formatEng(wave.low, unit)}–${formatEng(wave.high, unit)}, ${formatEng(1 / wave.period, "Hz")}, duty ${Math.round((wave.width + (wave.rise + wave.fall) / 2) / wave.period * 1000) / 10}%`
    : `piecewise, ${wave.points.length} points to ${formatEng(wave.points[wave.points.length - 1][0], "s")}`;

/** One component in a person's words, with the value Aion understood: "R1 resistor 4.7 kΩ in–out". */
export function describeComponent(c: Component): string {
  const p = c.params, where = c.nodes.length ? ` ${c.nodes.join("–")}` : "";
  const value = (() => {
    switch (c.type) {
      case "resistor": return formatEng(p.value, "Ω");
      case "capacitor": return `${formatEng(p.value, "F")}${p.ic !== undefined ? ` (starts at ${formatEng(p.ic, "V")})` : ""}`;
      case "inductor": return `${formatEng(p.value, "H")}${p.ic !== undefined ? ` (starts at ${formatEng(p.ic, "A")})` : ""}`;
      case "coupling": return `${c.inductors!.join(" and ")}, k = ${p.k}`;
      case "vsource": case "isource": { const unit = c.type === "vsource" ? "V" : "A"; return [p.dc !== undefined ? `${formatEng(p.dc, unit)} DC` : "", c.wave ? WAVE_WORDS(c.wave, unit) : "", p.ac ? `AC ${formatEng(p.ac, unit)}` : ""].filter(Boolean).join(", "); }
      case "diode": return `${c.variant} (Is ${formatEng(p.is, "A")}, n ${p.n}, Rs ${formatEng(p.rs, "Ω")})`;
      case "switch": return `on ${formatEng(p.on_resistance, "Ω")}, off ${formatEng(p.off_resistance, "Ω")}, closes above ${formatEng(p.threshold, "V")} across ${c.control!.join("–")}`;
      case "mosfet": return `${c.variant}-channel, Vto ${formatEng(p.vto, "V")}, ${p.rds_on !== undefined ? `Rds(on) ${formatEng(p.rds_on, "Ω")} at Vgs ${formatEng(p.vgs_on, "V")}` : `Kp ${formatEng(p.kp, "A/V²")}`}`;
      case "bjt": return `${c.variant}, β ${p.bf}`;
      case "opamp": return `gain ${formatEng(p.gain)}${p.rail_high !== undefined ? `, output ${formatEng(p.rail_low, "V")} to ${formatEng(p.rail_high, "V")}` : ", unlimited output"}`;
      case "vcvs": return `gain ${p.gain} of v(${c.control!.join(",")})`;
      default: return `${formatEng(p.gain, "S")} of v(${c.control!.join(",")})`;
    }
  })();
  return `${c.id} ${c.type}${where}: ${value}`;
}

/** The analysis in a person's words. */
export function describeAnalysis(a: Analysis): string {
  switch (a.type) {
    case "op": return "DC operating point";
    case "dc": return `DC sweep of ${a.source} from ${formatEng(a.from)} to ${formatEng(a.to)}`;
    case "ac": return `frequency response, ${formatEng(a.from, "Hz")} to ${formatEng(a.to, "Hz")}`;
    default: return `transient, ${a.start ? `${formatEng(a.start, "s")} to ` : ""}${formatEng(a.stop, "s")}`;
  }
}
