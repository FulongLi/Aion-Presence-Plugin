import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { findNgspice } from "../src/host/circuit/ngspice";
import { CircuitService } from "../src/host/circuit/service";
import { checkSimArguments } from "../src/host/sim/commands";
import { findSimTools } from "../src/host/sim/tools";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.17: a circuit's numbers drive a field study — what a component dissipates becomes a heat source, the RMS of a
 * current the terminal current of a conductor. Against real ngspice (and, for the last test, FreeCAD, Gmsh and Elmer);
 * skipped where they are not installed (not evidence either way).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");
const ngspice = await findNgspice();
const spice = { skip: ngspice ? false : "ngspice is not installed here" };
// 12 V switched at 50 % into 6 Ω: mean power 12 W, RMS current √2 A; at DC: 24 W and 2 A.
const PWM = {
  name: "PWM heater",
  components: [
    { id: "V1", type: "vsource", nodes: ["in", "0"], wave: { kind: "pulse", low: 0, high: 12, period: "1 ms", duty: 0.5, rise: "1 us", fall: "1 us" } },
    { id: "R1", type: "resistor", nodes: ["in", "0"], value: "6" },
  ],
  analysis: { type: "tran", stop: "20 ms", step: "5 us" }, probes: ["p(R1)", "i(R1)", "v(in)"],
};

test("v0.17 arguments: circuit stands in for a source's power, or for the value of a current or heat_flow condition", () => {
  assert.equal(checkSimArguments("set_source", { bodies: "Chip", circuit: "R1" }).ok, true);
  assert.equal(checkSimArguments("set_source", { bodies: "Chip", circuit: "p(R1)", power: "5 W" }).ok, false, "one of power_density, power, circuit");
  assert.equal(checkSimArguments("set_source", { bodies: "Chip" }).ok, false);
  assert.equal(checkSimArguments("set_boundary", { faces: "left", type: "current", circuit: "i(L1)" }).ok, true);
  assert.equal(checkSimArguments("set_boundary", { faces: "top", type: "heat_flow", circuit: "Q1" }).ok, true);
  assert.equal(checkSimArguments("set_boundary", { faces: "left", type: "voltage", circuit: "v(out)" }).ok, false, "only a current or a heat_flow");
  assert.equal(checkSimArguments("set_boundary", { faces: "left", type: "current", current: "2 A", circuit: "i(L1)" }).ok, false);
});

test("v0.17 real ngspice: the mean power and the RMS current of the last run are handed over; anything not measured is refused", spice, async () => {
  const circuits = new CircuitService({ root: tempHome() });
  assert.ok(!circuits.reading("R1", "power").ok, "nothing simulated yet");
  const run = await circuits.handle({ circuit: PWM });
  assert.ok(run.ok, run.message);
  const power = circuits.reading("R1", "power"), current = circuits.reading("i(r1)", "current");
  assert.ok(power.ok && Math.abs(power.value - 12) < 0.05, JSON.stringify(power));
  assert.ok(current.ok && Math.abs(current.value - Math.SQRT2) < 0.005, JSON.stringify(current));
  assert.ok(power.ok && /p\(R1\) of PWM heater, mean over the transient/.test(power.words));
  assert.ok(current.ok && current.unit === "A" && /RMS over the transient/.test(current.words));
  const source = circuits.reading("V1", "power");
  assert.ok(!source.ok && /did not measure p\(V1\)/.test(source.message), "a probe the run did not have is asked for, not estimated");
  const kind = circuits.reading("v(in)", "current");
  assert.ok(!kind.ok && /takes a current/.test(kind.message));
  // The source itself delivers power: not a heat source.
  await circuits.handle({ probes: ["p(V1)", "p(R1)"] });
  const delivers = circuits.reading("V1", "power");
  assert.ok(!delivers.ok && /delivers power/.test(delivers.message), JSON.stringify(delivers));
  // At the operating point of a DC source: 24 W, 2 A.
  await circuits.handle({ circuit: { ...PWM, components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: 12 }, PWM.components[1]], analysis: { type: "op" }, probes: ["p(R1)", "i(R1)"] } });
  const dc = circuits.reading("p(R1)", "power"), amps = circuits.reading("R1", "current");
  assert.ok(dc.ok && Math.abs(dc.value - 24) < 1e-6 && /at the operating point/.test(dc.words));
  assert.ok(amps.ok && Math.abs(amps.value - 2) < 1e-9);
  // A sweep or a frequency response has no single power.
  const ac = await circuits.handle({ set: { "V1.ac": 1 }, analysis: { type: "ac", from: 10, to: "1k", points_per_decade: 5 }, probes: ["v(in)"] });
  assert.ok(ac.ok, ac.message);
  const none = circuits.reading("R1", "power");
  assert.ok(!none.ok && /did not measure|ac analysis/.test(none.message), JSON.stringify(none));
});

const tools = await findSimTools();
const missing = [!ngspice && "ngspice", !findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer"].filter(Boolean);
const all = { skip: missing.length ? `${missing.join(", ")} not installed: the circuit-to-field test is skipped` : false };

test("v0.17 real toolchain: the PWM heater's 12 W heats a plate, and its 1.414 A RMS flows through a busbar", all, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad, circuits: new CircuitService({ root: join(home, "circuit") }) });
  type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { simulation?: Record<string, unknown> } };
  const raw = async (name: string, action: string, args: Record<string, unknown> = {}) => await aion.call(name, { action, args }) as Out;
  const tool = async (name: string, action: string, args: Record<string, unknown> = {}) => { const v = await raw(name, action, args); assert.ok(!v.isError, `${action}: ${v.content[0].text}`); return v; };
  type Summary = { thermal?: { max_K: number; generated: { sources_W: number; inflow_W: number }; balance: { relativeError: number } }; electric?: { current_A: number; joule_W: number; resistance_ohm: number } };
  try {
    await tool("cad_model", "create_document", { name: "Heater plate" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 40, width: 40, height: 4, name: "Plate" });
    await tool("simulate", "create", { analysis: "thermal" });
    await tool("simulate", "set_material", { bodies: "Plate", material: "aluminium" });
    await tool("simulate", "set_boundary", { faces: "bottom", type: "convection", h: "200 W/(m2*K)", ambient: "25 °C" });
    // Before any circuit has run there is nothing to take.
    const early = await raw("simulate", "set_source", { bodies: "Plate", circuit: "R1" });
    assert.ok(early.isError && /no-circuit-result/.test(early.content[0].text) && /Nothing was changed/.test(early.content[0].text), early.content[0].text);
    await tool("simulate", "circuit", { circuit: PWM });
    const set = await tool("simulate", "set_source", { bodies: "Plate", circuit: "R1" });
    assert.match(set.content[0].text, /heat source (11\.9\d*|12(\.0\d*)?) W/, "the edges of the pulse take a little off 12 W");
    assert.match(set.content[0].text, /p\(R1\) of PWM heater, mean over the transient .*a copy of the circuit's number/);
    let s = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation as Summary;
    assert.ok(Math.abs(s.thermal!.generated.sources_W - 12) < 0.05, `12 W generated (${s.thermal!.generated.sources_W})`);
    // All of it leaves through the convecting face: its mean temperature is 25 °C + 12/(200 × 0.0016) = 62.5 °C; the hottest point a little above.
    const face = 298.15 + 12 / (200 * 0.0016);
    assert.ok(s.thermal!.max_K > face && s.thermal!.max_K < face + 0.5, `${s.thermal!.max_K} K vs ${face} K`);
    assert.ok(s.thermal!.balance.relativeError < 1e-3);

    // The same circuit's RMS current through a copper bar: I²R with I = √2 A.
    await tool("cad_model", "create_document", { name: "Lead" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 100, width: 10, height: 5, name: "Bar" });
    await tool("simulate", "create", { analysis: "electric" });
    await tool("simulate", "set_material", { bodies: "Bar", material: "copper" });
    const terminal = await tool("simulate", "set_boundary", { faces: "left", type: "current", circuit: "i(R1)" });
    assert.match(terminal.content[0].text, /From circuit: i\(R1\)/);
    await tool("simulate", "set_boundary", { faces: "right", type: "ground" });
    s = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation as Summary;
    const R = 0.1 / (5.8e7 * 10e-3 * 5e-3);
    assert.ok(Math.abs(Math.abs(s.electric!.current_A) - Math.SQRT2) < 0.005, `current ${s.electric!.current_A} A`);
    assert.ok(Math.abs(s.electric!.joule_W - 2 * R) / (2 * R) < 0.01, `I²R: ${s.electric!.joule_W} W vs ${2 * R} W`);
    console.log(`# circuit → field: plate max ${face.toFixed(2)} K expected; bar loss ${s.electric!.joule_W.toExponential(4)} W (I²R ${(2 * R).toExponential(4)})`);
  } finally { cad.stop(); await aion.close(); }
});
