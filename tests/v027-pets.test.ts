import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PlaneGeometry } from "three";
import { ASSETS_DIR, tempHome } from "./helpers";
import { bakeAnimation } from "../src/visual/models/animation";
import { GltfModel } from "../src/visual/models/gltf";
import { modelCatalogue, validateManifest } from "../src/visual/models/manifest";
import { sampleModel } from "../src/visual/models/sampler";
import { stateClips } from "../src/visual/models/states";
import { ModelLibrary } from "../src/host/models/library";
import { ModelService } from "../src/host/models/service";
import { placed, RigBuilder } from "../scripts/lib/rig";

/**
 * v0.27: Aion's own companions — Pip (a ball), Stella (a star), Nimbo (a cloud) and Sprout — bundled 3D characters
 * with a face and a clip for each of Aion's states; and a material's own grain density (the eyes and the mouth).
 */
const MODELS = join(ASSETS_DIR, "models");
const PETS = [["aion-pip", "Pip", "pip"], ["aion-stella", "Stella", "stella"], ["aion-nimbo", "Nimbo", "nimbo"], ["aion-sprout", "Sprout", "sprout"]] as const;
const CLIPS = ["Idle", "Think", "Talk", "Happy", "Sad"];
const loadCatalogue = (file: string) => modelCatalogue.parse(JSON.parse(readFileSync(file, "utf8")));

test("v0.27 a material's density: its surfaces receive that many times the grains of their area", () => {
  const rig = new RigBuilder();
  const bone = rig.bone("root", null, [0, 0, 0]);
  const plain = rig.material("plain", "#ff0000"), dense = rig.material("dense", "#0000ff", 4);
  rig.part(placed(new PlaneGeometry(1, 1), [-1, 0, 0]), plain, () => [[bone, 1]]);
  rig.part(placed(new PlaneGeometry(1, 1), [1, 0, 0]), dense, () => [[bone, 1]]);
  const model = new GltfModel(rig.toGlb());
  assert.deepEqual(model.materials().map(m => m.density), [undefined, 4]);
  const { particles } = sampleModel(model.geometry(), { count: 8000, visibility: false });
  let blue = 0;
  for (let i = 0; i < particles.count; i++) if (particles.colors[i * 3 + 2] > 200) blue++;
  assert.ok(Math.abs(blue / particles.count - 0.8) < 0.03, `four fifths of the grains on the denser of two equal squares (${(blue / particles.count).toFixed(3)})`);
  const bundled = new GltfModel(new Uint8Array(readFileSync(join(MODELS, "khronos", "fox.glb"))));
  assert.ok(bundled.materials().every(m => m.density === undefined), "a model that asks for nothing is sampled as before");
});

test("v0.27 the companions are bundled, original, and each has a clip for five of Aion's states", () => {
  const library = loadCatalogue(join(MODELS, "library.json"));
  assert.deepEqual(library.entries.map(e => e.id), ["aion-lumen", "khronos-fox", ...PETS.map(p => p[0])]);
  for (const [id, name, file] of PETS) {
    const entry = library.entries.find(e => e.id === id)!;
    assert.ok(validateManifest(entry).ok, id);
    assert.deepEqual([entry.name, entry.availability, entry.rights.underlyingIp, entry.rights.redistributionVerified, entry.file], [name, "redistributable", "original", true, `originals/${file}.glb`]);
    const bytes = new Uint8Array(readFileSync(join(MODELS, entry.file!)));
    assert.ok(bytes.byteLength < 600_000, `${name}: ${(bytes.byteLength / 1024).toFixed(0)} KB`);
    const model = new GltfModel(bytes);
    assert.deepEqual(model.animations.map(a => a.name), CLIPS);
    assert.equal(model.morphTargets, 0, "expressions are bone scales");
    assert.deepEqual(stateClips(CLIPS).clips, { idle: "Idle", thinking: "Think", responding: "Talk", complete: "Happy", error: "Sad" });
    assert.ok(model.materials().some(m => m.density === 9), "the face asks for more grains");
  }
});

test("v0.27 the companions act: a blink, a tilt, a talking mouth, a jump, a droop — and every clip loops", () => {
  for (const [, name, file] of PETS) {
    const model = new GltfModel(new Uint8Array(readFileSync(join(MODELS, "originals", `${file}.glb`))));
    const { particles, surface } = sampleModel(model.geometry(), { count: 5000 });
    const rest = particles.positions, n = particles.count;
    const white = (i: number) => particles.colors[i * 3] > 245 && particles.colors[i * 3 + 1] > 245 && particles.colors[i * 3 + 2] > 245;
    const all = Array.from({ length: n }, (_, i) => i), face = all.filter(white);
    assert.ok(face.length / n > 0.08 && face.length / n < 0.35, `${name}: its face is ${(face.length / n * 100).toFixed(0)} % of its grains`);
    const ys = (frame: Float32Array, of: number[]) => of.map(i => frame[i * 3 + 1]);
    const span = (frame: Float32Array, of: number[]) => { const v = ys(frame, of); return Math.max(...v) - Math.min(...v); };
    const height = span(rest, all), floor = Math.min(...ys(rest, all)), top = Math.max(...ys(rest, all));
    // The face: two eyes to the sides, the mouth in the middle below them.
    // (Told apart by the widest empty band of height between them.)
    const sorted = face.map(i => rest[i * 3 + 1]).sort((a, b) => a - b);
    let cut = 0, gap = 0;
    for (let k = 1; k < sorted.length; k++) if (sorted[k] - sorted[k - 1] > gap) { gap = sorted[k] - sorted[k - 1]; cut = (sorted[k] + sorted[k - 1]) / 2; }
    const eyes = face.filter(i => rest[i * 3 + 1] > cut), mouth = face.filter(i => rest[i * 3 + 1] <= cut);
    assert.ok(eyes.length > 100 && mouth.length > 30 && Math.max(...ys(rest, mouth)) < Math.min(...ys(rest, eyes)), `${name}: eyes (${eyes.length}) above a mouth (${mouth.length})`);
    const leftEye = eyes.filter(i => rest[i * 3] > 0);
    const clip = (clipName: string) => bakeAnimation(model, surface, { animation: model.animations.findIndex(a => a.name === clipName) }).frames;
    for (const clipName of CLIPS) {
      const frames = clip(clipName);
      // A loop: the step from the last frame to the first is no larger than the largest step inside the clip.
      const step = (a: Float32Array, b: Float32Array) => { let worst = 0; for (let i = 0; i < n * 3; i++) worst = Math.max(worst, Math.abs(a[i] - b[i])); return worst; };
      const inside = Math.max(...frames.slice(1).map((f, k) => step(frames[k], f)));
      assert.ok(step(frames[frames.length - 1], frames[0]) <= inside * 1.05 + 1e-6, `${name} ${clipName} loops`);
      assert.ok(frames.every(f => f.every(Number.isFinite)));
    }
    const idle = clip("Idle"), think = clip("Think"), talk = clip("Talk"), happy = clip("Happy"), sad = clip("Sad");
    const eyeRest = span(rest, leftEye), mouthRest = span(rest, mouth);
    assert.ok(Math.min(...idle.map(f => span(f, leftEye))) < eyeRest * 0.45 && Math.max(...idle.map(f => span(f, leftEye))) > eyeRest * 0.9, `${name} idles: open eyes, and a blink`);
    assert.ok(Math.max(...idle.map(f => Math.max(...ys(f, all)) - top)) < height * 0.12, `${name} idles in place`);
    // Thinking: the eyes are no longer level (the body is tilted) and one is narrowed.
    const rightEye = eyes.filter(i => rest[i * 3] < 0), mean = (v: number[]) => v.reduce((a, c) => a + c, 0) / v.length;
    assert.ok(think.every(f => Math.abs(mean(ys(f, leftEye)) - mean(ys(f, rightEye))) > height * 0.02), `${name} thinks: tilted`);
    assert.ok(think.filter(f => span(f, rightEye) < span(f, leftEye) * 0.8).length > think.length * 0.8, `${name} thinks: one eye narrowed (but for a blink)`);
    // Talking: the mouth opens to more than twice its rest and closes again.
    const mouths = talk.map(f => span(f, mouth));
    assert.ok(Math.max(...mouths) > mouthRest * 2.2 && Math.min(...mouths) < mouthRest * 1.3, `${name} talks (${(Math.max(...mouths) / mouthRest).toFixed(1)}× … ${(Math.min(...mouths) / mouthRest).toFixed(1)}×)`);
    // Happy: it leaves the ground, lands lower than it stands (a squash), eyes squeezed, mouth wide open.
    const floors = happy.map(f => Math.min(...ys(f, all)) - floor);
    assert.ok(Math.max(...floors) > height * 0.2, `${name} jumps (${(Math.max(...floors) / height * 100).toFixed(0)} % of its height)`);
    assert.ok(Math.min(...happy.map(f => span(f, all))) < height * 0.9, `${name} squashes on landing`);
    assert.ok(happy.every(f => span(f, leftEye) < eyeRest * 0.6) && happy.every(f => span(f, mouth) > mouthRest * 1.8), `${name} is happy: eyes squeezed, mouth open`);
    // Sad: lower and bowed for the whole clip, eyes half shut.
    assert.ok(sad.every(f => Math.max(...ys(f, all)) < top - height * 0.04) && sad.every(f => span(f, leftEye) < eyeRest * 0.75), `${name} droops`);
  }
});

test("v0.27 show_model: the companions by name, alive, acting for Aion's states", async () => {
  const service = new ModelService(new ModelLibrary({ home: tempHome(), assetsDir: ASSETS_DIR }));
  for (const [asked, name] of [["pip", "Pip"], ["the ball", "Pip"], ["小球", "Pip"], ["stella", "Stella"], ["小星星", "Stella"], ["the cloud", "Nimbo"], ["云朵", "Nimbo"], ["sprout", "Sprout"], ["小芽", "Sprout"]]) {
    const shown = await service.handle({ model: asked, detail: "low" }, null);
    assert.ok(shown.kind === "show" && shown.message.startsWith(`Formed ${name} `), `${asked}: ${shown.message.slice(0, 80)}`);
  }
  const alive = await service.handle({ model: "stella", animation: "alive", detail: "low" }, null);
  assert.ok(alive.kind === "show" && alive.life === true && alive.states, alive.message);
  if (alive.kind !== "show") return;
  assert.deepEqual(Object.keys(alive.states!).sort(), ["complete", "error", "idle", "responding", "thinking"]);
  assert.match(alive.message, /alive, and its clips following your states — idle: Idle, thinking: Think, responding: Talk, complete: Happy, error: Sad/);
  assert.match(alive.message, /Credit: Stella · an original Aion Presence companion/);
  const found = await service.handle({ action: "find" }, null);
  for (const [, name] of PETS) assert.ok(found.message.includes(name), `find lists ${name}`);
});
