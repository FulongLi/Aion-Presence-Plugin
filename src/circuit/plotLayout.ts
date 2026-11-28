import { niceScale } from "../core/chart";
import type { PlotPanel, PlotSpec } from "./measure";
import { formatEng } from "./units";

/**
 * A plot's panels laid out in boxes (v0.13): a shared x axis — linear, or logarithmic by decades for a frequency
 * response — and one y scale per panel in clean steps. Pure: numbers in, numbers out (src/surface/chart.ts draws it).
 */
export interface PanelLayout {
  width: number; height: number;
  plot: { x: number; y: number; width: number; height: number };
  yTicks: { value: number; y: number; text: string }[];
  xTicks: { value: number; x: number; text: string }[];
  paths: { name: string; points: [number, number][] }[];
  /** A value's place along x and back (hover reads the nearest sample of each trace). */
  domain: { min: number; max: number; log: boolean };
}

const engTick = (value: number, unit: string) => formatEng(value, unit, 3).replace(/ $/, "");

/** The x domain shared by every panel of a plot. */
export function plotDomain(spec: PlotSpec): { min: number; max: number; log: boolean } {
  let min = Infinity, max = -Infinity;
  for (const panel of spec.panels) for (const trace of panel.traces) { min = Math.min(min, trace.x[0]); max = Math.max(max, trace.x[trace.x.length - 1]); }
  if (!(max > min)) max = min + 1;
  return { min, max, log: spec.x.log && min > 0 };
}

export const toX = (value: number, domain: { min: number; max: number; log: boolean }, x0: number, width: number) =>
  x0 + width * (domain.log ? (Math.log10(value) - Math.log10(domain.min)) / (Math.log10(domain.max) - Math.log10(domain.min)) : (value - domain.min) / (domain.max - domain.min));
export const fromX = (px: number, domain: { min: number; max: number; log: boolean }, x0: number, width: number) => {
  const t = Math.min(1, Math.max(0, (px - x0) / width));
  return domain.log ? 10 ** (Math.log10(domain.min) + t * (Math.log10(domain.max) - Math.log10(domain.min))) : domain.min + t * (domain.max - domain.min);
};

/** A panel's y scale and the text of its ticks. */
function panelScale(panel: PlotPanel) {
  let low = Infinity, high = -Infinity;
  for (const trace of panel.traces) for (const y of trace.y) { low = Math.min(low, y); high = Math.max(high, y); }
  // A flat trace still needs a scale it sits in the middle of; a voltage or current near zero keeps zero in view.
  const span = high - low, zero = panel.unit !== "dB" && panel.unit !== "°" && low >= 0 && low < span;
  const scale = niceScale(span < 1e-12 * Math.max(1, Math.abs(high)) ? low - (Math.abs(low) || 1) * 0.1 : low, span < 1e-12 * Math.max(1, Math.abs(high)) ? high + (Math.abs(high) || 1) * 0.1 : high, zero, 4);
  const yText = scale.ticks.map(value => panel.unit === "dB" || panel.unit === "°" ? String(Number(value.toPrecision(6))).replace("-", "−") : engTick(value, ""));
  return { scale, yText, left: Math.ceil(Math.max(...yText.map(text => text.length)) * 6.4) + 12 };
}

/** The left margin every panel of a plot shares, so their x axes line up under one another. */
export const plotLeft = (spec: PlotSpec) => Math.max(...spec.panels.map(panel => panelScale(panel).left));

export function layoutPanel(panel: PlotPanel, spec: PlotSpec, domain: { min: number; max: number; log: boolean }, width: number, height: number, last: boolean, left = panelScale(panel).left): PanelLayout {
  const { scale, yText } = panelScale(panel);
  const top = 10, bottom = last ? 22 : 8, right = 12;
  const plot = { x: left, y: top, width: Math.max(60, width - left - right), height: Math.max(40, height - top - bottom) };
  const y = (value: number) => plot.y + plot.height * (1 - (value - scale.min) / (scale.max - scale.min));
  const xTicks: PanelLayout["xTicks"] = [];
  if (domain.log) {
    const first = Math.ceil(Math.log10(domain.min) - 1e-9), lastDecade = Math.floor(Math.log10(domain.max) + 1e-9);
    const every = Math.max(1, Math.ceil((lastDecade - first + 1) / 7));
    for (let d = first; d <= lastDecade; d += every) xTicks.push({ value: 10 ** d, x: toX(10 ** d, domain, plot.x, plot.width), text: engTick(10 ** d, spec.x.unit) });
  } else {
    const ticks = niceScale(domain.min, domain.max, false, 5).ticks.filter(value => value >= domain.min - 1e-12 * Math.abs(domain.max) && value <= domain.max + 1e-12 * Math.abs(domain.max));
    for (const value of ticks) xTicks.push({ value, x: toX(value, domain, plot.x, plot.width), text: engTick(value, spec.x.unit) });
  }
  const paths = panel.traces.map(trace => ({ name: trace.name, points: trace.x.map((value, i) => [toX(value, domain, plot.x, plot.width), y(trace.y[i])] as [number, number]) }));
  return { width, height, plot, yTicks: scale.ticks.map((value, i) => ({ value, y: y(value), text: yText[i] })), xTicks, paths, domain };
}

/** The value of a trace at x, between its samples. */
export function valueAt(trace: { x: number[]; y: number[] }, x: number): number {
  const n = trace.x.length;
  if (x <= trace.x[0]) return trace.y[0];
  if (x >= trace.x[n - 1]) return trace.y[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (trace.x[mid] <= x) lo = mid; else hi = mid; }
  const t = trace.x[hi] === trace.x[lo] ? 0 : (x - trace.x[lo]) / (trace.x[hi] - trace.x[lo]);
  return trace.y[lo] + t * (trace.y[hi] - trace.y[lo]);
}
