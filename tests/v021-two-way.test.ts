import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { checkSimArguments } from "../src/host/sim/commands";
import { findSimTools } from "../src/host/sim/tools";
import { conductivityTable } from "../src/sim/elmer";
import { conductivityAt, MATERIAL_LIBRARY, MATERIAL_REFERENCE_K } from "../src/sim/materials";
import { toStored } from "../src/sim/units";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.21: two-way electro-thermal coupling — resistivity follows temperature. The material data and the solver's table
 * are checked here; the coupled solve against FreeCAD, Gmsh and Elmer where they are installed (skipped elsewhere).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");
const ALPHA_CU = 0.00393, SIGMA_CU = 5.8e7;

test("v0.21 materials: temperature coefficients only where a standard fixes them; σ(T) and its table agree", () => {
  const alpha = (id: string) => MATERIAL_LIBRARY.find(m => m.id === id)!.temperatureCoefficient;
  assert.equal(alpha("copper"), 0.00393, "the IACS definition");
  assert.equal(alpha("aluminium-1350"), 0.00403, "61 % IACS");
  // The Aluminum Association relation: 0.0000660 per % IACS.
  assert.ok(Math.abs(alpha("aluminium-6061")! - 0.0000660 * 43) < 5e-6 && Math.abs(alpha("aluminium-6063")! - 0.0000660 * 55) < 5e-6);
  for (const id of ["brass", "nickel", "tin", "steel-1010", "stainless-304", "sac305"]) assert.equal(alpha(id), undefined, `${id}: not nominal — the user gives it`);
  for (const id of ["fr4", "alumina", "thermal-pad"]) assert.equal(alpha(id), undefined);
  assert.equal(conductivityAt(SIGMA_CU, ALPHA_CU, MATERIAL_REFERENCE_K), SIGMA_CU);
  assert.ok(Math.abs(conductivityAt(SIGMA_CU, ALPHA_CU, 373.15) - SIGMA_CU / 1.3144) / SIGMA_CU < 1e-9, "copper at 100 °C: ρ × 1.3144");
  // Elmer interpolates the table linearly: between two rows it is within 0.04 % of the formula (0.01 % above 20 °C).
  const table = conductivityTable(SIGMA_CU, ALPHA_CU);
  assert.ok(table.length > 200 && table[0][0] < 180 && table.at(-1)![0] > 1270, "−100 °C to 1000 °C");
  let worst = 0, warm = 0;
  for (let i = 0; i + 1 < table.length; i++) {
    const [t0, s0] = table[i], [t1, s1] = table[i + 1], mid = (t0 + t1) / 2;
    const error = Math.abs((s0 + s1) / 2 - conductivityAt(SIGMA_CU, ALPHA_CU, mid)) / conductivityAt(SIGMA_CU, ALPHA_CU, mid);
    worst = Math.max(worst, error);
    if (t0 >= MATERIAL_REFERENCE_K) warm = Math.max(warm, error);
  }
  assert.ok(worst < 4e-4 && warm < 1e-4, `table against formula: ${worst} (above 20 °C: ${warm})`);
  assert.deepEqual([toStored("temperatureCoefficient", "0.39 %/K"), toStored("temperatureCoefficient", "3930 ppm/K"), toStored("temperatureCoefficient", 0.00393)].map(v => v.ok && Number(v.value.toPrecision(6))), [0.0039, 0.00393, 0.00393]);
  assert.equal(checkSimArguments("set_physics", { coupling: "two-way" }).ok, true);
  assert.equal(checkSimArguments("set_physics", { coupling: "both" }).ok, false);
  assert.equal(checkSimArguments("set_material", { bodies: "all", material: "brass", temperature_coefficient: "0.15 %/K" }).ok, true);
});

const tools = await findSimTools();
const missing = [!findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer"].filter(Boolean);
const real = { skip: missing.length ? `${missing.join(", ")} not installed: the real two-way runs are skipped` : false };

test("v0.21 real toolchain: resistance at temperature, the self-heating balance and its rise over time match the closed forms", real, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad });
  type Sim = { electric?: { resistance_ohm: number; joule_W: number; jouleCheck_W: number; current_A: number }; thermal?: { max_K: number; min_K: number; balance: { relativeError: number }; transient?: { settled: boolean } }; notes?: string[] };
  type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { simulation?: Sim } };
  const raw = async (name: string, action: string, args: Record<string, unknown> = {}) => await aion.call(name, { action, args }) as Out;
  const tool = async (name: string, action: string, args: Record<string, unknown> = {}) => { const v = await raw(name, action, args); assert.ok(!v.isError, `${action}: ${v.content[0].text}`); return v; };
  const run = async () => (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation!;
  const R0 = 0.1 / (SIGMA_CU * 10e-3 * 5e-3);
  try {
    await tool("cad_model", "create_document", { name: "Bar" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 100, width: 10, height: 5, name: "Bar" });

    // A — a bar held at 100 °C carrying almost nothing: R = R₂₀·(1 + α·80).
    await tool("simulate", "create", { analysis: "electrothermal", name: "Hot bar" });
    await tool("simulate", "set_material", { bodies: "Bar", material: "copper" });
    await tool("simulate", "set_boundary", { faces: "left", type: "voltage", voltage: "1 mV" });
    await tool("simulate", "set_boundary", { faces: "right", type: "ground" });
    await tool("simulate", "set_boundary", { faces: "left", type: "temperature", temperature: "100 °C" });
    await tool("simulate", "set_boundary", { faces: "right", type: "temperature", temperature: "100 °C" });
    const cold = await run();
    assert.ok(Math.abs(cold.electric!.resistance_ohm - R0) / R0 < 1e-4, "one-way: the 20 °C resistance, whatever the temperature");
    const set = await tool("simulate", "set_physics", { coupling: "two-way" });
    assert.match(set.content[0].text, /two-way coupling/);
    const hot = await run();
    const expected = R0 * (1 + ALPHA_CU * 80);
    assert.ok(Math.abs(hot.electric!.resistance_ohm - expected) / expected < 3e-4, `R at 100 °C: ${hot.electric!.resistance_ohm} vs ${expected}`);
    assert.ok(Math.abs(hot.electric!.jouleCheck_W - hot.electric!.joule_W) / hot.electric!.joule_W < 0.01, "Aion's Joule integral uses the same σ(T) as Elmer's");
    assert.ok(hot.notes!.some(note => /Two-way coupling/.test(note)));

    // A material the library gives no coefficient for is asked for, not assumed.
    await tool("simulate", "set_material", { bodies: "Bar", material: "brass" });
    const refused = await raw("simulate", "run", { wait_s: 5 });
    assert.ok(refused.isError && /no temperature coefficient of resistance/.test(refused.content[0].text), refused.content[0].text);
    await tool("simulate", "set_material", { bodies: "Bar", material: "copper" });

    // B — 300 A through the same bar, cooled by air on every face: the loss heats it, the heat raises the loss.
    // Lumped (the bar is nearly isothermal): θ = P₂₀ / (hA − P₂₀·α), against P₂₀ / (hA) with constant resistance.
    await tool("simulate", "create", { analysis: "electrothermal", name: "Self-heating" });
    await tool("simulate", "set_material", { bodies: "Bar", material: "copper" });
    await tool("simulate", "set_boundary", { faces: "left", type: "current", current: "300 A" });
    await tool("simulate", "set_boundary", { faces: "right", type: "ground" });
    await tool("simulate", "set_boundary", { faces: "remaining", type: "convection", h: "20 W/(m2*K)", ambient: "20 °C" });
    const P20 = 300 ** 2 * R0, hA = 20 * (2 * (10 + 5) * 100 + 2 * 10 * 5) * 1e-6; // the four sides and the two ends
    const oneWay = await run();
    const mean = (s: Sim) => (s.thermal!.max_K + s.thermal!.min_K) / 2 - 293.15;
    assert.ok(Math.abs(mean(oneWay) - P20 / hA) < 0.4, `one-way rise ${mean(oneWay)} K vs ${P20 / hA} K`);
    await tool("simulate", "set_physics", { coupling: "two-way" });
    const twoWay = await run();
    const theta = P20 / (hA - P20 * ALPHA_CU);
    assert.ok(Math.abs(mean(twoWay) - theta) < 0.5, `two-way rise ${mean(twoWay)} K vs ${theta} K`);
    assert.ok(mean(twoWay) > mean(oneWay) + 10, "the feedback is not small: about a quarter more");
    const rHot = R0 * (1 + ALPHA_CU * theta);
    assert.ok(Math.abs(twoWay.electric!.resistance_ohm - rHot) / rHot < 3e-3, `R ${twoWay.electric!.resistance_ohm} vs ${rHot}`);
    assert.ok(Math.abs(twoWay.electric!.joule_W - 300 ** 2 * rHot) / (300 ** 2 * rHot) < 3e-3, "I²R at the temperature found");
    assert.ok(twoWay.thermal!.balance.relativeError < 5e-3, `balance ${twoWay.thermal!.balance.relativeError}`);

    // C — the same from cold, over one time constant τ = ρcV / (hA − P₂₀·α): the rise is θ·(1 − 1/e).
    const tau = 8940 * 385 * 5e-6 / (hA - P20 * ALPHA_CU);
    await tool("simulate", "set_physics", { duration: `${tau.toFixed(1)} s`, steps: 60, initial_temperature: "20 °C" });
    const rising = await run();
    assert.equal(rising.thermal!.transient!.settled, false);
    assert.ok(Math.abs(mean(rising) - theta * (1 - Math.exp(-1))) < 0.6, `after τ = ${tau.toFixed(0)} s: ${mean(rising)} K vs ${theta * (1 - Math.exp(-1))} K`);
    console.log(`# two-way: R(100 °C)/R₂₀ = ${(hot.electric!.resistance_ohm / R0).toFixed(4)} (1.3144); self-heating ${mean(oneWay).toFixed(2)} K one-way, ${mean(twoWay).toFixed(2)} K two-way (${theta.toFixed(2)}); after τ ${mean(rising).toFixed(2)} K (${(theta * (1 - Math.exp(-1))).toFixed(2)})`);
  } finally { cad.stop(); await aion.close(); }
});
