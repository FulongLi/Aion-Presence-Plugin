/**
 * Parameter sweeps (v0.16): one dimension of the CAD model takes a list of values, the study is solved at each, and
 * what the solver found is laid out against the dimension — "how hot does it get from 2 to 8 mm?" answered by solving,
 * not by guessing. Pure: the values, the state that makes a sweep resumable across tool calls (and MCP servers), the
 * quantities read from each result, and the plot. The service (src/host/sim/service.ts) changes the model and solves.
 */
import type { PlotPanel, PlotSpec } from "../circuit/measure";
import type { ResultSummary } from "./results";

export const SWEEP_LIMITS = { points: 12 } as const;
export const SWEEP_FORMAT = "aion.sim.sweep/1";

export interface SweepPoint {
  value: number;
  /** The run that solved it (absent when the model or the solve failed at this value). */
  run?: number;
  /** Why there is no result at this value, in the backend's words. */
  error?: string;
  quantities: Record<string, number>;
}

export interface SweepState {
  format: typeof SWEEP_FORMAT;
  component: string;
  parameter: string;
  unit: string;
  /** The value before the sweep: the model is set back to it when the sweep ends or is cancelled. */
  original: number;
  values: number[];
  points: SweepPoint[];
  /**
   * v0.22: what is swept when it is not a dimension of the CAD model — a value of a boundary condition or of a heat
   * source of the study (its id, which of its values, and the unit the sweep's values are in).
   */
  target?: { kind: "boundary" | "source"; id: string; quantity: string; unit: string };
  /** A value whose run was started and not yet read (a tool call ended while it was solving). */
  pending?: { value: number; run: number };
  finished: boolean;
  restored: boolean;
  cancelled?: boolean;
  started: string;
}

/** What a sweep plots, in order: the key in a point, its panel label and unit. */
export const SWEEP_QUANTITIES: { key: string; label: string; unit: string }[] = [
  { key: "max_temperature_K", label: "Max temperature", unit: "K" },
  { key: "resistance_ohm", label: "Resistance", unit: "Ω" },
  { key: "joule_W", label: "Joule heating", unit: "W" },
  { key: "current_A", label: "Current", unit: "A" },
  { key: "min_temperature_K", label: "Min temperature", unit: "K" },
];

/** The values of a sweep: `values`, or `steps` evenly from `from` to `to`. 2–12 different finite numbers, in the order given. */
export function sweepValues(args: { values?: number[]; from?: number; to?: number; steps?: number }): { ok: true; values: number[] } | { ok: false; problem: string } {
  let values: number[];
  if (args.values) {
    if (args.from !== undefined || args.to !== undefined || args.steps !== undefined) return { ok: false, problem: "give values, or from/to/steps — not both" };
    values = args.values;
  } else {
    if (args.from === undefined || args.to === undefined) return { ok: false, problem: "give values: [..], or from and to (with steps, 2–12; default 5)" };
    const steps = args.steps ?? 5;
    if (args.from === args.to) return { ok: false, problem: "from and to are the same value" };
    values = Array.from({ length: steps }, (_, i) => Number((args.from! + (args.to! - args.from!) * i / (steps - 1)).toPrecision(10)));
  }
  if (!values.every(Number.isFinite)) return { ok: false, problem: "every value must be a finite number" };
  if (new Set(values).size !== values.length) return { ok: false, problem: "the values repeat" };
  if (values.length < 2 || values.length > SWEEP_LIMITS.points) return { ok: false, problem: `a sweep takes 2–${SWEEP_LIMITS.points} values (${values.length} given)` };
  return { ok: true, values };
}

/** The numbers of one result that a sweep follows. */
export function sweepQuantities(summary: ResultSummary): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (key: string, value: number | undefined) => { if (typeof value === "number" && Number.isFinite(value)) out[key] = value; };
  put("max_temperature_K", summary.thermal?.max_K);
  put("min_temperature_K", summary.thermal?.min_K);
  put("resistance_ohm", summary.electric?.resistance_ohm);
  put("joule_W", summary.electric?.joule_W);
  put("current_A", summary.electric?.current_A);
  return out;
}

export const sweepRemaining = (state: SweepState): number[] => state.values.filter(value => !state.points.some(point => point.value === value));

const short = (value: number) => String(Number(value.toPrecision(6)));
const engineering = (value: number, unit: string) => {
  if (value === 0) return `0 ${unit}`;
  const scales: [number, string][] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"]];
  const [scale, prefix] = unit === "K" ? [1, ""] as [number, string] : scales.find(([limit]) => Math.abs(value) >= limit) ?? scales[scales.length - 1];
  return `${Number((value / scale).toPrecision(5))} ${prefix}${unit}`;
};

/** One line per value: what the solver found there, or why there is nothing. */
export function sweepRows(state: SweepState): [string, string][] {
  return [...state.points].sort((a, b) => a.value - b.value).map(point => [
    `${state.parameter} ${short(point.value)}${state.unit ? ` ${state.unit}` : ""}`,
    point.error ? `no result — ${point.error.slice(0, 120)}`
      : SWEEP_QUANTITIES.filter(q => q.key in point.quantities).slice(0, 3).map(q => `${q.label.toLowerCase()} ${engineering(point.quantities[q.key], q.unit)}`).join(", ") || "solved",
  ]);
}

/**
 * The sweep as a plot (the plot card of v0.13): the dimension on a real axis, one panel per quantity that at least two
 * values produced and that changes over them. Null while there is nothing to draw.
 */
export function sweepPlot(state: SweepState, study: { name: string; analysis: string }): PlotSpec | null {
  const solved = state.points.filter(point => !point.error).sort((a, b) => a.value - b.value);
  const panels: PlotPanel[] = [];
  for (const quantity of SWEEP_QUANTITIES) {
    const points = solved.filter(point => quantity.key in point.quantities);
    if (points.length < 2 || panels.length >= 4) continue;
    // The swept value itself is the axis, not a curve.
    if (state.target?.quantity === "current" && quantity.key === "current_A") continue;
    // What does not change over the sweep (a current that is a boundary condition) is a number, not a curve: the rows keep it.
    const ys = points.map(p => p.quantities[quantity.key]), lo = Math.min(...ys), hi = Math.max(...ys);
    if (hi - lo <= 1e-6 * Math.max(Math.abs(lo), Math.abs(hi))) continue;
    panels.push({ label: quantity.label, unit: quantity.unit, traces: [{ name: quantity.label, x: points.map(p => p.value), y: points.map(p => Number(p.quantities[quantity.key].toPrecision(7))) }] });
  }
  if (!panels.length) return null;
  const failed = state.points.filter(point => point.error);
  const left = sweepRemaining(state).length;
  const notes = [
    ...(left ? [`${left} of ${state.values.length} values are still to be solved.`] : []),
    ...(failed.length ? [`No result at ${failed.map(p => short(p.value)).join(", ")}${state.unit ? ` ${state.unit}` : ""}: ${failed[0].error!.slice(0, 140)}`] : []),
    ...(state.restored ? [`${state.target ? "The study" : "The model"} is back at ${state.parameter} ${short(state.original)}${state.unit ? ` ${state.unit}` : ""}.`] : []),
  ];
  return {
    title: `${study.name}: ${state.parameter} sweep`.slice(0, 80),
    x: { label: `${state.component} ${state.parameter}`.slice(0, 24), unit: state.unit.slice(0, 8), log: false },
    panels, notes, rows: sweepRows(state),
    circuit: [state.target ? `${study.analysis} study, each value solved by Elmer on the same mesh` : `${study.analysis} study, each value solved by Elmer on a new mesh of the changed model`], about: "how it was solved",
  };
}
