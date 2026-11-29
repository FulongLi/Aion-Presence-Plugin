import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectAion, tempHome } from "./helpers";
import { checkCadArguments, CHANGES_MODEL } from "../src/host/cad/commands";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { freecadBridge } from "../src/host/sim/freecadBridge";
import { SimulationService } from "../src/host/sim/service";
import { findSimTools } from "../src/host/sim/tools";
import type { ResultSummary } from "../src/sim/results";

/**
 * v0.15: existing parts (STEP, IGES, BREP) join the CAD document. The arguments are checked without FreeCAD; the rest
 * runs against the FreeCAD installed on this machine (skipped without one — not evidence either way).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");
type Solid = { id: string; label: string; volume_mm3: number; size_mm: number[]; valid: boolean };
type Cad = { revision: number; name?: string; solids: Solid[]; components?: { id: string; label: string; role: string; parameters: Record<string, unknown> }[]; result: Record<string, unknown> };
type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { cad?: Cad } };

test("v0.15 import_part: the path is an absolute STEP, IGES or BREP file; placement and colour as for a primitive", () => {
  assert.ok(CHANGES_MODEL.has("import_part"));
  assert.equal(checkCadArguments("import_part", { path: "/parts/bracket.STEP" }).ok, true);
  assert.equal(checkCadArguments("import_part", { path: "/parts/plate.igs", name: "Plate", at: [0, 0, 10], color: "#aabbcc" }).ok, true);
  assert.equal(checkCadArguments("import_part", { path: "/parts/model.stl" }).ok, false, "a mesh is not a solid model");
  assert.equal(checkCadArguments("import_part", { path: "/parts/model.FCStd" }).ok, false, "open_document reads FreeCAD's own files");
  assert.equal(checkCadArguments("import_part", {}).ok, false);
  assert.equal(checkCadArguments("import_part", { path: "/parts/a.step", scale: 2 }).ok, false, "unknown arguments are refused");
});

const installed = findFreecad();
const real = { skip: installed ? false : "FreeCAD is not installed here: the real import test is skipped (it is not evidence either way)" };

test("v0.15 real FreeCAD: a STEP assembly keeps its bodies and names; imported bodies are drilled, combined, moved and exported again", real, async () => {
  const folder = mkdtempSync(join(tmpdir(), "aion-import-"));
  // A STEP file written by another FreeCAD process (standing in for the CAD system the part comes from): two named bodies.
  const step = join(folder, "module.step");
  const script = join(folder, "make.py");
  writeFileSync(script, [
    "import FreeCAD as App, Part, Import",
    "doc = App.newDocument('Source')",
    "sink = doc.addObject('Part::Box', 'Heatsink'); sink.Length, sink.Width, sink.Height = 60, 40, 8",
    "chip = doc.addObject('Part::Box', 'Chip'); chip.Length, chip.Width, chip.Height = 20, 20, 3",
    "chip.Placement = App.Placement(App.Vector(20, 10, 8), App.Rotation())",
    "doc.recompute()",
    `Import.export([sink, chip], ${JSON.stringify(step)})`,
    `Part.makeCylinder(5, 30).exportBrep(${JSON.stringify(join(folder, "pin.brep"))})`,
    `Part.makeSphere(4).Faces[0].exportBrep(${JSON.stringify(join(folder, "surface.brep"))})`,
  ].join("\n"));
  const made = spawnSync(installed!.command, [script], { encoding: "utf8", timeout: 120_000 });
  assert.equal(made.status, 0, made.stderr);
  writeFileSync(join(folder, "broken.step"), "ISO-10303-21; this is not a model");

  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(folder, "workspace") } });
  const aion = await connectAion({ cad });
  const raw = async (action: string, args: Record<string, unknown> = {}) => await aion.call("cad_model", { action, args }) as Out;
  const call = async (action: string, args: Record<string, unknown> = {}) => {
    const value = await raw(action, args);
    if (value.isError) assert.fail(`${action}: ${value.content[0].text}`);
    return value.structuredContent!.cad!;
  };
  try {
    // With no document open, the import makes one, named after the file.
    let doc = await call("import_part", { path: step });
    assert.equal(doc.result.format, "STEP");
    assert.equal(doc.result.solids, 2);
    assert.deepEqual(doc.result.size_mm, [60, 40, 11]);
    assert.deepEqual(doc.solids.map(s => s.label).sort(), ["Chip", "Heatsink"], "the file's own names");
    const sink = doc.solids.find(s => s.label === "Heatsink")!, chip = doc.solids.find(s => s.label === "Chip")!;
    assert.ok(Math.abs(sink.volume_mm3 - 60 * 40 * 8) < 0.01 && Math.abs(chip.volume_mm3 - 20 * 20 * 3) < 0.01);
    assert.ok(doc.solids.every(s => s.valid));
    const inspected = await call("inspect");
    assert.ok(inspected.components!.filter(c => c.role === "imported").length === 2);

    // An imported body is real geometry: four holes are cut from it (volume drops by 4 × π·1.5²·8).
    doc = await call("add_holes", { target: "Heatsink", diameter: 3, corners: 5 });
    const drilled = doc.solids.find(s => s.label === "Heatsink")!;
    assert.ok(Math.abs(drilled.volume_mm3 - (60 * 40 * 8 - 4 * Math.PI * 1.5 ** 2 * 8)) < 0.5, String(drilled.volume_mm3));

    // A second file joins the same document, placed; then it is united with the chip.
    doc = await call("import_part", { path: join(folder, "pin.brep"), name: "Pin", at: [30, 20, 11] });
    assert.equal(doc.result.format, "BREP");
    assert.ok(doc.solids.some(s => s.label === "Pin"));
    doc = await call("boolean", { operation: "union", base: "Chip", tool: "Pin", name: "Chip with pin" });
    const united = doc.solids.find(s => s.label === "Chip with pin")!;
    assert.ok(Math.abs(united.volume_mm3 - (20 * 20 * 3 + Math.PI * 25 * 30)) < 1, String(united.volume_mm3));
    doc = await call("transform", { component: "Heatsink", move: [0, 0, -2] });
    doc = await call("undo");
    doc = await call("undo");
    assert.ok(doc.solids.some(s => s.label === "Pin"), "undo steps back through changes to imported bodies");

    // Out again as STEP, and back: the round trip keeps the volume.
    const again = join(folder, "out.step");
    await call("export", { format: "step", path: again });
    const total = doc.solids.reduce((sum, s) => sum + s.volume_mm3, 0);
    await call("close", { discard: true });
    // The viewer may still name the document that was just closed: the import starts a new one all the same.
    const stale = await aion.call("cad_model", { action: "import_part", args: { path: again, name: "Round trip" }, document: "cad-000000" }) as Out;
    assert.ok(!stale.isError, stale.content[0].text);
    const back = stale.structuredContent!.cad!;
    assert.ok(Math.abs(back.solids.reduce((sum, s) => sum + s.volume_mm3, 0) - total) < 1);

    // Refusals say why, and change nothing.
    const before = back.revision;
    const surface = await raw("import_part", { path: join(folder, "surface.brep") });
    assert.ok(surface.isError && /no solid bodies/.test(surface.content[0].text), surface.content[0].text);
    const broken = await raw("import_part", { path: join(folder, "broken.step") });
    assert.ok(broken.isError && /import-failed/.test(broken.content[0].text), broken.content[0].text);
    const missing = await raw("import_part", { path: join(folder, "nothing.step") });
    assert.ok(missing.isError && /No file/.test(missing.content[0].text));
    assert.equal((await call("inspect")).revision, before);
  } finally { cad.stop(); await aion.close(); }
});

const tools = await findSimTools();
const solver = { skip: installed && tools.gmsh && tools.elmerSolver ? false : "FreeCAD, Gmsh or Elmer is not installed here: the real simulation of an imported part is skipped" };

test("v0.15 real toolchain: an imported two-body STEP is simulated — the chip's 5 W leaves through the heatsink's base", solver, async () => {
  const home = tempHome();
  const step = join(home, "module.step"), script = join(home, "make.py");
  writeFileSync(script, [
    "import FreeCAD as App, Import",
    "doc = App.newDocument('Source')",
    "sink = doc.addObject('Part::Box', 'Heatsink'); sink.Length, sink.Width, sink.Height = 60, 40, 8",
    "chip = doc.addObject('Part::Box', 'Chip'); chip.Length, chip.Width, chip.Height = 20, 20, 3",
    "chip.Placement = App.Placement(App.Vector(20, 10, 8), App.Rotation())",
    "doc.recompute()",
    `Import.export([sink, chip], ${JSON.stringify(step)})`,
  ].join("\n"));
  assert.equal(spawnSync(installed!.command, [script], { encoding: "utf8", timeout: 120_000 }).status, 0);
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const sim = new SimulationService({ root: join(home, "sim"), cad: freecadBridge(cad) });
  let study: string | undefined;
  const must = async (action: Parameters<SimulationService["handle"]>[0], args: Record<string, unknown> = {}) => {
    const reply = await sim.handle(action, args, { study });
    if (reply.study) study = reply.study.id;
    assert.ok(reply.ok, `${action}: ${reply.message}`);
    return reply;
  };
  try {
    const imported = await cad.call("import_part", { path: step });
    assert.ok(imported.ok, JSON.stringify(!imported.ok && imported.error));
    await must("create", { analysis: "thermal" });
    await must("set_material", { bodies: "Heatsink", material: "aluminium" });
    await must("set_material", { bodies: "Chip", material: "copper" });
    await must("set_source", { bodies: "Chip", power_density: `${5 / (0.02 * 0.02 * 0.003)} W/m3` });
    await must("set_boundary", { faces: "bottom", type: "temperature", temperature: "300 K" });
    const s = (await must("run", { wait_s: 80 })).data as unknown as ResultSummary;
    assert.ok(Math.abs(s.thermal!.generated.sources_W - 5) < 0.01, `5 W generated (${s.thermal!.generated.sources_W})`);
    assert.ok(s.thermal!.balance.relativeError < 1e-2, `all of it leaves through the base (balance ${s.thermal!.balance.relativeError})`);
    // Hotter than the base, and by a sensible amount (aluminium 6061-T6, k = 167 W/(m·K)): more than the 1-D rise through
    // the plate if the heat spread over the whole base (0.10 K), less than with no spreading at all (0.60 K) plus the
    // chip's own few hundredths.
    const rise = s.thermal!.max_K - 300;
    assert.ok(rise > 0.1 && rise < 0.65, `rise ${rise} K`);
    assert.ok(s.thermal!.maxAt[2] > 8, "the hottest point is in the chip");
    console.log(`# imported STEP, thermal: rise ${rise.toFixed(4)} K, balance ${s.thermal!.balance.relativeError.toExponential(1)}`);
  } finally { cad.stop(); }
});
