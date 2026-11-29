import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCadArguments, CHANGES_MODEL } from "../src/host/cad/commands";
import { findFreecad, FreecadBackend } from "../src/host/cad/freecad";
import { findSimTools } from "../src/host/sim/tools";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.19: holes on a bolt circle or in a grid, bodies in a row or around an axis, mirror images. Arguments are checked
 * without FreeCAD; the geometry against the FreeCAD installed here (skipped without one — not evidence either way).
 */
const WORKER = join(import.meta.dirname, "..", "plugins", "aion-presence", "cad", "aion_freecad_worker.py");
type Solid = { id: string; label: string; volume_mm3: number; size_mm: number[]; valid: boolean };
type Cad = { revision: number; solids: Solid[]; components?: { id: string; label: string; role: string; parameters: Record<string, unknown> }[]; result: Record<string, unknown> };
type Out = { isError?: boolean; content: { text: string }[]; structuredContent?: { cad?: Cad; simulation?: Record<string, unknown> } };

test("v0.19 arguments: one way to place holes; a pattern is a row or a ring; a mirror names its plane", () => {
  assert.ok(CHANGES_MODEL.has("pattern") && CHANGES_MODEL.has("mirror"));
  const holes = (extra: Record<string, unknown>) => checkCadArguments("add_holes", { target: "Plate", diameter: 5, ...extra }).ok;
  assert.equal(holes({ bolt_circle: { diameter: 40, count: 6 } }), true);
  assert.equal(holes({ bolt_circle: { diameter: 40, count: 6, center: [50, 30], start_angle: 30 } }), true);
  assert.equal(holes({ grid: { rows: 2, columns: 3, spacing: [20, 15] } }), true);
  assert.equal(holes({ grid: { columns: 4, spacing: 10, at: [10, 10] } }), true);
  assert.equal(holes({ grid: { rows: 1, columns: 1, spacing: 10 } }), false, "one hole is not a grid");
  assert.equal(holes({ grid: { rows: 8, columns: 8, spacing: 5 } }), false, "at most 32 holes");
  assert.equal(holes({ bolt_circle: { diameter: 40, count: 1 } }), false);
  assert.equal(holes({ corners: 8, bolt_circle: { diameter: 40, count: 6 } }), false, "one of corners, positions, bolt_circle, grid");
  assert.equal(holes({}), false);
  const pattern = (extra: Record<string, unknown>) => checkCadArguments("pattern", { component: "Fin", count: 5, ...extra }).ok;
  assert.equal(pattern({ step: [6, 0, 0] }), true);
  assert.equal(pattern({ axis: [0, 0, 1], center: [0, 0, 0], angle: 180 }), true);
  assert.equal(pattern({ angle: 360 }), true, "around Z through the origin");
  assert.equal(pattern({}), false);
  assert.equal(pattern({ step: [6, 0, 0], axis: [0, 0, 1] }), false);
  assert.equal(checkCadArguments("pattern", { component: "Fin", count: 1, step: [6, 0, 0] }).ok, false);
  assert.equal(checkCadArguments("mirror", { component: "Half", plane: "YZ" }).ok, true);
  assert.equal(checkCadArguments("mirror", { component: "Half", plane: "YZ", offset: 12, keep: false, name: "Left half" }).ok, true);
  assert.equal(checkCadArguments("mirror", { component: "Half", plane: "diagonal" }).ok, false);
});

const installed = findFreecad();
const real = { skip: installed ? false : "FreeCAD is not installed here: the real pattern tests are skipped (not evidence either way)" };
const near = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} vs ${b}`);

test("v0.19 real FreeCAD: a bolt circle and a grid of holes cut what they should; a hole off the part is refused", real, async () => {
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(mkdtempSync(join(tmpdir(), "aion-pattern-")), "workspace") } });
  const aion = await connectAion({ cad });
  const raw = async (action: string, args: Record<string, unknown> = {}) => await aion.call("cad_model", { action, args }) as Out;
  const call = async (action: string, args: Record<string, unknown> = {}) => { const v = await raw(action, args); if (v.isError) assert.fail(`${action}: ${v.content[0].text}`); return v.structuredContent!.cad!; };
  try {
    await call("create_document", { name: "Flange" });
    let doc = await call("add_primitive", { kind: "box", length: 100, width: 60, height: 5, name: "Flange" });
    const full = 100 * 60 * 5, hole = (d: number) => Math.PI * (d / 2) ** 2 * 5;
    doc = await call("add_holes", { target: "Flange", diameter: 5, bolt_circle: { diameter: 40, count: 6 } });
    near(doc.solids[0].volume_mm3, full - 6 * hole(5), 0.5, "six holes on a 40 mm circle");
    assert.equal((doc.result.created as string[]).length, 6);
    // Centred on the face: the six holes are 20 mm from (50, 30).
    const inspected = await call("inspect");
    const made = inspected.components!.filter(c => c.role === "hole");
    for (const h of made) near(Math.hypot(Number(String(h.parameters["Inset X"]).split(" ")[0]) - 50, Number(String(h.parameters["Inset Y"]).split(" ")[0]) - 30), 20, 1e-3, `${h.label} on the circle`);
    doc = await call("add_holes", { target: "Flange", diameter: 3, grid: { rows: 2, columns: 2, spacing: [80, 44] } });
    near(doc.solids[0].volume_mm3, full - 6 * hole(5) - 4 * hole(3), 0.5, "a 2 × 2 grid, centred: 10 and 8 mm from the edges");
    const before = doc.revision;
    const off = await raw("add_holes", { target: "Flange", diameter: 5, bolt_circle: { diameter: 150, count: 4 } });
    assert.ok(off.isError && /outside|Nothing was changed/.test(off.content[0].text), off.content[0].text);
    assert.equal((await call("inspect")).revision, before);
  } finally { cad.stop(); await aion.close(); }
});

test("v0.19 real FreeCAD: a row and a ring of bodies follow their source; a mirror makes the other half; all of it survives a new FreeCAD", real, async () => {
  const workspace = join(mkdtempSync(join(tmpdir(), "aion-pattern-")), "workspace");
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: workspace } });
  const aion = await connectAion({ cad });
  const raw = async (action: string, args: Record<string, unknown> = {}) => await aion.call("cad_model", { action, args }) as Out;
  const call = async (action: string, args: Record<string, unknown> = {}) => { const v = await raw(action, args); if (v.isError) assert.fail(`${action}: ${v.content[0].text}`); return v.structuredContent!.cad!; };
  const solid = (doc: Cad, label: string) => { const s = doc.solids.find(x => x.label === label); assert.ok(s, `${label} among ${doc.solids.map(x => x.label).join(", ")}`); return s!; };
  try {
    await call("create_document", { name: "Patterns" });
    await call("add_primitive", { kind: "box", length: 2, width: 30, height: 20, name: "Fin" });
    let doc = await call("pattern", { component: "Fin", count: 5, step: [6, 0, 0], name: "Fins" });
    assert.equal(doc.result.solids, 5);
    near(solid(doc, "Fins").volume_mm3, 5 * 2 * 30 * 20, 0.01, "five fins");
    assert.deepEqual(solid(doc, "Fins").size_mm, [26, 30, 20]);
    assert.equal(doc.solids.length, 1, "the source is part of its pattern, not a body beside it");
    // The copies follow the source, and the pattern has its own parameters.
    doc = await call("set_parameter", { component: "Fin", parameter: "Length", value: 3 });
    near(solid(doc, "Fins").volume_mm3, 5 * 3 * 30 * 20, 0.01, "thicker fins, all five");
    doc = await call("set_parameter", { component: "Fins", parameter: "Count", value: 7 });
    near(solid(doc, "Fins").volume_mm3, 7 * 3 * 30 * 20, 0.01, "seven");
    doc = await call("set_parameter", { component: "Fins", parameter: "Spacing", value: 8 });
    assert.deepEqual(solid(doc, "Fins").size_mm, [51, 30, 20]);
    const params = (await call("inspect")).components!.find(c => c.label === "Fins")!;
    assert.equal(params.role, "pattern");
    assert.equal(params.parameters.Count, 7);
    doc = await call("undo");
    assert.deepEqual(solid(doc, "Fins").size_mm, [39, 30, 20], "undo: 6 mm spacing again");

    // Around an axis: six pegs on a 20 mm radius.
    await call("add_primitive", { kind: "cylinder", radius: 2, height: 10, at: [20, 0, 0], name: "Peg" });
    doc = await call("pattern", { component: "Peg", count: 6, axis: [0, 0, 1], name: "Pegs" });
    near(solid(doc, "Pegs").volume_mm3, 6 * Math.PI * 4 * 10, 0.05, "six pegs");
    near(solid(doc, "Pegs").size_mm[0], 44, 0.01, "from −22 to +22 mm");

    // A mirror image joined with its body: one symmetric solid, twice the volume.
    await call("add_primitive", { kind: "box", length: 30, width: 20, height: 5, at: [0, 60, 0], name: "Half" });
    doc = await call("mirror", { component: "Half", plane: "YZ", name: "Bracket" });
    assert.equal(doc.result.solids, 1, "they touch: one solid");
    near(solid(doc, "Bracket").volume_mm3, 2 * 30 * 20 * 5, 0.01, "both halves");
    assert.deepEqual(solid(doc, "Bracket").size_mm, [60, 20, 5]);
    doc = await call("set_parameter", { component: "Half", parameter: "Length", value: 40 });
    assert.deepEqual(solid(doc, "Bracket").size_mm, [80, 20, 5], "the image follows the body");
    // Only the image, in a plane 10 mm out: a separate body from −10 − 2·… (the peg ring stays as it is).
    await call("add_primitive", { kind: "box", length: 10, width: 10, height: 10, at: [100, 0, 0], name: "Block" });
    doc = await call("mirror", { component: "Block", plane: "XY", offset: -5, keep: false, name: "Block below" });
    near(solid(doc, "Block below").volume_mm3, 1000, 0.01, "the image alone");
    assert.ok(!doc.solids.some(s => s.label === "Block"), "the original is replaced by its image");

    const bad = await raw("pattern", { component: "Nothing", count: 3, step: [1, 0, 0] });
    assert.ok(bad.isError);

    // Deleting a pattern or a symmetric body gives the one body back.
    await call("add_primitive", { kind: "box", length: 4, width: 4, height: 4, at: [0, 120, 0], name: "Stud" });
    await call("pattern", { component: "Stud", count: 3, step: [10, 0, 0], name: "Studs" });
    doc = await call("delete", { component: "Studs" });
    near(solid(doc, "Stud").volume_mm3, 64, 0.01, "the stud alone again");
    await call("mirror", { component: "Stud", plane: "YZ", name: "Stud pair" });
    doc = await call("delete", { component: "Stud pair" });
    near(solid(doc, "Stud").volume_mm3, 64, 0.01, "and after its mirror pair is deleted");
    assert.ok(!(await call("inspect")).components!.some(c => c.role === "mirror" && /Stud/.test(c.label)), "its image went with the pair");
    doc = await call("delete", { component: "Stud" });

    // Saved, closed, and opened by a new FreeCAD process: the patterns and the mirror are still what they were.
    const file = join(workspace, "..", "patterns.FCStd");
    await call("save", { path: file });
    const total = doc.solids.reduce((sum, s) => sum + s.volume_mm3, 0);
    cad.stop();
    const later = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(workspace, "..", "other") } });
    const reopened = await later.call("open_document", { path: file });
    try {
      assert.ok(reopened.ok, JSON.stringify(!reopened.ok && reopened.error));
      const solids = reopened.ok ? reopened.document!.solids : [];
      near(solids.reduce((sum, s) => sum + (s.volume_mm3 ?? 0), 0), total, 0.05, "the same model");
      const more = await later.call("set_parameter", { component: "Pegs", parameter: "Count", value: 8 });
      assert.ok(more.ok, JSON.stringify(!more.ok && more.error));
      near(more.ok ? more.document!.solids.find(s => s.label === "Pegs")!.volume_mm3! : 0, 8 * Math.PI * 4 * 10, 0.05, "still a pattern: eight pegs");
    } finally { later.stop(); }
  } finally { cad.stop(); await aion.close(); }
});

const tools = await findSimTools();
const solver = { skip: installed && tools.gmsh && tools.elmerSolver ? false : "FreeCAD, Gmsh or Elmer is not installed here: the heat-sink run is skipped" };

test("v0.19 real toolchain: a heat sink built from a base and a row of fins is solved as one conformal model", solver, async () => {
  const home = tempHome();
  const cad = new FreecadBackend({ script: WORKER, env: { AION_CAD_WORKSPACE: join(home, "cad"), AION_SIM_WORKSPACE: join(home, "sim") } });
  const aion = await connectAion({ home, cad });
  const tool = async (name: string, action: string, args: Record<string, unknown> = {}) => { const v = await aion.call(name, { action, args }) as Out; assert.ok(!v.isError, `${action}: ${v.content[0].text}`); return v; };
  type Thermal = { max_K: number; min_K: number; generated: { inflow_W: number }; balance: { relativeError: number }; boundaries: { type: string; heatOut_W: number }[] };
  try {
    await tool("cad_model", "create_document", { name: "Heat sink" });
    await tool("cad_model", "add_primitive", { kind: "box", length: 40, width: 30, height: 4, name: "Base" });
    await tool("simulate", "create", { analysis: "thermal" });
    await tool("simulate", "set_material", { bodies: "all", material: "aluminium-6063" });
    await tool("simulate", "set_boundary", { faces: "bottom", type: "heat_flow", power: "10 W" });
    await tool("simulate", "set_boundary", { faces: "remaining", type: "convection", h: "25 W/(m2*K)", ambient: "25 °C" });
    await tool("simulate", "set_mesh", { size: "fine" });
    // The bare base first: 10 W through its top and sides only.
    const bare = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation!.thermal as Thermal;
    const bareArea = (40 * 30 + 2 * (40 + 30) * 4) * 1e-6;
    near(bare.max_K, 298.15 + 10 / (25 * bareArea), 1.5, "the bare base, nearly isothermal");
    // Then five fins on it: a row made from one fin.
    await tool("cad_model", "add_primitive", { kind: "box", length: 2, width: 30, height: 16, at: [3, 0, 4], name: "Fin" });
    await tool("cad_model", "pattern", { component: "Fin", count: 5, step: [8, 0, 0], name: "Fins" });
    await tool("simulate", "set_material", { bodies: "all", material: "aluminium-6063" });
    const finned = (await tool("simulate", "run", { wait_s: 50 })).structuredContent!.simulation!.thermal as Thermal;
    near(finned.generated.inflow_W, 10, 1e-6, "10 W in");
    // Thin fins with convection on every face: the balance closes to a fraction of a per cent on a fine mesh.
    assert.ok(finned.balance.relativeError < 1e-2, `all of it leaves by convection (balance ${finned.balance.relativeError})`);
    // Convecting area: the base's top between the fins, its sides, and the fins. An isothermal sink of that area would sit
    // at 25 + 10/(h·A); the real one is a little hotter at the base (fin efficiency below 1) and never cooler.
    const area = (40 * 30 - 5 * 2 * 30 + 2 * (40 + 30) * 4 + 5 * (2 * 16 * 30 + 2 * 16 * 2 + 2 * 30)) * 1e-6;
    const isothermal = 298.15 + 10 / (25 * area);
    assert.ok(finned.max_K > isothermal && finned.max_K < isothermal + 3, `${finned.max_K} K vs an isothermal sink's ${isothermal.toFixed(2)} K`);
    assert.ok(bare.max_K > finned.max_K + 100, `bare base ${bare.max_K} K, finned ${finned.max_K} K`);
    console.log(`# heat sink: finned ${(finned.max_K - 273.15).toFixed(1)} °C (isothermal estimate ${(isothermal - 273.15).toFixed(1)} °C), bare base ${(bare.max_K - 273.15).toFixed(1)} °C`);
  } finally { cad.stop(); await aion.close(); }
});
