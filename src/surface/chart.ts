import {
  chartTable, formatValue, layoutPlot, layoutShare, MARKS, planProgress, tallyParts, withUnit,
  type ChartSpec, type PlanStep, type PlotLayout, type Tally,
} from "../core/chart";
import type { PlotSpec } from "../circuit/measure";
import { fromX, layoutPanel, plotDomain, plotLeft, toX, valueAt } from "../circuit/plotLayout";
import { formatEng } from "../circuit/units";

/**
 * The views of work in a card (v0.12): a chart drawn from checked data, a plan with where it stands, a test tally.
 * Everything is built node by node (textContent and attributes, never parsed markup); the numbers come from
 * src/core/chart.ts, which lays them out without a DOM. Colours are roles in styles.css (`--series-n`, validated on the
 * card's own dark surface); text is never coloured by its series.
 */
const SVG = "http://www.w3.org/2000/svg";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}, className?: string) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (className) node.setAttribute("class", className);
  return node;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const round = (value: number) => Math.round(value * 10) / 10;

/** A column with its data end rounded and its foot square on the baseline. */
function barPath(x: number, y: number, width: number, height: number, down: boolean): string {
  const r = Math.min(4, width / 2, height);
  const [l, t, rgt, b] = [round(x), round(y), round(x + width), round(y + height)];
  return down
    ? `M${l},${t}H${rgt}V${round(b - r)}Q${rgt},${b} ${round(rgt - r)},${b}H${round(l + r)}Q${l},${b} ${l},${round(b - r)}Z`
    : `M${l},${b}V${round(t + r)}Q${l},${t} ${round(l + r)},${t}H${round(rgt - r)}Q${rgt},${t} ${rgt},${round(t + r)}V${b}Z`;
}

const WIDTH = 500, HEIGHT = 250;

function legend(chart: ChartSpec, names: string[], values?: string[]): HTMLElement {
  const list = el("ul", "chart-legend");
  for (const [i, name] of names.entries()) {
    const item = el("li");
    const key = el("span", `chart-key series-${i + 1}${chart.kind === "line" ? " line" : ""}`);
    key.setAttribute("aria-hidden", "true");
    item.append(key, el("span", "chart-name", name));
    if (values) item.append(el("span", "chart-figure", values[i]));
    list.append(item);
  }
  return list;
}

function table(chart: ChartSpec): HTMLElement {
  const data = chartTable(chart), node = el("table", "chart-table");
  const head = el("tr");
  for (const cell of data.head) head.append(el("th", undefined, cell));
  node.append(head);
  for (const row of data.rows) {
    const line = el("tr");
    for (const [i, cell] of row.entries()) line.append(el(i ? "td" : "th", undefined, cell));
    node.append(line);
  }
  return node;
}

function plot(chart: ChartSpec, layout: PlotLayout, tip: HTMLElement): SVGSVGElement {
  const root = svg("svg", { viewBox: `0 0 ${layout.width} ${layout.height}`, role: "img" }, `chart-plot ${layout.kind}`);
  root.setAttribute("aria-label", `${chart.kind} chart: ${chart.labels.length} ${chart.kind === "line" ? "points" : "groups"}, ${chart.series.length} series. The table below it has every value.`);
  const { plot: box } = layout;
  for (const tick of layout.ticks) {
    root.append(svg("line", { x1: box.x, x2: box.x + box.width, y1: round(tick.y), y2: round(tick.y) }, tick.value === 0 ? "chart-axis" : "chart-grid"));
    const text = svg("text", { x: box.x - 8, y: round(tick.y + 3.5), "text-anchor": "end" }, "chart-tick");
    text.textContent = tick.text;
    root.append(text);
  }
  for (const label of layout.labels) {
    const first = label.index === 0 && layout.kind === "line", last = label.index === chart.labels.length - 1 && layout.kind === "line";
    const text = svg("text", { x: round(label.x), y: box.y + box.height + 16, "text-anchor": first ? "start" : last ? "end" : "middle" }, "chart-tick");
    text.textContent = label.text;
    root.append(text);
  }
  const marks = svg("g");
  for (const bar of layout.bars) {
    if (bar.height <= 0) continue;
    const mark = svg("path", { d: barPath(bar.x, bar.y, bar.width, bar.height, bar.negative) }, `chart-bar series-${bar.series + 1}`);
    mark.dataset.index = String(bar.index);
    marks.append(mark);
  }
  for (const line of layout.lines) {
    marks.append(svg("path", { d: line.points.map((point, i) => `${i ? "L" : "M"}${round(point.x)},${round(point.y)}`).join("") }, `chart-line series-${line.series + 1}`));
    const end = line.points[line.points.length - 1];
    marks.append(svg("circle", { cx: round(end.x), cy: round(end.y), r: MARKS.dot }, `chart-dot series-${line.series + 1}`));
  }
  root.append(marks);
  for (const label of layout.direct) {
    const text = svg("text", { x: round(label.x), y: round(label.y), "text-anchor": label.anchor }, "chart-value");
    text.textContent = label.text;
    root.append(text);
  }
  // The hover layer: the whole slot of a label answers, not only its thin mark; the keyboard reaches the same values.
  const cursor = svg("line", { y1: box.y, y2: box.y + box.height, x1: 0, x2: 0 }, "chart-cursor");
  const dots = chart.series.map((_, s) => svg("circle", { r: MARKS.dot, cx: 0, cy: 0 }, `chart-dot hover series-${s + 1}`));
  cursor.setAttribute("visibility", "hidden");
  for (const dot of dots) dot.setAttribute("visibility", "hidden");
  if (layout.kind === "line") root.append(cursor, ...dots);
  const show = (index: number) => {
    tip.replaceChildren(el("strong", undefined, chart.labels[index]));
    for (const [s, series] of chart.series.entries()) {
      const row = el("span", "chart-tip-row");
      const key = el("span", `chart-key series-${s + 1}${chart.kind === "line" ? " line" : ""}`);
      row.append(key, el("span", "chart-figure", withUnit(formatValue(series.values[index], false), chart.unit)), el("span", "chart-name", series.name ?? ""));
      tip.append(row);
    }
    const x = layout.slots[index] / layout.width * 100;
    tip.style.left = `${Math.min(78, Math.max(4, x))}%`;
    tip.hidden = false;
    for (const mark of marks.querySelectorAll<SVGPathElement>(".chart-bar")) mark.classList.toggle("dim", mark.dataset.index !== String(index));
    if (layout.kind === "line") {
      cursor.setAttribute("x1", String(round(layout.slots[index]))); cursor.setAttribute("x2", String(round(layout.slots[index])));
      cursor.setAttribute("visibility", "visible");
      for (const [s, dot] of dots.entries()) {
        dot.setAttribute("cx", String(round(layout.lines[s].points[index].x))); dot.setAttribute("cy", String(round(layout.lines[s].points[index].y)));
        dot.setAttribute("visibility", "visible");
      }
    }
  };
  const hide = () => {
    tip.hidden = true;
    cursor.setAttribute("visibility", "hidden");
    for (const dot of dots) dot.setAttribute("visibility", "hidden");
    for (const mark of marks.querySelectorAll(".chart-bar")) mark.classList.remove("dim");
  };
  const nearest = (clientX: number) => {
    const bounds = root.getBoundingClientRect(), x = (clientX - bounds.left) / bounds.width * layout.width;
    return layout.slots.reduce((best, slot, i) => Math.abs(slot - x) < Math.abs(layout.slots[best] - x) ? i : best, 0);
  };
  let focused = 0;
  root.tabIndex = 0;
  root.addEventListener("pointermove", event => show(focused = nearest(event.clientX)));
  root.addEventListener("pointerleave", hide);
  root.addEventListener("focus", () => show(focused));
  root.addEventListener("blur", hide);
  root.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    show(focused = Math.max(0, Math.min(chart.labels.length - 1, focused + (event.key === "ArrowRight" ? 1 : -1))));
  });
  return root;
}

function share(chart: ChartSpec): HTMLElement {
  const layout = layoutShare(chart, 100), bar = el("div", "chart-share");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", `One whole in ${chart.labels.length} parts: ${chart.labels.map((label, i) => `${label} ${Math.round(layout.parts[i].share * 100)}%`).join(", ")}.`);
  // Laid out in percent, so the bar follows the card's width; whether a figure fits is decided at the card's usual width.
  const fit = layoutShare(chart, 440);
  for (const part of layout.parts) {
    if (part.value <= 0) continue;
    const block = el("span", `chart-part series-${Math.min(part.index, 5) + 1}`, fit.parts[part.index].text ?? "");
    block.style.flex = `${part.share} 1 0`;
    block.title = `${chart.labels[part.index]}: ${withUnit(formatValue(part.value, false), chart.unit)} (${(part.share * 100).toFixed(1)}%)`;
    bar.append(block);
  }
  return bar;
}

/** A chart for a card: the plot (or the segmented bar), its legend, and the table that says every value in words. */
export function buildChart(chart: ChartSpec): HTMLElement {
  const root = el("div", `chart ${chart.kind}`);
  if (chart.unit && chart.kind !== "share") root.append(el("p", "chart-unit", chart.unit));
  if (chart.kind === "share") {
    const layout = layoutShare(chart, 440);
    root.append(share(chart));
    // The legend names the parts in order and gives the figures the bar had no room to print.
    const compact = Math.max(...layout.parts.map(part => part.value)) >= 10_000;      // one style for the whole column
    root.append(legend(chart, chart.labels, layout.parts.map(part => `${withUnit(formatValue(part.value, compact), chart.unit)}${part.text ? "" : ` · ${Math.round(part.share * 100)}%`}`)));
  } else {
    const frame = el("div", "chart-frame"), tip = el("div", "chart-tip");
    tip.hidden = true;
    frame.append(plot(chart, layoutPlot(chart, WIDTH, HEIGHT), tip), tip);
    root.append(frame);
    if (chart.series.length > 1) root.append(legend(chart, chart.series.map(series => series.name ?? "")));
  }
  const values = table(chart), toggle = el("button", "chart-toggle", "Show the values");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  values.hidden = true;
  toggle.addEventListener("click", () => {
    values.hidden = !values.hidden;
    toggle.textContent = values.hidden ? "Show the values" : "Hide the values";
    toggle.setAttribute("aria-expanded", String(!values.hidden));
  });
  root.append(toggle, values);
  return root;
}

const STEP_WORDS: Record<PlanStep["status"], string> = { pending: "to do", active: "in progress", done: "done", failed: "failed", skipped: "skipped" };

/** A plan: its steps in order, each with a mark and the word for where it stands; the step in hand stands out. */
export function buildPlan(steps: readonly PlanStep[]): HTMLElement {
  const root = el("div", "plan");
  root.append(el("p", "plan-progress", planProgress(steps)));
  const list = el("ol", "plan-steps");
  for (const step of steps) {
    const item = el("li", `plan-step ${step.status}`);
    const mark = el("span", "plan-mark");
    mark.setAttribute("aria-hidden", "true");
    const state = el("span", "plan-state", STEP_WORDS[step.status]);
    item.append(mark, el("span", "plan-text", step.text), state);
    if (step.status === "active") item.setAttribute("aria-current", "step");
    list.append(item);
  }
  root.append(list);
  return root;
}

/** A test run's counts: a thin bar in three parts, and the same counts in words beside their marks. */
export function buildTally(tally: Tally): HTMLElement {
  const root = el("div", "tally"), parts = tallyParts(tally);
  const bar = el("div", "tally-bar");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", parts.map(part => `${part.count} ${part.key}`).join(", "));
  const words = el("ul", "tally-words");
  for (const part of parts) {
    const block = el("span", `tally-part ${part.key}`);
    block.style.flex = `${part.share} 1 0`;
    bar.append(block);
    const item = el("li");
    const key = el("span", `tally-key ${part.key}`);
    key.setAttribute("aria-hidden", "true");
    item.append(key, el("span", "tally-count", formatValue(part.count, false)), ` ${part.key}`);
    words.append(item);
  }
  root.append(bar, words);
  return root;
}

// ── v0.13: a solver's plot — waveforms over time, a response over frequency ─────────────────────────────────

const PLOT_WIDTH = 520, PANEL_HEIGHT = 150;

/** A plot for a card: its panels over one x axis, a legend, a read-out that follows the pointer, the readings, the circuit. */
export function buildPlotCard(spec: PlotSpec): HTMLElement {
  const root = el("div", "chart plot");
  const domain = plotDomain(spec), left = plotLeft(spec), frame = el("div", "chart-frame"), tip = el("div", "chart-tip");
  tip.hidden = true;
  const names = [...new Set(spec.panels.flatMap(panel => panel.traces.map(trace => trace.name)))];
  const slot = (name: string) => names.indexOf(name) % 4 + 1;
  const cursors: SVGLineElement[] = [];
  let reference: { left: number; width: number; plotX: number; plotWidth: number } | null = null;
  for (const [index, panel] of spec.panels.entries()) {
    const last = index === spec.panels.length - 1;
    const layout = layoutPanel(panel, spec, domain, PLOT_WIDTH, PANEL_HEIGHT + (last ? 14 : 0), last, left);
    const node = svg("svg", { viewBox: `0 0 ${layout.width} ${layout.height}`, role: "img" }, "chart-plot line panel");
    node.setAttribute("aria-label", `${panel.label} (${panel.unit}) over ${spec.x.label.toLowerCase()}: ${panel.traces.map(trace => trace.name).join(", ")}. The readings below give the numbers.`);
    const { plot: box } = layout;
    for (const tick of layout.yTicks) {
      node.append(svg("line", { x1: box.x, x2: box.x + box.width, y1: round(tick.y), y2: round(tick.y) }, tick.value === 0 ? "chart-axis" : "chart-grid"));
      const text = svg("text", { x: box.x - 8, y: round(tick.y + 3.5), "text-anchor": "end" }, "chart-tick");
      text.textContent = tick.text;
      node.append(text);
    }
    for (const tick of layout.xTicks) {
      node.append(svg("line", { x1: round(tick.x), x2: round(tick.x), y1: box.y, y2: box.y + box.height }, "chart-grid"));
      if (!last) continue;
      const text = svg("text", { x: round(tick.x), y: box.y + box.height + 16, "text-anchor": tick.x > box.x + box.width - 24 ? "end" : tick.x < box.x + 24 ? "start" : "middle" }, "chart-tick");
      text.textContent = tick.text;
      node.append(text);
    }
    const label = svg("text", { x: box.x + 6, y: box.y + 11 }, "chart-panel-label");
    label.textContent = `${panel.label} · ${panel.unit}`;
    for (const path of layout.paths) node.append(svg("path", { d: path.points.map(([x, y], i) => `${i ? "L" : "M"}${round(x)},${round(y)}`).join("") }, `chart-line series-${slot(path.name)}`));
    node.append(label);
    const cursor = svg("line", { y1: box.y, y2: box.y + box.height, x1: 0, x2: 0, visibility: "hidden" }, "chart-cursor");
    node.append(cursor);
    cursors.push(cursor);
    frame.append(node);
    if (index === 0) node.dataset.first = "1";
    reference ??= { left: 0, width: layout.width, plotX: box.x, plotWidth: box.width };
  }
  frame.append(tip);
  const show = (x: number) => {
    const px = toX(x, domain, reference!.plotX, reference!.plotWidth);
    for (const cursor of cursors) { cursor.setAttribute("x1", String(round(px))); cursor.setAttribute("x2", String(round(px))); cursor.setAttribute("visibility", "visible"); }
    tip.replaceChildren(el("strong", undefined, formatEng(x, spec.x.unit, 4)));
    for (const panel of spec.panels) for (const trace of panel.traces) {
      const row = el("span", "chart-tip-row");
      const value = valueAt(trace, x);
      row.append(el("span", `chart-key line series-${slot(trace.name)}`), el("span", "chart-figure", panel.unit === "dB" || panel.unit === "°" ? `${value.toFixed(panel.unit === "dB" ? 2 : 1)} ${panel.unit}` : formatEng(value, panel.unit, 4)), el("span", "chart-name", spec.panels.length > 1 && panel.unit !== "dB" && panel.unit !== "°" ? trace.name : `${trace.name}${panel.unit === "°" ? " phase" : ""}`));
      tip.append(row);
    }
    tip.style.left = `${Math.min(70, Math.max(4, px / reference!.width * 100))}%`;
    tip.hidden = false;
  };
  const hide = () => { tip.hidden = true; for (const cursor of cursors) cursor.setAttribute("visibility", "hidden"); };
  let focused = domain.log ? Math.sqrt(domain.min * domain.max) : (domain.min + domain.max) / 2;
  frame.tabIndex = 0;
  frame.addEventListener("pointermove", event => {
    const bounds = frame.getBoundingClientRect();
    show(focused = fromX((event.clientX - bounds.left) / bounds.width * reference!.width, domain, reference!.plotX, reference!.plotWidth));
  });
  frame.addEventListener("pointerleave", hide);
  frame.addEventListener("focus", () => show(focused));
  frame.addEventListener("blur", hide);
  frame.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const px = toX(focused, domain, reference!.plotX, reference!.plotWidth) + (event.key === "ArrowRight" ? 1 : -1) * reference!.plotWidth / 50;
    show(focused = fromX(px, domain, reference!.plotX, reference!.plotWidth));
  });
  root.append(frame);
  if (names.length > 1) {
    const list = el("ul", "chart-legend");
    for (const name of names) { const item = el("li"); const key = el("span", `chart-key line series-${slot(name)}`); key.setAttribute("aria-hidden", "true"); item.append(key, el("span", "chart-name", name)); list.append(item); }
    root.append(list);
  }
  // The readings: every number the solver's traces gave, in words — nothing is readable only by hovering.
  if (spec.rows.length) {
    const readings = el("table", "chart-table readings");
    for (const [probe, text] of spec.rows) { const row = el("tr"); row.append(el("th", undefined, probe), el("td", undefined, text)); readings.append(row); }
    root.append(readings);
  }
  for (const note of spec.notes) root.append(el("p", `caption${/no DC path|not set by/i.test(note) ? " warning" : ""}`, note));
  if (spec.circuit.length) {
    const about = spec.about ?? "the circuit";
    const toggle = el("button", "chart-toggle", `Show ${about}`), list = el("ul", "plot-circuit");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    list.hidden = true;
    for (const line of spec.circuit) list.append(el("li", undefined, line));
    toggle.addEventListener("click", () => { list.hidden = !list.hidden; toggle.textContent = `${list.hidden ? "Show" : "Hide"} ${about}`; toggle.setAttribute("aria-expanded", String(!list.hidden)); });
    root.append(toggle, list);
  }
  return root;
}
