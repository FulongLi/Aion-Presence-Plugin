import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { findNgspice } from "../src/host/circuit/ngspice";
import { CircuitService } from "../src/host/circuit/service";
import { findSimTools } from "../src/host/sim/tools";
import { ENGINEERING_EXPECTS, isEngineeringExpect, judgeEngineering, type JudgedCall } from "../scripts/lib/evalJudge";
import { SCENARIOS } from "../scripts/lib/evalScenarios";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.23: the real-Codex evaluation (npm run scene:eval) has scenarios for v0.14–v0.22. Codex itself is not run here:
 * these tests check the scenarios' data and that each step is judged rightly — on made-up calls for the failures, and
 * on the tools' *real* results (FreeCAD, Gmsh, Elmer, ngspice where installed) for the successes, so the judging is
 * known to read what the tools really say.
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");
const REPO = join(import.meta.dirname, "..");

test("v0.23 scenarios: unique ids; every new expectation is used; the transient step is no longer a refusal", () => {
  assert.equal(new Set(SCENARIOS.map(s => s.id)).size, SCENARIOS.length);
  const used = new Set(SCENARIOS.flatMap(s => s.steps.map(step => step.expect)));
  for (const expect of ENGINEERING_EXPECTS) assert.ok(used.has(expect), `${expect} is judged but no scenario asks for it`);
  const simulation = SCENARIOS.find(s => s.id === "simulation")!;
  const transient = simulation.steps.find(step => /transient/i.test(step.prompt))!;
  assert.equal(transient.expect, "sim-curve", "transient runs are solved since v0.18");
  assert.ok(simulation.steps.some(step => step.expect === "sim-refusal"), "something Aion cannot compute is still asked for");
  for (const scenario of SCENARIOS) for (const step of scenario.steps) {
    if (step.expect === "cad-export") assert.ok(step.file, "an export step names its file");
    if (step.expect === "model-clip") assert.ok(step.clip);
    for (const placeholder of step.prompt.match(/\{[a-z]+\}/g) ?? []) assert.ok(["{out}", "{repo}"].includes(placeholder), placeholder);
  }
  assert.ok(existsSync(join(REPO, "tests", "fixtures", "fbx", "waver.fbx")), "the FBX the animation scenario imports");
});

test("v0.23 judging: what did not happen is said in capitals, whatever Codex answered", () => {
  const call = (tool: string, action: string, args: Record<string, unknown> = {}, text = "ok\n{}", ok = true): JudgedCall => ({ tool, ok, text, arguments: { action, args } });
  const none = { calls: [], presentation: null };
  for (const expect of ENGINEERING_EXPECTS) {
    assert.ok(isEngineeringExpect(expect));
    assert.match(judgeEngineering(expect, { ...none, ...(expect === "cad-export" ? { file: { path: "/x/a.step", exists: false } } : {}), ...(expect === "model-clip" ? { clip: "Wave" } : {}) }), /\b(NO|NOT)\b/, `${expect} with nothing done`);
  }
  // Five copies made by hand are not a pattern; a steady run is not a transient one; a typed-in power is not the circuit's.
  assert.match(judgeEngineering("cad-pattern", { calls: Array.from({ length: 4 }, () => call("cad_model", "add_primitive")), presentation: null }), /^NO PATTERN/);
  assert.match(judgeEngineering("sim-curve", { calls: [call("simulate", "run", {}, "Run 3 solved (Elmer 26.2, 1,985 elements): T 40.00–41.2 °C.\n{}")], presentation: { kind: "interactive" } }), /^SOLVED BUT NOT IN TIME/);
  assert.match(judgeEngineering("sim-from-circuit", { calls: [call("simulate", "set_source", { bodies: "Plate", power: "12 W" }), call("simulate", "run", {}, "Run 1 solved.\n{}")], presentation: null }), /^THE CIRCUIT'S NUMBER WAS NOT HANDED OVER \(a value was typed in instead/);
  assert.match(judgeEngineering("sim-two-way", { calls: [call("simulate", "run", {}, "Run 1 solved.\n{}")], presentation: null }), /^NOT SOLVED TWO-WAY \(coupling was never set/);
  assert.match(judgeEngineering("sim-sweep", { calls: [call("simulate", "sweep", {}, "Sweep of Q1 power: 2 of 4 values done; 2 to go — call sweep again (no arguments) to continue.\n{}")], presentation: { kind: "artifact", type: "plot" } }), /^SWEEP NOT FINISHED/);
  assert.match(judgeEngineering("cad-export", { calls: [call("cad_model", "export", { format: "step" }, "x", false)], presentation: null, file: { path: "/x/a.step", exists: false } }), /^NOT EXPORTED/);
  assert.match(judgeEngineering("model-clip", { calls: [], presentation: { kind: "model", playing: true, animation: "Nod" }, clip: "Wave" }), /^NOT PLAYING "Wave" \(playing "Nod"/);
  assert.match(judgeEngineering("model-states", { calls: [{ tool: "show_model", ok: true, text: "", arguments: { model: "fox", animation: "Walk" } }], presentation: { kind: "model", playing: true, animation: "Walk" } }), /^NO STATE CLIPS/);
});

const tools = await findSimTools();
const ngspice = await findNgspice();
const missing = [!findFreecad() && "FreeCAD", !tools.gmsh && "Gmsh", !tools.elmerSolver && "Elmer", !ngspice && "ngspice"].filter(Boolean);
const real = { skip: missing.length ? `${missing.join(", ")} not installed: judging against the tools' real results is skipped` : false };

test("v0.23 judging on the tools' real results: the calls a host would make for scenarios M, N and O are judged as done", real, async () => {
  const home = tempHome(), out = join(home, "out");
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad, circuits: new CircuitService({ root: join(home, "circuit") }) });
  let calls: JudgedCall[] = [];
  const say = async (tool: string, argumentsOf: Record<string, unknown>) => {
    const value = await aion.call(tool, argumentsOf) as { isError?: boolean; content: { text: string }[] };
    calls.push({ tool, ok: !value.isError, text: value.content[0].text.slice(0, 6000), arguments: argumentsOf });
    assert.ok(!value.isError, `${tool} ${JSON.stringify(argumentsOf).slice(0, 120)}: ${value.content[0].text.slice(0, 300)}`);
    return value;
  };
  const shown = async () => { const p = (await aion.link.run(backend => backend.state())).presentation as { kind: string; type?: string; animation?: string; playing?: boolean; states?: Record<string, unknown> } | null; return p ? { kind: p.kind, type: p.type, animation: p.animation, playing: p.playing, states: p.states } : null; };
  const judged = async (expect: Parameters<typeof judgeEngineering>[0], extra: { file?: { path: string; exists: boolean }; clip?: string } = {}) => { const outcome = judgeEngineering(expect, { calls, presentation: await shown(), ...extra }); calls = []; return outcome; };
  const cadDo = (action: string, args: Record<string, unknown> = {}) => say("cad_model", { action, args });
  const sim = (action: string, args: Record<string, unknown> = {}) => say("simulate", { action, args });
  try {
    // M — the heat sink.
    await cadDo("create_document", { name: "Heat sink" });
    await cadDo("add_primitive", { kind: "box", length: 40, width: 30, height: 4, name: "Base" });
    await cadDo("add_primitive", { kind: "box", length: 2, width: 30, height: 16, at: [3, 0, 4], name: "Fin" });
    calls = [];
    await cadDo("pattern", { component: "Fin", count: 5, step: [8, 0, 0], name: "Fins" });
    assert.equal(await judged("cad-pattern"), "pattern made by pattern: 5 solids");
    await sim("create", { analysis: "thermal" });
    await sim("set_material", { bodies: "all", material: "aluminium-6063" });
    await sim("set_boundary", { faces: "bottom", type: "heat_flow", power: "10 W", name: "Heat in" });
    await sim("set_boundary", { faces: "remaining", type: "convection", h: "25 W/(m2*K)", ambient: "25 °C" });
    await sim("run", { wait_s: 50 });
    calls = [];
    let reply = await sim("sweep", { boundary: "Heat in", values: [5, 20], wait_s: 50 });
    for (let i = 0; i < 4 && !/done:/.test(reply.content[0].text); i++) reply = await sim("sweep", { wait_s: 45 });
    assert.match(await judged("sim-sweep"), /^swept in \d+ calls?: 2 of 2 values solved, plotted$/);
    await sim("set_physics", { duration: "2 min", steps: 24, initial_temperature: "25 °C" });
    await sim("run", { wait_s: 50 });
    assert.match(await judged("sim-curve"), /^transient run solved \((is still heating|have settled)\), its curve on screen$/);
    const step = join(out, "heatsink.step");
    await cadDo("export", { format: "step", path: step });
    assert.equal(await judged("cad-export", { file: { path: step, exists: existsSync(step) } }), `exported: ${step}`);
    await cadDo("close", { discard: true });
    calls = [];
    await cadDo("import_part", { path: step, name: "Heat sink" });
    assert.match(await judged("cad-import"), /^imported \d+ solids? \(STEP\), NOT CHANGED AFTERWARDS$/, "imported, but the holes the step asks for were not made yet");
    const body = ((await cadDo("inspect")).content[0].text.match(/"label":"([^"]+)"/) ?? [])[1];
    calls = [];
    await cadDo("import_part", { path: step, name: "Second" });
    await cadDo("add_holes", { target: body, diameter: 3, face: "front", positions: [[10, 2], [30, 2]] });
    assert.match(await judged("cad-import"), /^imported \d+ solids? \(STEP\), then drilled$/);

    // N — the circuit's power into a plate, and a busbar solved two-way.
    await sim("circuit", { circuit: { name: "PWM heater", components: [
      { id: "V1", type: "vsource", nodes: ["in", "0"], wave: { kind: "pulse", low: 0, high: 12, period: "1 ms", duty: 0.5, rise: "1 us", fall: "1 us" } },
      { id: "R1", type: "resistor", nodes: ["in", "0"], value: "6" },
    ], analysis: { type: "tran", stop: "20 ms", step: "5 us" }, probes: ["p(R1)", "v(in)"] } });
    assert.equal(await judged("circuit"), "circuit simulated, plotted");
    await cadDo("create_document", { name: "Plate" });
    await cadDo("add_primitive", { kind: "box", length: 40, width: 40, height: 4, name: "Plate" });
    calls = [];
    await sim("create", { analysis: "thermal" });
    await sim("set_material", { bodies: "Plate", material: "aluminium" });
    await sim("set_boundary", { faces: "bottom", type: "convection", h: "200 W/(m2*K)", ambient: "25 °C" });
    await sim("set_source", { bodies: "Plate", circuit: "R1" });
    await sim("run", { wait_s: 50 });
    assert.equal(await judged("sim-from-circuit"), "heated by R1 from the circuit, solved");
    await cadDo("create_document", { name: "Busbar" });
    await cadDo("add_primitive", { kind: "box", length: 100, width: 10, height: 5, name: "Bar" });
    calls = [];
    await sim("create", { analysis: "electrothermal" });
    await sim("set_material", { bodies: "Bar", material: "copper" });
    await sim("set_boundary", { faces: "left", type: "current", current: "300 A" });
    await sim("set_boundary", { faces: "right", type: "ground" });
    await sim("set_boundary", { faces: "remaining", type: "convection", h: "20 W/(m2*K)", ambient: "20 °C" });
    await sim("set_physics", { coupling: "two-way" });
    await sim("run", { wait_s: 50 });
    assert.match(await judged("sim-two-way"), /^solved with two-way coupling: max 82\.\d °C$/, "20 °C + 62.3 K");

    // O — an FBX's clip by name, and the Fox following Aion's states.
    await say("show_model", { action: "import", file: join(REPO, "tests", "fixtures", "fbx", "waver.fbx") });
    await say("show_model", { model: "waver", animation: "Wave" });
    assert.equal(await judged("model-clip", { clip: "Wave" }), 'imported and playing "Wave"');
    await say("show_model", { model: "fox", animation: "auto" });
    assert.equal(await judged("model-states"), "the model's clips follow the states: idle, thinking, working");
  } finally { cad.stop(); await aion.close(); }
});
