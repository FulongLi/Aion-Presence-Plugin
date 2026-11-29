import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkPlot } from "../src/circuit/measure";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { checkSimArguments } from "../src/host/sim/commands";
import { freecadBridge } from "../src/host/sim/freecadBridge";
import { SimulationService, type SimReply } from "../src/host/sim/service";
import { findSimTools } from "../src/host/sim/tools";
import { sweepPlot, sweepRemaining, sweepRows, sweepValues, SWEEP_FORMAT, type SweepState } from "../src/sim/sweep";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.16: parameter sweeps. The values, the state and the plot are pure and tested here; the sweep itself runs against
 * FreeCAD, Gmsh and Elmer where they are installed (skipped elsewhere — not evidence either way).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");

test("v0.16 sweep values: a list, or steps from–to; 2–12 different finite numbers", () => {
  assert.deepEqual(sweepValues({ values: [2, 4, 8] }), { ok: true, values: [2, 4, 8] });
  assert.deepEqual(sweepValues({ from: 2, to: 8, steps: 4 }), { ok: true, values: [2, 4, 6, 8] });
  assert.deepEqual((sweepValues({ from: 1, to: 2 }) as { values: number[] }).values, [1, 1.25, 1.5, 1.75, 2]);
  assert.deepEqual((sweepValues({ from: 0.1, to: 0.3, steps: 3 }) as { values: number[] }).values, [0.1, 0.2, 0.3], "no floating-point dust in the values");
  for (const bad of [{ values: [1] }, { values: [1, 1] }, { values: Array.from({ length: 13 }, (_, i) => i) }, { from: 3, to: 3 }, { from: 1 }, { values: [1, 2], from: 0, to: 1 }]) {
    assert.equal(sweepValues(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(checkSimArguments("sweep", { component: "Bar", parameter: "Length", from: 50, to: 150, steps: 5 }).ok, true);
  assert.equal(checkSimArguments("sweep", {}).ok, true, "no arguments: continue the sweep under way");
  assert.equal(checkSimArguments("sweep", { cancel: true }).ok, true);
  assert.equal(checkSimArguments("sweep", { component: "Bar", parameter: "Length", values: [1, 2], factor: 2 }).ok, false);
});

test("v0.16 sweep plot: the dimension on a real axis, a panel per quantity; failures and what is left are said", () => {
  const state: SweepState = {
    format: SWEEP_FORMAT, component: "Plate", parameter: "Height", unit: "mm", original: 4, values: [2, 4, 6, 8], finished: false, restored: false, started: "2026-01-01T00:00:00Z",
    points: [
      { value: 6, run: 3, quantities: { max_temperature_K: 331.2, resistance_ohm: 2.0e-5 } },
      { value: 2, run: 1, quantities: { max_temperature_K: 352.5, resistance_ohm: 6.1e-5 } },
      { value: 4, error: "regeneration-failed: FreeCAD could not regenerate the model", quantities: {} },
    ],
  };
  assert.deepEqual(sweepRemaining(state), [8]);
  const plot = sweepPlot(state, { name: "Plate study", analysis: "electro-thermal" })!;
  assert.ok(checkPlot(plot), "a plot the card accepts");
  assert.deepEqual(plot.panels.map(p => `${p.label} (${p.unit})`), ["Max temperature (K)", "Resistance (Ω)"]);
  assert.deepEqual(plot.panels[0].traces[0].x, [2, 6], "in order of the dimension, solved values only");
  assert.equal(plot.x.unit, "mm");
  assert.match(plot.notes.join(" "), /1 of 4 values are still to be solved/);
  assert.match(plot.notes.join(" "), /No result at 4 mm: regeneration-failed/);
  const rows = sweepRows(state);
  assert.deepEqual(rows.map(r => r[0]), ["Height 2 mm", "Height 4 mm", "Height 6 mm"]);
  assert.match(rows[0][1], /max temperature 352\.5 K, resistance 61 µΩ/);
  assert.match(rows[1][1], /^no result/);
  // What stays the same over the sweep (a current that is given) gets no panel.
  const constant = { ...state, points: state.points.map(p => p.error ? p : { ...p, quantities: { ...p.quantities, current_A: 200 } }) };
  assert.deepEqual(sweepPlot(constant, { name: "x", analysis: "electric" })!.panels.map(p => p.label), ["Max temperature", "Resistance"]);
  assert.match(sweepRows(constant)[0][1], /max temperature/);
  // One solved value is a number, not a curve.
  assert.equal(sweepPlot({ ...state, points: state.points.slice(0, 1) }, { name: "x", analysis: "thermal" }), null);
  assert.match(sweepPlot({ ...state, finished: true, restored: true, points: state.points.slice(0, 2) }, { name: "x", analysis: "thermal" })!.notes.join(" "), /back at Height 4 mm/);
});

const tools = await findSimTools();
const missing = [!findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer"].filter(Boolean);
const real = { skip: missing.length ? `${missing.join(", ")} not installed: the real sweep is skipped` : false };
const SIGMA_CU = 5.8e7;

test("v0.16 real toolchain: a busbar's length swept 50–150 mm — every resistance is L/(σA); resumable; the model is set back", real, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const sim = new SimulationService({ root: join(home, "sim"), cad: freecadBridge(cad) });
  let study: string | undefined;
  const call = async (action: Parameters<SimulationService["handle"]>[0], args: Record<string, unknown> = {}): Promise<SimReply> => {
    const reply = await sim.handle(action, args, { study });
    if (reply.study) study = reply.study.id;
    return reply;
  };
  const must = async (action: Parameters<SimulationService["handle"]>[0], args: Record<string, unknown> = {}) => { const r = await call(action, args); assert.ok(r.ok, `${action}: ${r.message}`); return r; };
  type Sweep = { points: { value: number; run?: number; error?: string; quantities: Record<string, number> }[]; finished: boolean; restored: boolean; remaining: number; unit: string; original: number };
  const sweepOf = (r: SimReply) => r.data.sweep as Sweep;
  try {
    assert.ok((await cad.call("create_document", { name: "Busbar" })).ok);
    assert.ok((await cad.call("add_primitive", { kind: "box", length: 100, width: 10, height: 5, name: "Bar" })).ok);
    // Refusals first: nothing to sweep without a study that can be solved, or a dimension that exists.
    await must("create", { analysis: "electric" });
    const early = await call("sweep", { component: "Bar", parameter: "Length", values: [50, 100] });
    assert.ok(!early.ok && /not-ready/.test(early.message), early.message);
    await must("set_material", { bodies: "Bar", material: "copper" });
    await must("set_boundary", { faces: "left", type: "voltage", voltage: "1 mV" });
    await must("set_boundary", { faces: "right", type: "ground" });
    const wrong = await call("sweep", { component: "Bar", parameter: "Thickness", values: [1, 2] });
    assert.ok(!wrong.ok && /has no parameter "Thickness" \(its parameters: .*Length/.test(wrong.message), wrong.message);
    assert.ok(!(await call("sweep")).ok, "nothing to continue yet");

    // The first call is given no time beyond its first value; the following calls continue.
    let reply = await must("sweep", { component: "Bar", parameter: "length", from: 50, to: 150, steps: 3, wait_s: 0 });
    assert.equal(sweepOf(reply).unit, "mm");
    assert.equal(sweepOf(reply).original, 100);
    assert.equal(sweepOf(reply).finished, false);
    assert.equal(sweepOf(reply).points.length, 1);
    const twice = await call("sweep", { component: "Bar", parameter: "Length", values: [1, 2] });
    assert.ok(!twice.ok && /sweep-unfinished/.test(twice.message));
    for (let i = 0; i < 6 && !sweepOf(reply).finished; i++) reply = await must("sweep", { wait_s: 40 });
    const done = sweepOf(reply);
    assert.ok(done.finished && done.restored && done.remaining === 0);
    assert.deepEqual(done.points.map(p => p.value), [50, 100, 150]);
    for (const point of done.points) {
      const exact = (point.value / 1000) / (SIGMA_CU * 10e-3 * 5e-3);
      assert.ok(Math.abs(point.quantities.resistance_ohm - exact) / exact < 1e-3, `${point.value} mm: ${point.quantities.resistance_ohm} Ω vs ${exact} Ω`);
    }
    assert.ok(reply.plot && checkPlot(reply.plot));
    assert.deepEqual(reply.plot!.panels[0].traces[0].x, [50, 100, 150]);
    assert.match(reply.message, /The model is back at Length 100 mm/);
    const after = await cad.call("inspect", {}, { detail: true });
    assert.ok(after.ok && after.document!.solids[0].size_mm![0] === 100, "FreeCAD's model has its length again");
    console.log(`# sweep: R(50, 100, 150 mm) = ${done.points.map(p => p.quantities.resistance_ohm.toExponential(4)).join(", ")} Ω`);

    // A value the model cannot take is reported at that value; the others are still solved, and the model is set back.
    reply = await must("sweep", { component: "Bar", parameter: "Length", values: [80, -5, 120], wait_s: 50 });
    for (let i = 0; i < 6 && !sweepOf(reply).finished; i++) reply = await must("sweep", { wait_s: 40 });
    const mixed = sweepOf(reply);
    assert.ok(mixed.finished && mixed.restored);
    assert.ok(mixed.points.find(p => p.value === -5)!.error, "a negative length has no result, and says why");
    assert.equal(mixed.points.filter(p => !p.error).length, 2);
    // Cancelling puts the model back too.
    reply = await must("sweep", { component: "Bar", parameter: "Length", from: 60, to: 140, steps: 5, wait_s: 0 });
    reply = await must("sweep", { cancel: true });
    assert.ok(sweepOf(reply).restored && /cancelled/.test(reply.message));
    const end = await cad.call("inspect", {}, { detail: true });
    assert.ok(end.ok && end.document!.solids[0].size_mm![0] === 100);
  } finally { cad.stop(); }
});

test("v0.16 real toolchain: through the simulate tool, a sweep is presented as a plot card", real, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad });
  type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { presentation: { kind: string; type?: string; title?: string } | null; simulation?: Record<string, unknown> } };
  const tool = async (name: string, action: string, args: Record<string, unknown> = {}) => {
    const value = await aion.call(name, { action, args }) as Out;
    assert.ok(!value.isError, `${action}: ${value.content[0].text}`);
    return value;
  };
  try {
    await tool("cad_model", "create_document", { name: "Plate" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 40, width: 40, height: 4, name: "Plate" });
    await tool("simulate", "create", { analysis: "thermal" });
    await tool("simulate", "set_material", { bodies: "Plate", material: "aluminium" });
    await tool("simulate", "set_boundary", { faces: "top", type: "heat_flow", power: "5 W" });
    await tool("simulate", "set_boundary", { faces: "bottom", type: "convection", h: "200 W/(m2*K)", ambient: "25 °C" });
    let out = await tool("simulate", "sweep", { component: "Plate", parameter: "Height", values: [2, 8], wait_s: 50 });
    for (let i = 0; i < 4 && !(out.structuredContent!.simulation!.sweep as { finished: boolean }).finished; i++) out = await tool("simulate", "sweep", { wait_s: 45 });
    const sweep = out.structuredContent!.simulation!.sweep as { points: { value: number; quantities: Record<string, number> }[]; finished: boolean };
    assert.ok(sweep.finished);
    // 5 W through 16 cm² into 200 W/m²K: the base is 25 °C + 5/(200 × 0.0016) = 40.6 °C; a thicker plate adds q·t/k on top.
    const [thin, thick] = sweep.points.sort((a, b) => a.value - b.value).map(p => p.quantities.max_temperature_K);
    const base = 298.15 + 5 / (200 * 0.0016), slope = 5 / 0.0016 / 167; // aluminium 6061-T6: k = 167 W/(m·K)
    assert.ok(Math.abs(thin - (base + slope * 0.002)) < 0.01 && Math.abs(thick - (base + slope * 0.008)) < 0.01, `${thin} K, ${thick} K vs ${base + slope * 0.002}, ${base + slope * 0.008}`);
    assert.equal(out.structuredContent!.presentation?.kind, "artifact");
    const shown = (await aion.link.run(backend => backend.state())).presentation as { kind: string; type?: string; title?: string; plot?: { id: string } };
    assert.equal(shown.type, "plot");
    assert.match(shown.title ?? "", /Height sweep/);
    assert.ok(shown.plot?.id, "the plot travels as media, validated by the hub");
    assert.match(out.content[0].text, /say nothing about values in between/);
  } finally { cad.stop(); await aion.close(); }
});
