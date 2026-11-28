/**
 * Charts (v0.12): data the host hands Aion to draw — never markup, never code. The host gives labels and numbers; Aion
 * checks them, chooses the scale and draws the marks. Pure: the checker and the layout are numbers in, numbers out
 * (src/surface/chart.ts turns the layout into SVG; the hub checks a chart again before any surface sees it).
 *
 * Three forms, each for one job:
 *   bar    compare amounts across a few named things (always from zero)
 *   line   a change along an ordered axis (time, steps, sizes)
 *   share  one whole split into at most six parts (a segmented bar: no pie, whose close slices cannot be compared)
 */
export const CHART_KINDS = ["bar", "line", "share"] as const;
export type ChartKind = typeof CHART_KINDS[number];

export const CHART_LIMITS = {
  /** Series that can be told apart by colour alone under colour-vision deficiency (the palette's validated slots). */
  series: 4,
  labels: { bar: 24, line: 60, share: 6 },
  /** Bars in all (labels × series): more than this and a table says it better. */
  bars: 48,
  label: 24,
  name: 32,
  unit: 12,
  magnitude: 1e15,
} as const;

export interface ChartSeries { name?: string; values: number[] }
export interface ChartSpec { kind: ChartKind; labels: string[]; series: ChartSeries[]; unit?: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const tidy = (value: string) => value.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();

/** A chart as Aion will draw it, or what is wrong with it (said so the host can fix it). */
export function checkChart(value: unknown): { ok: true; chart: ChartSpec } | { ok: false; problem: string } {
  const fail = (problem: string) => ({ ok: false as const, problem });
  if (!isRecord(value)) return fail("chart must be an object: { kind, labels, series }");
  for (const key of Object.keys(value)) if (!["kind", "labels", "series", "unit"].includes(key)) return fail(`chart.${key} is not a chart field (kind, labels, series, unit)`);
  const kind = value.kind;
  if (typeof kind !== "string" || !(CHART_KINDS as readonly string[]).includes(kind)) return fail(`chart.kind must be one of ${CHART_KINDS.join(", ")}`);
  const form = kind as ChartKind;
  if (!Array.isArray(value.labels) || !value.labels.every(label => typeof label === "string" || typeof label === "number")) return fail("chart.labels must be a list of short labels");
  const labels = value.labels.map(label => tidy(String(label)));
  if (labels.some(label => !label || label.length > CHART_LIMITS.label)) return fail(`every label needs 1–${CHART_LIMITS.label} characters`);
  const most = CHART_LIMITS.labels[form];
  if (labels.length < 2) return fail(form === "share" ? "a share needs at least two parts" : `a ${form} chart needs at least two labels: one value is a number, not a chart (show_glyph)`);
  if (labels.length > most) return fail(`a ${form} chart takes at most ${most} labels (${labels.length} given)${form === "share" ? ": group the smallest into \"Other\"" : ""}`);
  if (!Array.isArray(value.series) || !value.series.length) return fail("chart.series must list at least one series: [{ name, values }]");
  if (value.series.length > CHART_LIMITS.series) return fail(`at most ${CHART_LIMITS.series} series can be told apart: show fewer, or one chart each`);
  if (form === "share" && value.series.length !== 1) return fail("a share has exactly one series: the parts of one whole");
  const series: ChartSeries[] = [];
  for (const [index, item] of value.series.entries()) {
    if (!isRecord(item)) return fail(`series ${index + 1} must be { name, values }`);
    for (const key of Object.keys(item)) if (key !== "name" && key !== "values") return fail(`series ${index + 1}: ${key} is not a field (name, values)`);
    if (!Array.isArray(item.values) || item.values.length !== labels.length) return fail(`series ${index + 1} needs one value per label (${labels.length})`);
    if (!item.values.every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= CHART_LIMITS.magnitude)) return fail(`series ${index + 1}: every value must be a finite number`);
    const name = item.name === undefined ? undefined : typeof item.name === "string" ? tidy(item.name) : null;
    if (name === null || (name !== undefined && (!name || name.length > CHART_LIMITS.name))) return fail(`series ${index + 1}: name needs 1–${CHART_LIMITS.name} characters`);
    series.push({ ...(name ? { name } : {}), values: item.values as number[] });
  }
  if (series.length > 1 && series.some(item => !item.name)) return fail("with several series, each needs a name (the legend tells them apart)");
  if (series.length > 1 && new Set(series.map(item => item.name)).size !== series.length) return fail("series names must differ");
  if (form === "bar" && labels.length * series.length > CHART_LIMITS.bars) return fail(`${labels.length * series.length} bars is too many to read (at most ${CHART_LIMITS.bars}): show fewer labels or series`);
  if (form === "share") {
    if (series[0].values.some(n => n < 0)) return fail("a share's parts cannot be negative");
    if (!(series[0].values.reduce((sum, n) => sum + n, 0) > 0)) return fail("a share needs a whole greater than zero");
  }
  let unit: string | undefined;
  if (value.unit !== undefined) {
    if (typeof value.unit !== "string") return fail("chart.unit must be a short unit, e.g. \"ms\" or \"%\"");
    unit = tidy(value.unit);
    if (!unit || unit.length > CHART_LIMITS.unit) return fail(`chart.unit needs 1–${CHART_LIMITS.unit} characters`);
  }
  return { ok: true, chart: { kind: form, labels, series, ...(unit ? { unit } : {}) } };
}

// ── numbers as people read them ─────────────────────────────────────────────────────────────────────────────

const trim = (text: string) => text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;

/** A value in full under ten thousand, compact beyond (12.9K, 4.2M), with at most three significant digits after that. */
export function formatValue(value: number, compact = Math.abs(value) >= 10_000): string {
  if (!Number.isFinite(value)) return "";
  const sign = value < 0 ? "−" : "", n = Math.abs(value);
  if (!compact) {
    const digits = n >= 100 || Number.isInteger(n) ? 0 : n >= 10 ? 1 : n >= 1 ? 2 : 3;
    const text = trim(n.toFixed(Number.isInteger(n) ? 0 : digits));
    const [whole, fraction] = text.split(".");
    return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? `.${fraction}` : ""}`;
  }
  for (const [limit, suffix] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (n >= limit) { const scaled = n / limit; return `${sign}${trim(scaled.toFixed(scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2))}${suffix}`; }
  }
  return `${sign}${trim(n.toFixed(n >= 100 ? 0 : 2))}`;
}

/** A value with the chart's unit, as a person would write it ("42%", "120 ms"). */
export function withUnit(text: string, unit?: string): string {
  return !unit ? text : /^[%°‰]/.test(unit) ? `${text}${unit}` : `${text} ${unit}`;
}

export interface Scale { min: number; max: number; ticks: number[] }

/**
 * A scale of clean numbers around the data (steps of 1, 2 or 5 times a power of ten, about `count` of them). `zero`:
 * the scale includes zero — always for bars, whose length is the value.
 */
export function niceScale(low: number, high: number, zero: boolean, count = 4): Scale {
  let min = zero ? Math.min(0, low) : low, max = zero ? Math.max(0, high) : high;
  if (min === max) { const pad = Math.abs(min) || 1; min -= zero && min >= 0 ? 0 : pad; max += pad; }
  const raw = (max - min) / Math.max(1, count), power = 10 ** Math.floor(Math.log10(raw)), unit = raw / power;
  const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
  const first = Math.floor(min / step + 1e-9) * step, last = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let i = 0; first + i * step <= last + step * 1e-6; i++) ticks.push(Number((first + i * step).toPrecision(12)));
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

// ── layout ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The mark sizes every chart keeps: thin bars with air around them, a hairline grid, a gap instead of a border. */
export const MARKS = { bar: 24, gap: 2, group: 0.72, line: 2, dot: 4, ring: 2, shareHeight: 28, shareMin: 34 } as const;

export interface Tick { value: number; y: number; text: string }
export interface Bar { series: number; index: number; x: number; y: number; width: number; height: number; value: number; negative: boolean }
export interface LinePath { series: number; points: { x: number; y: number; value: number }[] }
export interface AxisLabel { index: number; x: number; text: string }
export interface DirectLabel { series: number; index: number; x: number; y: number; text: string; anchor: "start" | "middle" | "end" }
export interface PlotLayout {
  kind: "bar" | "line";
  width: number; height: number;
  plot: { x: number; y: number; width: number; height: number };
  ticks: Tick[]; baseline: number;
  /** The centre of each label's slot along x (hover reads the nearest). */
  slots: number[];
  labels: AxisLabel[];
  bars: Bar[]; lines: LinePath[]; direct: DirectLabel[];
}
export interface SharePart { index: number; x: number; width: number; value: number; share: number; text: string | null }
export interface ShareLayout { kind: "share"; width: number; height: number; parts: SharePart[]; total: number }

/** Roughly how wide a short piece of UI text is, without a canvas (the page measures nothing before it draws). */
export const textWidth = (text: string, size = 11) => [...text].reduce((sum, char) => sum + (/[⺀-￿]/.test(char) ? 1 : /[il.,:;'|! ]/.test(char) ? 0.3 : /[mwMW%]/.test(char) ? 0.86 : 0.56), 0) * size;

/** A bar or line chart laid out in a box: scale, ticks, marks, the labels that fit, and the few values worth printing. */
export function layoutPlot(chart: ChartSpec, width: number, height: number): PlotLayout {
  const kind = chart.kind === "line" ? "line" : "bar";
  const all = chart.series.flatMap(series => series.values);
  const scale = niceScale(Math.min(...all), Math.max(...all), kind === "bar" || Math.min(...all) >= 0 && Math.min(...all) < (Math.max(...all) - Math.min(...all)));
  const compact = Math.max(Math.abs(scale.min), Math.abs(scale.max)) >= 10_000;
  const tickText = scale.ticks.map(value => formatValue(value, compact));
  const left = Math.ceil(Math.max(...tickText.map(text => textWidth(text)))) + 10, top = 14, bottom = 22, right = kind === "line" ? 14 : 6;
  const plot = { x: left, y: top, width: Math.max(40, width - left - right), height: Math.max(40, height - top - bottom) };
  const y = (value: number) => plot.y + plot.height * (1 - (value - scale.min) / (scale.max - scale.min));
  const count = chart.labels.length;
  const band = plot.width / (kind === "bar" ? count : Math.max(1, count - 1));
  const slots = chart.labels.map((_, i) => kind === "bar" ? plot.x + band * (i + 0.5) : plot.x + band * i);
  const baseline = y(Math.max(scale.min, Math.min(scale.max, 0)));
  const bars: Bar[] = [], lines: LinePath[] = [], direct: DirectLabel[] = [];
  if (kind === "bar") {
    const n = chart.series.length;
    const bar = Math.max(1, Math.min(MARKS.bar, (band * MARKS.group - MARKS.gap * (n - 1)) / n));
    const group = bar * n + MARKS.gap * (n - 1);
    for (const [s, series] of chart.series.entries()) for (const [i, value] of series.values.entries()) {
      const top = Math.min(y(value), baseline), size = Math.abs(y(value) - baseline);
      bars.push({ series: s, index: i, x: slots[i] - group / 2 + s * (bar + MARKS.gap), y: top, width: bar, height: size, value, negative: value < 0 });
    }
    // The one value worth printing on a bar chart: the largest, when there is one series (the axis, the legend and the hover
    // carry the rest; several series are read from the legend, the axis and the hover).
    for (const [s, series] of chart.series.entries()) {
      if (n > 1) break;      // side by side, two series' largest values usually share a group and their figures would collide
      const i = series.values.indexOf(Math.max(...series.values)), b = bars.find(item => item.series === s && item.index === i)!;
      direct.push({ series: s, index: i, x: b.x + b.width / 2, y: b.negative ? b.y + b.height + 12 : b.y - 5, text: formatValue(series.values[i], compact), anchor: "middle" });
    }
  } else {
    for (const [s, series] of chart.series.entries()) lines.push({ series: s, points: series.values.map((value, i) => ({ x: slots[i], y: y(value), value })) });
    // The value at each line's end, when the ends are far enough apart to be read (otherwise the legend and hover do it).
    const ends = lines.map(line => line.points[line.points.length - 1]);
    const apart = ends.every((end, i) => ends.every((other, j) => i === j || Math.abs(end.y - other.y) >= 13));
    if (apart) for (const [s, end] of ends.entries()) direct.push({ series: s, index: count - 1, x: end.x - 7, y: end.y - 8, text: formatValue(end.value, compact), anchor: "end" });
  }
  // As many x labels as fit side by side: every k-th, always the first, and the last when it does not crowd its neighbour.
  const widest = Math.max(...chart.labels.map(label => textWidth(label))) + 10;
  const every = Math.max(1, Math.ceil(widest / (kind === "bar" ? band : Math.max(1, band))));
  const labels: AxisLabel[] = [];
  for (let i = 0; i < count; i += every) labels.push({ index: i, x: slots[i], text: chart.labels[i] });
  const last = labels[labels.length - 1];
  if (last.index !== count - 1 && slots[count - 1] - last.x >= widest) labels.push({ index: count - 1, x: slots[count - 1], text: chart.labels[count - 1] });
  return { kind, width, height, plot, ticks: scale.ticks.map((value, i) => ({ value, y: y(value), text: tickText[i] })), baseline, slots, labels, bars, lines, direct };
}

/** One whole as a segmented bar: each part's width is its share; a part prints its share only where the text fits. */
export function layoutShare(chart: ChartSpec, width: number): ShareLayout {
  const values = chart.series[0].values, total = values.reduce((sum, value) => sum + value, 0);
  const drawn = values.filter(value => value > 0).length, room = width - MARKS.gap * Math.max(0, drawn - 1);
  const parts: SharePart[] = [];
  let x = 0;
  for (const [index, value] of values.entries()) {
    const share = value / total, size = room * share;
    const text = `${Math.round(share * 100)}%`;
    parts.push({ index, x, width: size, value, share, text: size >= Math.max(MARKS.shareMin, textWidth(text, 12) + 14) ? text : null });
    if (value > 0) x += size + MARKS.gap;
  }
  return { kind: "share", width, height: MARKS.shareHeight, parts, total };
}

/** The chart as rows, for the table every chart also offers (and for what the host is told it showed). */
export function chartTable(chart: ChartSpec): { head: string[]; rows: string[][] } {
  if (chart.kind === "share") {
    const total = chart.series[0].values.reduce((sum, value) => sum + value, 0);
    return { head: ["", chart.series[0].name ?? "Amount", "Share"], rows: chart.labels.map((label, i) => [label, withUnit(formatValue(chart.series[0].values[i], false), chart.unit), `${(chart.series[0].values[i] / total * 100).toFixed(1)}%`]) };
  }
  return { head: ["", ...chart.series.map((series, i) => series.name ?? (chart.series.length > 1 ? `Series ${i + 1}` : "Value"))], rows: chart.labels.map((label, i) => [label, ...chart.series.map(series => withUnit(formatValue(series.values[i], false), chart.unit))]) };
}

// ── a plan and a tally (the other two views of work in progress) ────────────────────────────────────────────

export const STEP_STATUSES = ["pending", "active", "done", "failed", "skipped"] as const;
export type StepStatus = typeof STEP_STATUSES[number];
export interface PlanStep { text: string; status: StepStatus }
export const PLAN_LIMITS = { steps: 20, text: 140 } as const;

/** Where a plan stands, in a few words ("3 of 7 done", "3 of 7 done · 1 failed"). */
export function planProgress(steps: readonly PlanStep[]): string {
  const done = steps.filter(step => step.status === "done").length, failed = steps.filter(step => step.status === "failed").length;
  return `${done} of ${steps.length} done${failed ? ` · ${failed} failed` : ""}`;
}

export interface Tally { passed: number; failed: number; skipped?: number }
export const TALLY_MAX = 10_000_000;

/** A tally's parts in order, with the words that go beside them (a colour never stands alone). */
export function tallyParts(tally: Tally): { key: "passed" | "failed" | "skipped"; count: number; share: number }[] {
  const total = tally.passed + tally.failed + (tally.skipped ?? 0);
  return (["passed", "failed", "skipped"] as const).map(key => ({ key, count: tally[key] ?? 0, share: total ? (tally[key] ?? 0) / total : 0 })).filter(part => part.count > 0);
}
