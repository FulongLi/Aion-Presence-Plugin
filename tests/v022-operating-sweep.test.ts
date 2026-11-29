import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkPlot } from "../src/circuit/measure";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { checkSimArguments } from "../src/host/sim/commands";
import { freecadBridge } from "../src/host/sim/freecadBridge";
import { SimulationService, type SimReply } from "../src/host/sim/service";
import { findSimTools } from "../src/host/sim/tools";
import { tempHome } from "./helpers";

/**
 * v0.22: sweeps of operating conditions — a boundary's current, voltage, temperature, coefficient or power, or a heat
 * source — besides dimensions. Against FreeCAD, Gmsh and Elmer where they are installed (skipped elsewhere).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");

test("v0.22 arguments: a sweep changes one thing — a dimension, a boundary's value or a source", () => {
  assert.equal(checkSimArguments("sweep", { boundary: "Terminal +", values: [100, 200, 300] }).ok, true);
  assert.equal(checkSimArguments("sweep", { boundary: "B3", quantity: "ambient", unit: "°C", from: 20, to: 60, steps: 3 }).ok, true);
  assert.equal(checkSimArguments("sweep", { source: "Q1", from: 1, to: 10 }).ok, true);
  assert.equal(checkSimArguments("sweep", { boundary: "B1", component: "Bar", parameter: "Length", values: [1, 2] }).ok, false);
  assert.equal(checkSimArguments("sweep", { boundary: "B1", source: "Q1", values: [1, 2] }).ok, false);
});

const tools = await findSimTools();
const missing = [!findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer"].filter(Boolean);
const real = { skip: missing.length ? `${missing.join(", ")} not installed: the real sweeps are skipped` : false };

test("v0.22 real toolchain: current, ambient temperature and source power are swept on one mesh; the study is set back", real, async () => {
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
  type Sweep = { component: string; parameter: string; unit: string; original: number; points: { value: number; error?: string; quantities: Record<string, number> }[]; finished: boolean; restored: boolean };
  const finish = async (reply: SimReply) => { let r = reply; for (let i = 0; i < 8 && !(r.data.sweep as Sweep).finished; i++) r = await must("sweep", { wait_s: 45 }); return r; };
  const sweepOf = (r: SimReply) => r.data.sweep as Sweep;
  try {
    assert.ok((await cad.call("create_document", { name: "Busbar" })).ok);
    assert.ok((await cad.call("add_primitive", { kind: "box", length: 100, width: 10, height: 5, name: "Bar" })).ok);
    await must("create", { analysis: "electrothermal" });
    await must("set_material", { bodies: "Bar", material: "copper" });
    await must("set_boundary", { faces: "left", type: "current", current: "200 A", name: "Terminal +" });
    await must("set_boundary", { faces: "right", type: "ground" });
    await must("set_boundary", { faces: "remaining", type: "convection", h: "20 W/(m2*K)", ambient: "20 °C", name: "Air" });
    const R0 = 0.1 / (5.8e7 * 50e-6), hA = 20 * 3100e-6;
    const rise = (p: { quantities: Record<string, number> }, ambient = 293.15) => p.quantities.max_temperature_K - ambient;

    // The terminal's current, by the boundary's name: the rise goes with I² (constant resistance, one-way).
    let reply = await finish(await must("sweep", { boundary: "terminal +", values: [100, 200, 300], wait_s: 50 }));
    let done = sweepOf(reply);
    assert.deepEqual([done.component, done.parameter, done.unit, done.original], ["Terminal +", "current", "A", 200]);
    assert.ok(done.finished && done.restored);
    for (const point of done.points) {
      const expected = point.value ** 2 * R0 / hA;
      assert.ok(Math.abs(rise(point) - expected) < 0.35 + 0.01 * expected, `${point.value} A: rise ${rise(point)} K vs ${expected} K`);
      assert.ok(Math.abs(point.quantities.resistance_ohm - R0) / R0 < 1e-3);
      assert.ok(Math.abs(point.quantities.current_A - point.value) / point.value < 1e-6, "the current that was asked for");
    }
    assert.ok(reply.plot && checkPlot(reply.plot));
    assert.deepEqual(reply.plot!.panels.map(p => p.label), ["Max temperature", "Joule heating", "Min temperature"], "what changes: not the resistance, and not the current that is the axis");
    assert.match(reply.message, /The study is back at current 200 A/);
    assert.match(reply.plot!.circuit.join(" "), /on the same mesh/);
    const after = await must("inspect");
    assert.match(JSON.stringify(after.data), /"current":200\b|200 A/, "the study's current is 200 A again");

    // The air's temperature, in °C: everything shifts with it.
    reply = await finish(await must("sweep", { boundary: "Air", quantity: "ambient", unit: "°C", values: [20, 40], wait_s: 50 }));
    done = sweepOf(reply);
    assert.deepEqual([done.parameter, done.unit, done.original], ["ambient", "°C", 20]);
    const [cool, warm] = [...done.points].sort((a, b) => a.value - b.value);
    assert.ok(Math.abs((warm.quantities.max_temperature_K - cool.quantities.max_temperature_K) - 20) < 0.01, "20 K warmer air, 20 K warmer bar");
    // A convection boundary has two values: which one must be said. A value it cannot take is reported at that value.
    const which = await call("sweep", { boundary: "Air", values: [10, 20] });
    assert.ok(!which.ok && /has h and ambient: say which with quantity/.test(which.message), which.message);
    const unknown = await call("sweep", { boundary: "Coolant", values: [10, 20] });
    assert.ok(!unknown.ok && /there is no boundary "Coolant"/.test(unknown.message));
    reply = await finish(await must("sweep", { boundary: "Air", quantity: "h", values: [10, -5, 40], wait_s: 50 }));
    done = sweepOf(reply);
    assert.ok(done.points.find(p => p.value === -5)!.error && done.points.filter(p => !p.error).length === 2 && done.restored);
    assert.ok(done.points.find(p => p.value === 10)!.quantities.max_temperature_K > done.points.find(p => p.value === 40)!.quantities.max_temperature_K + 20, "less cooling, hotter");

    // A heat source's power, in a thermal study of the same bar.
    await must("create", { analysis: "thermal", name: "Heated bar" });
    await must("set_material", { bodies: "Bar", material: "copper" });
    await must("set_boundary", { faces: "remaining", type: "convection", h: "20 W/(m2*K)", ambient: "20 °C" });
    await must("set_source", { bodies: "Bar", power: "2 W" });
    reply = await finish(await must("sweep", { source: "Q3", from: 1, to: 5, steps: 3, wait_s: 50 }));
    done = sweepOf(reply);
    assert.deepEqual([done.parameter, done.unit, done.original], ["power", "W", 2]);
    for (const point of done.points) assert.ok(Math.abs(rise(point) - point.value / hA) < 0.2 + 0.01 * point.value / hA, `${point.value} W: ${rise(point)} K vs ${point.value / hA} K`);
    console.log(`# operating sweeps: source power 1/3/5 W → rise ${done.points.map(p => rise(p).toFixed(2)).join(", ")} K (P/(hA): ${[1, 3, 5].map(p => (p / hA).toFixed(2)).join(", ")})`);
  } finally { cad.stop(); }
});
