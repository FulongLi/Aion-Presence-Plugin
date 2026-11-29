import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASSETS_DIR, tempHome } from "./helpers";
import { validateGlb } from "../src/cards/assets/gltf";
import { clipNames, fbxToGlb } from "../src/host/models/fbx";
import { IMPORT_TYPES, ModelLibrary } from "../src/host/models/library";
import { GltfModel } from "../src/visual/models/gltf";

/**
 * v0.14: FBX models. The fixtures were written by a real exporter (Blender 4.0.2, scripts/models/fbx-fixture.py); the
 * truth they are compared with is where Blender itself puts every vertex at chosen frames (waver.reference.json),
 * independent of any exporter or reader. The column is 2 m tall; the exporter writes centimetres.
 */
const FIXTURES = join(import.meta.dirname, "fixtures", "fbx");
const read = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)));
const reference = JSON.parse(readFileSync(join(FIXTURES, "waver.reference.json"), "utf8")) as { fps: number; rest: number[][]; clips: Record<string, Record<string, number[][]>> };
const HEIGHT = 2, CENTIMETRES = 0.01;
type Point = number[];
const points = (model: GltfModel, pose?: { animation: number; time: number }): Point[] => model.geometry(pose).primitives.flatMap(p =>
  Array.from({ length: p.positions.length / 3 }, (_, i) => [p.positions[i * 3] * CENTIMETRES, p.positions[i * 3 + 1] * CENTIMETRES, p.positions[i * 3 + 2] * CENTIMETRES]));
/** The farthest any point of `from` is from its nearest point of `to`, as a fraction of the column's height. */
const apart = (from: Point[], to: Point[]) => Math.max(...from.map(q => Math.sqrt(Math.min(...to.map(r => (q[0] - r[0]) ** 2 + (q[1] - r[1]) ** 2 + (q[2] - r[2]) ** 2))))) / HEIGHT;
const both = (a: Point[], b: Point[]) => Math.max(apart(a, b), apart(b, a));
const beside = async (relative: string) => new Uint8Array(readFileSync(join(FIXTURES, relative)));

test("v0.14 FBX: a rigged, textured character becomes a valid GLB — skin, shape key, materials, texture and clips by name", async () => {
  const { glb, warnings } = await fbxToGlb(read("waver.fbx"), "waver.fbx");
  const info = validateGlb(glb);
  const model = new GltfModel(glb);
  assert.deepEqual(warnings, []);
  assert.equal(info.triangles, 68, "34 quads");
  assert.equal(model.joints, 3);
  assert.equal(model.morphTargets, 1);
  assert.equal(info.textures, 1, "the embedded texture");
  assert.deepEqual(model.materials().map(m => m.name).sort(), ["skin", "tip"]);
  const tip = model.materials().find(m => m.name === "tip")!;
  assert.ok(tip.color[0] > 0.85 && tip.color[1] < 0.3 && tip.color[2] < 0.2, `the plain material keeps its colour (${tip.color.map(v => v.toFixed(2)).join(", ")})`);
  assert.deepEqual(model.animations.map(a => a.name).sort(), ["Nod", "Wave"], "Blender's \"Rig|Wave\" is Wave");
  assert.ok(Math.abs(model.animations.find(a => a.name === "Wave")!.duration - 1) < 0.01, "24 frames at 24 fps");
  // Welded: 36 corners, split only where the texture or the material has a seam — not 3 per triangle.
  const vertices = model.geometry().primitives.reduce((sum, p) => sum + p.positions.length / 3, 0);
  assert.ok(vertices < 68 * 3 * 0.6 * 2, `welded (${vertices} vertices over the primitives)`);
  assert.equal(typeof (globalThis as { window?: unknown }).window, "undefined", "the browser stand-ins are gone after the parse");
  assert.equal(typeof (globalThis as { document?: unknown }).document, "undefined");
});

test("v0.14 FBX: every clip puts every vertex where Blender does — reduced rotation curves and a turn past 180° included", async () => {
  const model = new GltfModel((await fbxToGlb(read("waver.fbx"), "waver.fbx")).glb);
  assert.ok(both(points(model), reference.rest) < 1e-3, "the rest pose");
  let worst = 0, moved = 0;
  for (const name of ["Wave", "Nod"]) {
    const animation = model.animations.findIndex(a => a.name === name);
    for (const [frame, truth] of Object.entries(reference.clips[name])) {
      const error = both(points(model, { animation, time: (Number(frame) - 1) / reference.fps }), truth);
      worst = Math.max(worst, error);
      moved = Math.max(moved, both(truth, reference.rest));
      assert.ok(error < 0.01, `${name} frame ${frame}: ${(error * 100).toFixed(2)} % of the height`);
    }
  }
  // The poses really differ from rest (so agreement is not the rest pose agreeing with itself). The published three.js
  // reader is 6–15 % off on such files (docs/MODEL-LIBRARY.md); the measured worst here is printed for the record.
  assert.ok(moved > 0.3, `the clips move the column (${moved.toFixed(2)} of its height)`);
  console.log(`# FBX clips vs Blender: worst ${(worst * 100).toFixed(3)} % of the height over ${Object.values(reference.clips).length} clips`);
});

test("v0.14 FBX: a shape key's animation becomes the mesh's weights channel, together with the bones", async () => {
  const model = new GltfModel((await fbxToGlb(read("waver-scene.fbx"), "waver-scene.fbx")).glb);
  assert.equal(model.animations.length, 1, "the scene's one take");
  for (const [frame, truth] of Object.entries(reference.clips.Scene)) {
    const error = both(points(model, { animation: 0, time: (Number(frame) - 1) / reference.fps }), truth);
    assert.ok(error < 0.01, `frame ${frame}: ${(error * 100).toFixed(2)} % of the height`);
  }
  // Frame 13 is the full bulge (the middle 1.6× wider): without the weights it would be 7.5 % off.
  const still = new GltfModel((await fbxToGlb(read("waver.fbx"), "waver.fbx")).glb);
  const wave = still.animations.findIndex(a => a.name === "Wave");
  assert.ok(both(points(still, { animation: wave, time: 12 / reference.fps }), reference.clips.Scene["13"]) > 0.05, "the bulge is visible in the truth");
});

test("v0.14 FBX: a Z-up file stands up; a texture beside the file is read by its name only, and a missing one costs the picture, not the import", async () => {
  const zup = new GltfModel((await fbxToGlb(read("waver-zup.fbx"), "waver-zup.fbx")).glb);
  assert.ok(both(points(zup), reference.rest) < 1e-3, "Z up → Y up");
  const wave = zup.animations.findIndex(a => a.name === "Wave");
  assert.ok(both(points(zup, { animation: wave, time: 6 / reference.fps }), reference.clips.Wave["7"]) < 0.01);

  const asked: string[] = [];
  const loose = await fbxToGlb(read("waver-loose.fbx"), "waver-loose.fbx", async relative => { asked.push(relative); return beside(relative); });
  assert.equal(validateGlb(loose.glb).textures, 1);
  assert.ok(asked.length > 0 && asked.every(path => !path.startsWith("/") && !path.includes("..") && !/^[a-z]:/i.test(path)), `only names beside the model are asked for (${asked.join(", ")})`);
  const alone = await fbxToGlb(read("waver-loose.fbx"), "waver-loose.fbx");
  assert.equal(validateGlb(alone.glb).textures, 0);
  assert.match(alone.warnings.join(" "), /texture.*not embedded or beside it/);
});

test("v0.14 FBX: what is not an FBX is refused; clip names are tidied only when they stay unique", async () => {
  await assert.rejects(fbxToGlb(new TextEncoder().encode("x"), "model.fbx"), /model-invalid/);
  await assert.rejects(fbxToGlb(new Uint8Array(readFileSync(join(ASSETS_DIR, "models", "khronos", "fox.glb"))), "fox.fbx"), /model-invalid/);
  const truncated = read("waver.fbx").slice(0, 4000);
  await assert.rejects(fbxToGlb(truncated, "cut.fbx"), /model-invalid/);
  assert.deepEqual(clipNames(["Rig|Wave", "Rig|Nod"]), ["Wave", "Nod"]);
  assert.deepEqual(clipNames(["A|Walk", "B|Walk", "Take 001"]), ["A|Walk", "B|Walk", "Take 001"]);
  assert.deepEqual(clipNames(["mixamo.com"]), ["mixamo.com"]);
});

test("v0.14 model library: an .fbx is imported like any model — converted once, its clips playable as particles", async () => {
  assert.ok((IMPORT_TYPES as readonly string[]).includes(".fbx"));
  const home = tempHome(), files = join(home, "downloads");
  mkdirSync(files, { recursive: true });
  for (const name of ["waver.fbx", "waver-loose.fbx", "waver_texture.png"]) copyFileSync(join(FIXTURES, name), join(files, name));
  writeFileSync(join(files, "broken.fbx"), "x");
  writeFileSync(join(files, "scene.blend"), "x");
  const library = new ModelLibrary({ home, assetsDir: ASSETS_DIR });
  const imported = await library.importFile(join(files, "waver.fbx"), { name: "Waver" });
  assert.equal(imported.manifest.id, "my-waver");
  assert.deepEqual(imported.manifest.source.formats, ["fbx"]);
  assert.deepEqual([...imported.info.animations].sort(), ["Nod", "Wave"]);
  assert.equal(imported.info.joints, 3);
  assert.equal(imported.info.textures, 1);
  assert.equal((await library.importFile(join(files, "waver.fbx"))).duplicate, true);
  const loose = await library.importFile(join(files, "waver-loose.fbx"), { name: "Loose" });
  assert.equal(loose.info.textures, 1, "the texture beside it");
  await assert.rejects(library.importFile(join(files, "broken.fbx")), /model-invalid/);
  await assert.rejects(library.importFile(join(files, "scene.blend")), /model-type/);
  const playing = await library.particles(imported.manifest.id, "low", "Wave");
  assert.ok(playing.animation && playing.animation.frames >= 2, "the Wave clip is baked into the particle bundle");
  assert.ok(playing.count > 500);
  const again = await new ModelLibrary({ home, assetsDir: ASSETS_DIR }).particles(imported.manifest.id, "low");
  assert.equal(again.count, playing.count, "stored as a GLB: read again without the FBX");
});

test("v0.14 runtime: the FBX reader is its own file; the server loads it on demand and does not carry three.js", () => {
  const runtime = join(import.meta.dirname, "..", "plugins", "aion-presence", "runtime");
  assert.ok(existsSync(join(runtime, "aion-fbx.mjs")));
  const server = readFileSync(join(runtime, "aion-mcp.mjs"), "utf8");
  assert.match(server, /import\(["']\.\/aion-fbx\.mjs["']\)/);
  assert.doesNotMatch(server, /Kaydara|FBXLoader/);
});
