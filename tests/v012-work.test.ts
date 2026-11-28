import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverSkills } from "../scripts/lib/pluginPackage";
import {
  CHART_LIMITS, chartTable, checkChart, formatValue, layoutPlot, layoutShare, MARKS, niceScale, planProgress, tallyParts, withUnit, type ChartSpec,
} from "../src/core/chart";
import { describePresentation } from "../src/core/presentation";
import { routePresentation } from "../src/core/presentationRouter";
import type { HubSnapshot } from "../src/host/hub/protocol";
import { presentationSchema } from "../src/host/hub/protocol";
import { connectAion } from "./helpers";

type Result = { isError?: boolean; content: { text: string }[]; structuredContent?: { ok: boolean; message: string; shown?: string; presentation?: { kind: string; route: string; description: string; hold_seconds: number } } };
const call = async (aion: Awaited<ReturnType<typeof connectAion>>, name: string, args: Record<string, unknown>) => await aion.call(name, args) as Result;
const state = (aion: Awaited<ReturnType<typeof connectAion>>) => aion.link.run(backend => backend.state()) as Promise<HubSnapshot>;
const chart = (value: unknown) => { const checked = checkChart(value); assert.ok(checked.ok, checked.ok ? "" : checked.problem); return checked.chart; };
const problem = (value: unknown) => { const checked = checkChart(value); assert.ok(!checked.ok, "expected a refusal"); return checked.problem; };

test("v0.12 charts: data is checked and said back plainly — the form's limits, one value per label, names where a legend needs them", () => {
  const bars = chart({ kind: "bar", labels: ["a", "b", 3], series: [{ values: [1, 2, 3] }], unit: " ms " });
  assert.deepEqual(bars, { kind: "bar", labels: ["a", "b", "3"], series: [{ values: [1, 2, 3] }], unit: "ms" }, "tidied: labels are text, the unit is trimmed");
  assert.match(problem({ kind: "pie", labels: ["a", "b"], series: [{ values: [1, 2] }] }), /chart\.kind must be one of bar, line, share/, "no pie: close slices cannot be compared");
  assert.match(problem({ kind: "bar", labels: ["only"], series: [{ values: [7] }] }), /one value is a number, not a chart \(show_glyph\)/);
  assert.match(problem({ kind: "bar", labels: ["a", "b"], series: [{ values: [1] }] }), /series 1 needs one value per label \(2\)/);
  assert.match(problem({ kind: "line", labels: ["a", "b"], series: [{ values: [1, Number.NaN] }] }), /every value must be a finite number/);
  assert.match(problem({ kind: "line", labels: ["a", "b"], series: [{ values: [1, 2] }, { values: [2, 3] }] }), /each needs a name/);
  assert.match(problem({ kind: "line", labels: ["a", "b"], series: [{ name: "x", values: [1, 2] }, { name: "x", values: [2, 3] }] }), /names must differ/);
  assert.match(problem({ kind: "line", labels: ["a", "b"], series: Array.from({ length: 5 }, (_, i) => ({ name: `s${i}`, values: [1, 2] })) }), /at most 4 series can be told apart/);
  assert.match(problem({ kind: "bar", labels: Array.from({ length: 25 }, (_, i) => `l${i}`), series: [{ values: Array(25).fill(1) }] }), /at most 24 labels/);
  assert.match(problem({ kind: "bar", labels: Array.from({ length: 20 }, (_, i) => `l${i}`), series: [1, 2, 3].map(n => ({ name: `s${n}`, values: Array(20).fill(n) })) }), /60 bars is too many to read \(at most 48\)/);
  assert.match(problem({ kind: "share", labels: ["a", "b"], series: [{ name: "x", values: [1, 2] }, { name: "y", values: [1, 2] }] }), /exactly one series/);
  assert.match(problem({ kind: "share", labels: ["a", "b", "c", "d", "e", "f", "g"], series: [{ values: [1, 1, 1, 1, 1, 1, 1] }] }), /at most 6 labels.*group the smallest into "Other"/);
  assert.match(problem({ kind: "share", labels: ["a", "b"], series: [{ values: [3, -1] }] }), /cannot be negative/);
  assert.match(problem({ kind: "share", labels: ["a", "b"], series: [{ values: [0, 0] }] }), /a whole greater than zero/);
  // Data, never markup or code: unknown fields are refused, text is plain, and control characters go.
  assert.match(problem({ kind: "bar", labels: ["a", "b"], series: [{ values: [1, 2] }], script: "alert(1)" }), /chart\.script is not a chart field/);
  assert.match(problem({ kind: "bar", labels: ["a", "b"], series: [{ values: [1, 2], color: "red" }] }), /color is not a field/);
  assert.deepEqual(chart({ kind: "bar", labels: ["<b>x</b>", "a\u0000\nb"], series: [{ values: [1, 2] }] }).labels, ["<b>x</b>", "a b"], "kept as text (the card never parses it)");
  assert.match(problem({ kind: "bar", labels: ["a", "x".repeat(CHART_LIMITS.label + 1)], series: [{ values: [1, 2] }] }), /every label needs 1–24 characters/);
  assert.match(problem("bar"), /chart must be an object/);
});

test("v0.12 charts: numbers as people read them, on scales of clean steps", () => {
  assert.deepEqual([0, 7, 42.5, 0.125, 999.4, 1284, 9999].map(n => formatValue(n)), ["0", "7", "42.5", "0.125", "999", "1,284", "9,999"]);
  assert.deepEqual([12_900, 4_200_000, 1_500_000_000, 10_000, 123_456].map(n => formatValue(n)), ["12.9K", "4.2M", "1.5B", "10K", "123K"]);
  assert.equal(formatValue(-3.5), "−3.5");
  assert.equal(formatValue(2000, true), "2K", "one style along an axis that reaches ten thousand");
  assert.deepEqual([withUnit("42", "%"), withUnit("120", "ms"), withUnit("7")], ["42%", "120 ms", "7"]);
  assert.deepEqual(niceScale(0, 3640, true).ticks, [0, 1000, 2000, 3000, 4000]);
  assert.deepEqual(niceScale(12, 87, true).ticks, [0, 50, 100], "bars always start at zero: their length is the value");
  assert.deepEqual(niceScale(-30, 45, true).ticks, [-40, -20, 0, 20, 40, 60]);
  assert.deepEqual(niceScale(0.2, 0.9, true).ticks, [0, 0.5, 1]);
  assert.deepEqual(niceScale(5, 5, true).ticks.includes(0), true);
  const far = niceScale(980, 1020, false);
  assert.ok(far.min > 0 && far.min <= 980 && far.max >= 1020, `a line far from zero keeps its detail (${far.ticks.join(", ")})`);
});

test("v0.12 charts: the layout keeps the marks thin, inside the plot and honest", () => {
  const spec = chart({ kind: "bar", labels: ["presence.html", "aion-mcp", "aion-sim", "aion-hook"], series: [{ name: "v0.11", values: [3606, 2003, 506, 2] }, { name: "v0.12", values: [3640, 2019, 506, 2] }], unit: "KB" });
  const bars = layoutPlot(spec, 500, 250);
  assert.equal(bars.bars.length, 8);
  assert.ok(bars.bars.every(bar => bar.width <= MARKS.bar && bar.x >= bars.plot.x && bar.x + bar.width <= bars.plot.x + bars.plot.width));
  assert.ok(bars.bars.every(bar => Math.abs(bar.y + bar.height - bars.baseline) < 1e-6), "every bar stands on the zero line");
  const [first, second] = bars.bars.filter(bar => bar.index === 0).sort((a, b) => a.x - b.x);
  assert.ok(Math.abs(second.x - (first.x + first.width) - MARKS.gap) < 1e-6, "2 px of surface between neighbours, not a border");
  assert.ok(Math.abs(bars.bars[0].height / bars.bars[1].height - 3606 / 2003) < 1e-6, "lengths are proportional to the values");
  assert.deepEqual(bars.direct, [], "two series: no figures on the bars (their largest values would collide)");
  assert.deepEqual(layoutPlot(chart({ kind: "bar", labels: ["a", "b", "c"], series: [{ values: [3, 9, 4] }] }), 500, 250).direct.map(label => [label.index, label.text]), [[1, "9"]], "one series: its largest value is printed");
  const down = layoutPlot(chart({ kind: "bar", labels: ["a", "b"], series: [{ values: [5, -3] }] }), 500, 250);
  assert.ok(down.bars[1].negative && down.bars[1].y >= down.baseline - 1e-6 && down.bars[0].y < down.baseline, "a negative bar hangs below zero");
  // Many labels: only those that fit are printed, and none touch.
  const long = layoutPlot(chart({ kind: "line", labels: Array.from({ length: 60 }, (_, i) => `2026-01-${String(i % 28 + 1).padStart(2, "0")}`), series: [{ values: Array.from({ length: 60 }, (_, i) => Math.sin(i / 5) * 10 + 50) }] }), 500, 250);
  assert.ok(long.labels.length >= 2 && long.labels.length <= 8, `${long.labels.length} of 60 labels`);
  assert.ok(long.labels.every((label, i) => i === 0 || label.x - long.labels[i - 1].x >= 60));
  assert.equal(long.lines[0].points.length, 60);
  assert.ok(long.lines[0].points.every(point => point.y >= long.plot.y - 1e-6 && point.y <= long.plot.y + long.plot.height + 1e-6));
  assert.equal(long.direct.length, 1, "the end of the line is labelled");
  // Two lines that end together: no stacked end labels (the legend and the hover say it).
  assert.deepEqual(layoutPlot(chart({ kind: "line", labels: ["a", "b", "c"], series: [{ name: "x", values: [1, 5, 9] }, { name: "y", values: [9, 5, 9.1] }] }), 500, 250).direct, []);
});

test("v0.12 charts: a share is one whole — widths are the shares, a figure is printed only where it fits, the table says the rest", () => {
  const spec = chart({ kind: "share", labels: ["Core", "Geography", "Music", "Tiny"], series: [{ name: "Bytes", values: [600, 300, 95, 5] }] });
  const layout = layoutShare(spec, 440);
  assert.ok(Math.abs(layout.parts.reduce((sum, part) => sum + part.width, 0) + MARKS.gap * 3 - 440) < 1e-6, "the parts and their gaps fill the bar exactly");
  assert.deepEqual(layout.parts.map(part => part.text), ["60%", "30%", "10%", null], "the 5-unit part is too narrow for its figure: it prints none");
  assert.ok(Math.abs(layout.parts[0].width / layout.parts[1].width - 2) < 1e-6);
  assert.equal(layoutShare(chart({ kind: "share", labels: ["a", "b", "c"], series: [{ values: [1, 0, 1] }] }), 440).parts[1].width, 0, "a part at zero draws nothing");
  assert.deepEqual(chartTable(spec), { head: ["", "Bytes", "Share"], rows: [["Core", "600", "60.0%"], ["Geography", "300", "30.0%"], ["Music", "95", "9.5%"], ["Tiny", "5", "0.5%"]] });
  assert.deepEqual(chartTable(chart({ kind: "bar", labels: ["a", "b"], series: [{ name: "x", values: [1200, 2] }, { name: "y", values: [3, 4.5] }], unit: "ms" })),
    { head: ["", "x", "y"], rows: [["a", "1,200 ms", "3 ms"], ["b", "2 ms", "4.5 ms"]] });
});

test("v0.12 show_artifact: a chart of real numbers becomes a card; a bad one is refused with what to fix and changes nothing", async () => {
  const aion = await connectAion();
  try {
    const shown = await call(aion, "show_artifact", { type: "chart", title: "Bundle size", chart: { kind: "bar", labels: ["page", "server"], series: [{ values: [3606, 2003] }], unit: "KB" } });
    assert.equal(shown.isError, undefined, shown.content[0].text);
    assert.deepEqual([shown.structuredContent!.presentation!.kind, shown.structuredContent!.presentation!.route, shown.structuredContent!.presentation!.description], ["artifact", "card", "bar chart: Bundle size"]);
    const snapshot = await state(aion);
    assert.deepEqual((snapshot.presentation as { chart: ChartSpec }).chart, { kind: "bar", labels: ["page", "server"], series: [{ values: [3606, 2003] }], unit: "KB" });
    const revision = snapshot.revision;
    for (const [args, says] of [
      [{ type: "chart", title: "x" }, /^chart-required/],
      [{ type: "chart", title: "x", chart: { kind: "share", labels: ["a", "b"], series: [{ values: [1, -1] }] } }, /^chart-invalid: a share's parts cannot be negative\. Fix it and try again; never invent numbers to fill a chart\./],
      [{ type: "chart", title: "x", chart: { kind: "bar", labels: ["a"], series: [{ values: [1] }] } }, /^chart-invalid: a bar chart needs at least two labels/],
    ] as const) {
      const refused = await call(aion, "show_artifact", args);
      assert.equal(refused.isError, true);
      assert.match(refused.content[0].text, says);
    }
    assert.equal((await state(aion)).revision, revision, "a refused chart changes nothing");
    // The schema itself refuses what is not data.
    assert.equal((await call(aion, "show_artifact", { type: "chart", title: "x", chart: { kind: "bar", labels: ["a", "b"], series: [{ values: [1, 2] }], html: "<b>" } })).isError, true);
  } finally { await aion.close(); }
});

test("v0.12 show_artifact: a plan stands while the work goes on, and says where it stands", async () => {
  const aion = await connectAion();
  try {
    const steps = [{ text: "Read the planner", status: "done" }, { text: "Add the cache", status: "active" }, { text: "Write the tests" }];
    const shown = await call(aion, "show_artifact", { type: "plan", title: "Route caching", steps });
    assert.equal(shown.isError, undefined, shown.content[0].text);
    assert.equal(shown.structuredContent!.shown, "1 of 3 done");
    assert.deepEqual([shown.structuredContent!.presentation!.route, shown.structuredContent!.presentation!.description, shown.structuredContent!.presentation!.hold_seconds], ["card", "plan: Route caching (1 of 3 done)", 300]);
    const first = await state(aion);
    assert.deepEqual((first.presentation as { steps: unknown }).steps, [{ text: "Read the planner", status: "done" }, { text: "Add the cache", status: "active" }, { text: "Write the tests", status: "pending" }], "a step without a status is to do");
    const again = await call(aion, "show_artifact", { type: "plan", title: "Route caching", steps: [{ text: "Read the planner", status: "done" }, { text: "Add the cache", status: "failed" }, { text: "Write the tests", status: "skipped" }], hold_seconds: 60 });
    assert.equal(again.structuredContent!.shown, "1 of 3 done · 1 failed");
    assert.equal(again.structuredContent!.presentation!.hold_seconds, 60);
    assert.match((await call(aion, "show_artifact", { type: "plan", title: "x" })).content[0].text, /^steps-required/);
    assert.equal((await call(aion, "show_artifact", { type: "plan", title: "x", steps: [{ text: "a", status: "almost" }] })).isError, true);
    assert.equal((await call(aion, "show_artifact", { type: "plan", title: "x", steps: Array.from({ length: 21 }, () => ({ text: "a" })) })).isError, true, "at most 20 steps");
  } finally { await aion.close(); }
  assert.equal(planProgress([{ text: "a", status: "pending" }]), "0 of 1 done");
});

test("v0.12 show_result: a test run's counts travel with the result; the parts are in order and never a colour alone", async () => {
  const aion = await connectAion();
  try {
    const shown = await call(aion, "show_result", { title: "Tests", summary: "461 of 470 passed", status: "partial", tally: { passed: 461, failed: 2, skipped: 7 } });
    assert.equal(shown.isError, undefined);
    assert.deepEqual((await state(aion)).presentation && ((await state(aion)).presentation as { tally: unknown }).tally, { passed: 461, failed: 2, skipped: 7 });
    assert.equal((await call(aion, "show_result", { title: "Tests", summary: "x", tally: { passed: -1, failed: 0 } })).isError, true);
    assert.equal((await call(aion, "show_result", { title: "Tests", summary: "x", tally: { passed: 1.5, failed: 0 } })).isError, true);
    const plain = await call(aion, "show_result", { title: "Done", summary: "Build successful", status: "success" });
    assert.equal(plain.isError, undefined);
    assert.equal(((await state(aion)).presentation as { tally?: unknown }).tally, undefined, "a result without counts is as it always was");
  } finally { await aion.close(); }
  assert.deepEqual(tallyParts({ passed: 461, failed: 2, skipped: 7 }).map(part => [part.key, part.count]), [["passed", 461], ["failed", 2], ["skipped", 7]]);
  assert.deepEqual(tallyParts({ passed: 48, failed: 0 }).map(part => part.key), ["passed"], "a part at zero draws nothing");
  assert.ok(Math.abs(tallyParts({ passed: 3, failed: 1 }).reduce((sum, part) => sum + part.share, 0) - 1) < 1e-9);
});

test("v0.12 the hub checks a chart, a plan and a tally again, whoever sends them", () => {
  const ok = (content: unknown) => presentationSchema.safeParse(content).success;
  const good = { kind: "artifact", type: "chart", title: "t", chart: { kind: "line", labels: ["a", "b"], series: [{ values: [1, 2] }] } };
  assert.equal(ok(good), true);
  assert.equal(ok({ ...good, chart: { kind: "line", labels: ["a", "b"], series: [{ values: [1] }] } }), false, "a chart the checker refuses");
  assert.equal(ok({ ...good, chart: { ...good.chart, labels: ["a ", "b"] } }), false, "only a chart exactly as the checker returns it");
  assert.equal(ok({ ...good, chart: { ...good.chart, onclick: "x" } }), false);
  assert.equal(ok({ kind: "artifact", type: "text", title: "t", content: "c", chart: good.chart }), false, "a chart belongs to a chart");
  assert.equal(ok({ kind: "artifact", type: "chart", title: "t" }), false);
  assert.equal(ok({ kind: "artifact", type: "plan", title: "t", steps: [{ text: "a", status: "done" }] }), true);
  assert.equal(ok({ kind: "artifact", type: "plan", title: "t", steps: [{ text: "a", status: "done", href: "x" }] }), false);
  assert.equal(ok({ kind: "artifact", type: "plan", title: "t", steps: [] }), false);
  assert.equal(ok({ kind: "artifact", type: "list", title: "t", items: ["a"], steps: [{ text: "a", status: "done" }] }), false);
  assert.equal(ok({ kind: "result", title: "t", summary: "s", status: "info", details: [], tally: { passed: 1, failed: 0 } }), true);
  assert.equal(ok({ kind: "result", title: "t", summary: "s", status: "info", details: [], tally: { passed: 1, failed: 0, flaky: 2 } }), false);
  assert.equal(routePresentation({ content: { kind: "artifact", type: "chart", title: "t", chart: good.chart as ChartSpec } }).route, "card");
  assert.equal(describePresentation({ kind: "artifact", type: "plan", title: "Ship it", steps: [{ text: "a", status: "done" }, { text: "b", status: "active" }] }), "plan: Ship it (1 of 2 done)");
});

test("v0.12 skill: the work views are taught where work is presented, with the rule that a chart is never of invented numbers", () => {
  const skill = discoverSkills().find(item => item.name === "aion-presence")!;
  assert.match(skill.body, /`type: "plan"`/);
  assert.match(skill.body, /`type: "chart"`/);
  assert.match(skill.body, /`tally`/);
  assert.match(skill.body, /never (?:of )?(?:numbers you )?(?:estimated|invented|estimates)/i);
  assert.ok(skill.body.includes("(references/work.md)"));
  const work = skill.references.find(reference => reference.file === "references/work.md")!.text;
  assert.match(work, /bar.*line.*share/s);
  assert.match(work, /not on every tool call/);
  assert.match(work, /`chart-invalid`/);
});
