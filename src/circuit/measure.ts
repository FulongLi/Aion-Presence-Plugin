import type { Analysis, Circuit } from "./circuit";
import type { Netlist } from "./netlist";
import type { RawPlot } from "./raw";
import { formatEng } from "./units";

/**
 * From the solver's vectors to what an engineer asked (v0.13): each probe's trace, the numbers read from it — averages,
 * RMS, ripple, a corner frequency, a phase margin — and a plot light enough to send to a card. Pure. Every number here
 * is computed from the solver's own output; nothing is estimated from the circuit.
 */
export interface Trace {
  probe: string; unit: "V" | "A" | "W";
  /** The x axis: time (s), frequency (Hz) or the swept source's value. One point for an operating point. */
  x: Float64Array; y: Float64Array;
  /** AC only: `y` is the magnitude; `db` is 20·log10 of it and `phase` its unwrapped angle in degrees. */
  db?: Float64Array; phase?: Float64Array;
}

const zeros = (n: number) => new Float64Array(n);

/** Each probe's trace from the raw vectors: v(a,b) is a difference, p(ID) the product of a voltage and a current. */
export function traces(raw: RawPlot, netlist: Netlist, analysis: Analysis): Trace[] {
  const n = raw.points, x = raw.vectors.get(analysis.type === "tran" ? "time" : analysis.type === "ac" ? "frequency" : [...raw.vectors.keys()][0]) ?? zeros(n);
  const need = (name: string, imaginary = false) => {
    const vector = (imaginary ? raw.imaginary : raw.vectors).get(name.toLowerCase());
    if (!vector) throw new Error(`the solver did not report ${name}`);
    return vector;
  };
  const voltage = (names: string[], imaginary = false) => {
    const out = zeros(n);
    names.forEach((name, i) => { if (name !== "0") { const v = need(name, imaginary); for (let k = 0; k < n; k++) out[k] += i === 0 ? v[k] : -v[k]; } });
    return out;
  };
  return netlist.vectors.map(({ probe, voltage: names, current }) => {
    const re = probe.kind === "v" ? voltage(names) : need(current!);
    if (raw.complex) {
      const im = probe.kind === "v" ? voltage(names, true) : need(current!, true);
      const y = zeros(n), db = zeros(n), phase = zeros(n);
      let turns = 0, last = 0;
      for (let k = 0; k < n; k++) {
        y[k] = Math.hypot(re[k], im[k]);
        db[k] = y[k] > 0 ? 20 * Math.log10(y[k]) : -400;
        const angle = Math.atan2(im[k], re[k]) * 180 / Math.PI;
        if (k > 0 && angle - last > 180) turns -= 360; else if (k > 0 && angle - last < -180) turns += 360;
        last = angle;
        phase[k] = angle + turns;
      }
      return { probe: probe.text, unit: probe.kind === "v" ? "V" as const : "A" as const, x, y, db, phase };
    }
    if (probe.kind === "p") { const v = voltage(names), y = zeros(n); for (let k = 0; k < n; k++) y[k] = v[k] * re[k]; return { probe: probe.text, unit: "W" as const, x, y }; }
    return { probe: probe.text, unit: probe.kind === "v" ? "V" as const : "A" as const, x, y: re };
  });
}

export interface Measurement { probe: string; unit: string; values: Record<string, number>; text: string }

/** The first x at which y crosses `level` going `down` or up (linear between points; log in x when `logX`). */
function crossing(x: Float64Array, y: Float64Array, level: number, down: boolean, logX = false): number | null {
  for (let k = 1; k < x.length; k++) {
    const a = y[k - 1], b = y[k];
    if (down ? a > level && b <= level : a < level && b >= level) {
      const t = (level - a) / (b - a);
      return logX ? 10 ** (Math.log10(x[k - 1]) + t * (Math.log10(x[k]) - Math.log10(x[k - 1]))) : x[k - 1] + t * (x[k] - x[k - 1]);
    }
  }
  return null;
}
const at = (x: Float64Array, y: Float64Array, where: number, logX = false) => {
  if (where <= x[0]) return y[0];
  for (let k = 1; k < x.length; k++) if (where <= x[k]) {
    const t = logX ? (Math.log10(where) - Math.log10(x[k - 1])) / (Math.log10(x[k]) - Math.log10(x[k - 1])) : (where - x[k - 1]) / (x[k] - x[k - 1]);
    return y[k - 1] + t * (y[k] - y[k - 1]);
  }
  return y[y.length - 1];
};

/** What a transient trace is over a window: time-weighted mean and RMS (the solver's steps are uneven), extremes, ripple. */
export function overTime(x: Float64Array, y: Float64Array, from: number, to: number) {
  let area = 0, square = 0, span = 0, min = Infinity, max = -Infinity, first = -1, last = -1;
  for (let k = 0; k < x.length; k++) {
    if (x[k] < from || x[k] > to) continue;
    if (first < 0) first = k;
    last = k;
    min = Math.min(min, y[k]); max = Math.max(max, y[k]);
    if (k > first) { const dt = x[k] - x[k - 1]; area += (y[k] + y[k - 1]) / 2 * dt; square += (y[k] * y[k] + y[k] * y[k - 1] + y[k - 1] * y[k - 1]) / 3 * dt; span += dt; }
  }
  if (first < 0) return null;
  const mean = span > 0 ? area / span : y[first], rms = span > 0 ? Math.sqrt(square / span) : Math.abs(y[first]);
  // A repeating waveform's frequency, from its rising crossings of the mean — only when they are evenly spaced.
  const rises: number[] = [];
  for (let k = first + 1; k <= last; k++) if (y[k - 1] < mean && y[k] >= mean) rises.push(x[k - 1] + (mean - y[k - 1]) / (y[k] - y[k - 1]) * (x[k] - x[k - 1]));
  let frequency: number | undefined;
  if (rises.length >= 4 && max - min > 1e-9 * Math.max(1, Math.abs(mean))) {
    const periods = rises.slice(1).map((t, i) => t - rises[i]), mid = periods.reduce((a, b) => a + b, 0) / periods.length;
    if (periods.every(p => Math.abs(p - mid) < 0.05 * mid)) frequency = 1 / mid;
  }
  return { mean, rms, min, max, ripple: max - min, final: y[last], ...(frequency ? { frequency } : {}) };
}

/** The numbers an engineer reads from each trace, with a sentence that says them. */
export function measure(traceList: Trace[], analysis: Analysis, window?: { from?: number; to?: number }): Measurement[] {
  return traceList.map(trace => {
    const u = trace.unit, f = (value: number, unit = u) => formatEng(value, unit);
    if (analysis.type === "op") return { probe: trace.probe, unit: u, values: { value: trace.y[0] }, text: `${trace.probe} = ${f(trace.y[0])}` };
    if (analysis.type === "dc") {
      const n = trace.y.length, min = Math.min(...trace.y), max = Math.max(...trace.y);
      return { probe: trace.probe, unit: u, values: { at_from: trace.y[0], at_to: trace.y[n - 1], min, max }, text: `${trace.probe}: ${f(trace.y[0])} at ${formatEng(trace.x[0])} → ${f(trace.y[n - 1])} at ${formatEng(trace.x[n - 1])} (min ${f(min)}, max ${f(max)})` };
    }
    if (analysis.type === "tran") {
      const from = window?.from ?? analysis.start, to = window?.to ?? analysis.stop;
      const m = overTime(trace.x, trace.y, from, to);
      if (!m) return { probe: trace.probe, unit: u, values: {}, text: `${trace.probe}: no points between ${formatEng(from, "s")} and ${formatEng(to, "s")}` };
      return { probe: trace.probe, unit: u, values: m, text: `${trace.probe}: mean ${f(m.mean)}, RMS ${f(m.rms)}, ${f(m.min)} to ${f(m.max)} (ripple ${f(m.ripple)} peak-to-peak)${m.frequency ? `, ${formatEng(m.frequency, "Hz")}` : ""}, ${f(m.final)} at the end` };
    }
    // AC: the level at the lowest frequency, the peak, where it has fallen 3 dB, and — if it crosses 0 dB — the margin.
    const db = trace.db!, phase = trace.phase!, x = trace.x, n = x.length;
    let peak = 0;
    for (let k = 1; k < n; k++) if (db[k] > db[peak]) peak = k;
    const values: Record<string, number> = { low_frequency: x[0], low_db: db[0], low_phase: phase[0], peak_frequency: x[peak], peak_db: db[peak], high_db: db[n - 1] };
    const dB = (value: number) => `${(Math.abs(value) < 0.005 ? 0 : value).toFixed(2).replace("-", "−")} dB`;
    const parts = [`${dB(db[0])} at ${formatEng(x[0], "Hz")}`];
    if (db[peak] - db[0] > 0.5) parts.push(`peaks at ${dB(db[peak])} at ${formatEng(x[peak], "Hz")}`);
    const reference = Math.max(db[0], db[peak]);
    const afterPeak = x.subarray(peak), corner = crossing(afterPeak, db.subarray(peak), reference - 3.0103, true, true);
    if (corner) { values.corner_frequency = corner; parts.push(`−3 dB at ${formatEng(corner, "Hz")}`); }
    const beforePeak = peak > 0 ? crossing(x.subarray(0, peak + 1), db.subarray(0, peak + 1), reference - 3.0103, false, true) : null;
    if (beforePeak && db[0] < reference - 3.0103) { values.lower_corner_frequency = beforePeak; parts.push(`−3 dB below at ${formatEng(beforePeak, "Hz")}`); }
    const unity = db[0] > 0 ? crossing(x, db, 0, true, true) : null;
    if (unity) { const angle = at(x, phase, unity, true); values.unity_frequency = unity; values.phase_at_unity = angle; values.phase_margin = 180 + angle; parts.push(`crosses 0 dB at ${formatEng(unity, "Hz")} with a phase of ${angle.toFixed(1).replace("-", "−")}° (margin ${(180 + angle).toFixed(1).replace("-", "−")}° if this is a loop gain)`); }
    return { probe: trace.probe, unit: "dB", values, text: `${trace.probe}: ${parts.join(", ")}` };
  });
}

// ── the plot a card draws ───────────────────────────────────────────────────────────────────────────────────

export const PLOT_MIME = "application/vnd.aion.plot+json";
export const PLOT_LIMITS = { panels: 4, traces: 4, points: 1200, bytes: 600_000 } as const;
export interface PlotTrace { name: string; x: number[]; y: number[] }
export interface PlotPanel { label: string; unit: string; traces: PlotTrace[] }
export interface PlotSpec {
  title: string; x: { label: string; unit: string; log: boolean }; panels: PlotPanel[]; notes: string[]; rows: [string, string][];
  /** What the plot was computed from, a line each (the circuit's components; for a field study, how it was solved). */
  circuit: string[];
  /** v0.18: what those lines are, for the card's "Show …" (default "the circuit"). */
  about?: string;
}

const sig = (value: number) => Number(value.toPrecision(6));

/** At most ~`limit` points that still show every peak: per bucket of x, the lowest and the highest point, in order. */
export function decimate(x: ArrayLike<number>, y: ArrayLike<number>, limit: number): { x: number[]; y: number[] } {
  const n = x.length;
  if (n <= limit) return { x: Array.from(x, sig), y: Array.from(y, sig) };
  const buckets = Math.floor(limit / 2), out = { x: [] as number[], y: [] as number[] };
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * n / buckets), end = Math.max(start + 1, Math.floor((b + 1) * n / buckets));
    let lo = start, hi = start;
    for (let k = start; k < end; k++) { if (y[k] < y[lo]) lo = k; if (y[k] > y[hi]) hi = k; }
    for (const k of lo === hi ? [lo] : lo < hi ? [lo, hi] : [hi, lo]) { out.x.push(sig(x[k])); out.y.push(sig(y[k])); }
  }
  if (out.x[out.x.length - 1] !== sig(x[n - 1])) { out.x.push(sig(x[n - 1])); out.y.push(sig(y[n - 1])); }
  return out;
}

/** The plot for a run: panels by unit over a shared x (a gain panel and a phase panel for AC), with the readings beside it. */
export function buildPlot(circuit: Circuit, traceList: Trace[], measurements: Measurement[], notes: string[], componentWords: string[]): PlotSpec | null {
  const a = circuit.analysis;
  if (a.type === "op") return null;
  const x = a.type === "tran" ? { label: "Time", unit: "s", log: false } : a.type === "ac" ? { label: "Frequency", unit: "Hz", log: true } : { label: a.source, unit: circuit.components.find(c => c.id === a.source)?.type === "isource" ? "A" : "V", log: false };
  const panels: PlotPanel[] = [];
  const add = (label: string, unit: string, name: string, xs: ArrayLike<number>, ys: ArrayLike<number>) => {
    let panel = panels.find(p => p.unit === unit && p.label === label && p.traces.length < PLOT_LIMITS.traces);
    if (!panel) { if (panels.length >= PLOT_LIMITS.panels) return; panel = { label, unit, traces: [] }; panels.push(panel); }
    panel.traces.push({ name, ...decimate(xs, ys, PLOT_LIMITS.points) });
  };
  if (a.type === "ac") {
    for (const t of traceList) add("Gain", "dB", t.probe, t.x, t.db!);
    for (const t of traceList) add("Phase", "°", t.probe, t.x, t.phase!);
  } else {
    // Only what the analysis kept (a transient may start later than zero).
    for (const unit of ["V", "A", "W"] as const) for (const t of traceList.filter(t => t.unit === unit)) add(unit === "V" ? "Voltage" : unit === "A" ? "Current" : "Power", unit, t.probe, t.x, t.y);
  }
  return { title: circuit.name, x, panels, notes, rows: measurements.map(m => [m.probe, m.text.replace(`${m.probe}: `, "").replace(`${m.probe} = `, "")]), circuit: componentWords };
}

/** A plot as the card may draw it, or null: the same bounds the builder keeps, checked on what arrives. */
export function checkPlot(value: unknown): PlotSpec | null {
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
  const numbers = (v: unknown) => Array.isArray(v) && v.length >= 1 && v.length <= PLOT_LIMITS.points + 2 && v.every(n => typeof n === "number" && Number.isFinite(n));
  if (!isRecord(value) || !text(value.title, 80) || !isRecord(value.x) || !text(value.x.label, 24) || !text(value.x.unit, 8) || typeof value.x.log !== "boolean") return null;
  if (!Array.isArray(value.panels) || value.panels.length < 1 || value.panels.length > PLOT_LIMITS.panels) return null;
  for (const panel of value.panels) {
    if (!isRecord(panel) || !text(panel.label, 24) || !text(panel.unit, 8) || !Array.isArray(panel.traces) || panel.traces.length < 1 || panel.traces.length > PLOT_LIMITS.traces) return null;
    for (const trace of panel.traces) {
      if (!isRecord(trace) || !text(trace.name, 40) || !numbers(trace.x) || !numbers(trace.y) || (trace.x as number[]).length !== (trace.y as number[]).length) return null;
      if (value.x.log && (trace.x as number[]).some(n => n <= 0)) return null;
    }
  }
  const lines = (v: unknown, max: number, each: number) => Array.isArray(v) && v.length <= max && v.every(line => text(line, each));
  if (!lines(value.notes, 8, 240) || !lines(value.circuit, 200, 200)) return null;
  if (!Array.isArray(value.rows) || value.rows.length > 16 || !value.rows.every(row => Array.isArray(row) && row.length === 2 && text(row[0], 40) && text(row[1], 400))) return null;
  if (value.about !== undefined && !(text(value.about, 30) && /^[\p{L}\p{N} ]+$/u.test(value.about as string))) return null;
  return value as unknown as PlotSpec;
}
