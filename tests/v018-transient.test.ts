import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkPlot } from "../src/circuit/measure";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { checkSimArguments } from "../src/host/sim/commands";
import { findSimTools } from "../src/host/sim/tools";
import { readScalarRows, readScalars } from "../src/sim/elmer";
import { MATERIAL_LIBRARY } from "../src/sim/materials";
import { toStored } from "../src/sim/units";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.18: transient thermal runs. Units, the library's specific heats and the solver's time series are checked here;
 * the run itself against FreeCAD, Gmsh and Elmer where they are installed (skipped elsewhere — not evidence either way).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");

test("v0.18 units and materials: times and specific heats; every library material can store heat", () => {
  assert.deepEqual([toStored("time", "2 min"), toStored("time", "250 ms"), toStored("time", 30)].map(v => v.ok && v.value), [120, 0.25, 30]);
  assert.equal((toStored("heatCapacity", "0.9 kJ/(kg*K)") as { value: number }).value, 900);
  assert.equal(toStored("time", "3 weeks").ok, false);
  for (const material of MATERIAL_LIBRARY) {
    assert.ok(material.density && material.heatCapacity && material.heatCapacity > 100 && material.heatCapacity < 2000, `${material.id}: ρ ${material.density}, c ${material.heatCapacity}`);
  }
  // Handbook values a reader can check: copper 385, aluminium 6061 896, stainless 304 500 J/(kg·K).
  const c = (id: string) => MATERIAL_LIBRARY.find(m => m.id === id)!.heatCapacity;
  assert.deepEqual([c("copper"), c("aluminium-6061"), c("stainless-304")], [385, 896, 500]);
  assert.equal(checkSimArguments("set_physics", { duration: "120 s", steps: 60, initial_temperature: "25 °C" }).ok, true);
  assert.equal(checkSimArguments("set_physics", { steady: true }).ok, true);
  assert.equal(checkSimArguments("set_physics", { steady: true, duration: "10 s" }).ok, false);
  assert.equal(checkSimArguments("set_physics", { steps: 2 }).ok, false, "at least 5 steps");
  assert.equal(checkSimArguments("set_material", { bodies: "all", thermal_conductivity: 1, density: 1200, heat_capacity: "1.4 kJ/(kg*K)" }).ok, true);
});

test("v0.18 solver output: one row per time step; the last row is the final state", () => {
  const names = "Variables in columns of matrix: \n   1: max: temperature\n   2: min: temperature\n   3: value: time scalar variable\n";
  const values = "   3.0E+002   2.99E+002   1.0E+000\n   3.1E+002   3.0E+002   2.0E+000\n   3.2E+002   3.05E+002   3.0E+000\n";
  const rows = readScalarRows(names, values);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r["value: time scalar variable"]), [1, 2, 3]);
  assert.deepEqual(readScalars(names, values), { "max: temperature": 320, "min: temperature": 305, "value: time scalar variable": 3 });
  assert.deepEqual(readScalars(names, "  1.0  2.0  3.0\n"), { "max: temperature": 1, "min: temperature": 2, "value: time scalar variable": 3 }, "a steady run's single row, as before");
});

test("v0.18 plot card: a plot may say what its detail lines are — plain words only", () => {
  const plot = { title: "Block: temperature over time", x: { label: "Time", unit: "s", log: false }, panels: [{ label: "Temperature", unit: "°C", traces: [{ name: "Hottest point", x: [0, 1, 2], y: [25, 30, 33] }] }], notes: [], rows: [] as [string, string][], circuit: ["60 implicit steps"] };
  assert.ok(checkPlot(plot), "without it: the circuit, as before");
  assert.ok(checkPlot({ ...plot, about: "how it was solved" }));
  assert.equal(checkPlot({ ...plot, about: "<b>markup</b>" }), null);
  assert.equal(checkPlot({ ...plot, about: "x".repeat(31) }), null);
});

const tools = await findSimTools();
const missing = [!findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer"].filter(Boolean);
const real = { skip: missing.length ? `${missing.join(", ")} not installed: the real transient run is skipped` : false };

test("v0.18 real toolchain: a small copper block cooling in air follows the lumped law T∞ + (T0 − T∞)·e^(−t/τ), τ = ρcV/(hA)", real, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad });
  type Thermal = { max_K: number; min_K: number; transient?: { duration_s: number; steps: number; initial_K: number; settled: boolean; storing_W: number; history: { time_s: number[]; max_K: number[]; min_K: number[] } } };
  type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { presentation: { kind: string } | null; simulation?: { thermal?: Thermal; validation?: { ready: boolean; errors: string[] } } } };
  const raw = async (name: string, action: string, args: Record<string, unknown> = {}) => await aion.call(name, { action, args }) as Out;
  const tool = async (name: string, action: string, args: Record<string, unknown> = {}) => { const v = await raw(name, action, args); assert.ok(!v.isError, `${action}: ${v.content[0].text}`); return v; };
  try {
    // 20 mm copper cube, h = 50 W/(m²·K) on every face: Biot number h·(V/A)/k = 4e-4, so it is uniform inside.
    await tool("cad_model", "create_document", { name: "Block" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 20, width: 20, height: 20, name: "Block" });
    await tool("simulate", "create", { analysis: "thermal" });
    await tool("simulate", "set_boundary", { faces: "exterior", type: "convection", h: "50 W/(m2*K)", ambient: "25 °C" });
    // A material without a heat capacity cannot be run in time: said before solving.
    await tool("simulate", "set_material", { bodies: "Block", name: "Mystery metal", thermal_conductivity: 390, conductivity: 5.8e7 });
    const needs = await tool("simulate", "set_physics", { duration: "600 s", steps: 60, initial_temperature: "100 °C" });
    assert.match(needs.content[0].text, /transient: 600 s in 60 steps of 10 s, from 373\.15 K/);
    assert.match(needs.content[0].text, /has no density; a transient run needs both/);
    const refused = await raw("simulate", "run", { wait_s: 5 });
    assert.ok(refused.isError && /not-ready/.test(refused.content[0].text));
    await tool("simulate", "set_material", { bodies: "Block", material: "copper" });

    const run = await tool("simulate", "run", { wait_s: 50 });
    const thermal = run.structuredContent!.simulation!.thermal!;
    const t = thermal.transient!;
    const tau = 8940 * 385 * 8e-6 / (50 * 6 * 4e-4), law = (time: number) => 298.15 + 75 * Math.exp(-time / tau);
    assert.equal(t.history.time_s.length, 61, "the start and every step");
    assert.equal(t.history.time_s[60], 600);
    let worst = 0;
    for (let i = 0; i <= 60; i += 6) {
      const mean = (t.history.max_K[i] + t.history.min_K[i]) / 2;
      worst = Math.max(worst, Math.abs(mean - law(t.history.time_s[i])));
      assert.ok(t.history.max_K[i] - t.history.min_K[i] < 0.2, "uniform inside (small Biot number)");
    }
    assert.ok(worst < 0.3, `worst difference from the lumped law ${worst.toFixed(3)} K of a 75 K start (τ = ${tau.toFixed(1)} s)`);
    assert.equal(t.settled, false);
    assert.ok(t.storing_W < 0, "the block is giving heat up");
    assert.match(run.content[0].text, /Transient: after 600 s the part is still cooling/);
    assert.match(run.content[0].text, /not the steady state/);
    // Shown as its curve.
    const shown = (await aion.link.run(backend => backend.state())).presentation as { kind: string; type?: string; title?: string };
    assert.equal(shown.type, "plot");
    assert.match(shown.title ?? "", /temperature over time/);

    // Long enough, it settles at the air's temperature; steady: true goes back to the steady solve.
    await tool("simulate", "set_physics", { duration: "2 h", steps: 80 });
    const long = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation!.thermal!;
    assert.ok(long.transient!.settled && Math.abs(long.max_K - 298.15) < 0.05, `settled at ${long.max_K} K`);
    const back = await tool("simulate", "set_physics", { steady: true });
    assert.match(back.content[0].text, /steady state/);
    const steady = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation!.thermal!;
    assert.equal(steady.transient, undefined);
    assert.ok(Math.abs(steady.max_K - 298.15) < 1e-3);
    console.log(`# transient: copper block, τ = ${tau.toFixed(1)} s; worst difference from the lumped law ${worst.toFixed(3)} K over 600 s`);
  } finally { cad.stop(); await aion.close(); }
});
