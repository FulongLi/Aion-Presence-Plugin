import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_STATES } from "../src/core/state";
import { CLIP_STATES, clipFor, clipState, stateClips, STATE_CLIP_LIMIT } from "../src/visual/models/states";

/** v0.20: animation logic as data — which of a model's clips plays in which of Aion's states. */
test("v0.20 states: every activity has a clip state; the work states share one", () => {
  for (const activity of ACTIVITY_STATES) assert.ok((CLIP_STATES as readonly string[]).includes(clipState(activity)), activity);
  assert.deepEqual(["reading", "editing", "testing", "building", "working"].map(a => clipState(a as never)), Array(5).fill("working"));
  assert.equal(clipState("presenting"), "responding");
});

test("v0.20 states: clips are found by their names, as an animator writes them", () => {
  const mixamo = stateClips(["Armature|Idle", "Armature|Thinking", "Armature|Talking", "Armature|Victory", "Armature|Walk"]);
  assert.deepEqual(mixamo.clips, { idle: "Armature|Idle", thinking: "Armature|Thinking", responding: "Armature|Talking", complete: "Armature|Victory" });
  assert.deepEqual(stateClips(["idle_01", "LISTEN", "Typing", "Sad", "HappyIdle"]).clips, { idle: "idle_01", listening: "LISTEN", working: "Typing", error: "Sad" }, "a whole name before a last word");
  assert.deepEqual(stateClips(["Happy Idle", "Run"]).clips, { idle: "Happy Idle" }, "the last word names the state");
  assert.deepEqual(stateClips(["Survey", "Walk", "Run"]).clips, {}, "names that say nothing about a state map to nothing");
  assert.deepEqual(stateClips(["Bridle", "Work in progress"]).clips, {}, "no matching inside other words or in the middle of a name");
});

test("v0.20 states: a manifest's choices come first; one that names no clip is reported, never guessed", () => {
  const fox = stateClips(["Survey", "Walk", "Run"], { idle: "survey", thinking: "Walk", working: "Run", error: "Limp" });
  assert.deepEqual(fox.clips, { idle: "Survey", thinking: "Walk", working: "Run" });
  assert.deepEqual(fox.problems, ['error: the model has no clip "Limp"']);
  // An override beats the convention.
  assert.equal(stateClips(["Idle", "Breathe"], { idle: "Breathe" }).clips.idle, "Breathe");
  // At most five different clips are kept (each is converted): the states listed first keep theirs.
  const many = stateClips(["Idle", "Listen", "Think", "Work", "Talk", "Success", "Error"]);
  assert.equal(new Set(Object.values(many.clips)).size, STATE_CLIP_LIMIT);
  assert.deepEqual(Object.keys(many.clips), ["idle", "listening", "thinking", "working", "responding"]);
  // The same clip for several states counts once.
  const shared = stateClips(["A", "B"], { idle: "A", listening: "A", thinking: "B", working: "B", responding: "A", complete: "A", error: "B" });
  assert.equal(Object.keys(shared.clips).length, 7);
});

test("v0.20 states: a state without a clip falls back — to idle at last, never to an unrelated clip", () => {
  const clips = { idle: "Survey", thinking: "Walk", working: "Run" };
  assert.equal(clipFor(clips, "idle"), "Survey");
  assert.equal(clipFor(clips, "testing"), "Run");
  assert.equal(clipFor(clips, "listening"), "Survey");
  assert.equal(clipFor(clips, "responding"), "Survey");
  assert.equal(clipFor(clips, "error"), "Survey");
  assert.equal(clipFor({ thinking: "Walk" }, "working"), "Walk", "working borrows thinking");
  assert.equal(clipFor({ working: "Run" }, "thinking"), "Run");
  assert.equal(clipFor({ working: "Run" }, "idle"), undefined, "nothing for idle: the caller keeps what is showing");
  assert.equal(clipFor({}, "responding"), undefined);
});

// ── The clips of a real model, through the library, the tool and the hub ────────────────────────────────────────────
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ModelLibrary, SIDECAR_SUFFIX } from "../src/host/models/library";
import { ModelService } from "../src/host/models/service";
import { CLIP_BLEND_SECONDS, ModelPlayback } from "../src/render/modelPlayback";
import { decodeBundle } from "../src/visual/models/bundle";
import type { MorphTarget } from "../src/visual/types";
import { presentationSchema } from "../src/host/hub/protocol";
import { ASSETS_DIR, connectAion, tempHome } from "./helpers";

const FIXTURES = join(import.meta.dirname, "fixtures", "fbx");

test("v0.20 model service: \"auto\" converts one bundle a state clip — the same particles in each", async () => {
  const service = new ModelService(new ModelLibrary({ home: tempHome(), assetsDir: ASSETS_DIR }));
  const fox = await service.handle({ model: "fox", animation: "auto", detail: "low" }, null);
  assert.equal(fox.kind, "show", fox.message);
  if (fox.kind !== "show") return;
  assert.deepEqual(Object.keys(fox.states!).sort(), ["idle", "thinking", "working"], "the bundled Fox: Survey, Walk, Run");
  assert.deepEqual([fox.states!.idle!.animation!.name, fox.states!.thinking!.animation!.name, fox.states!.working!.animation!.name], ["Survey", "Walk", "Run"]);
  assert.equal(fox.converted, fox.states!.idle, "it forms in its idle clip");
  const bundles = Object.values(fox.states!).map(clip => decodeBundle(clip.bundle));
  assert.ok(bundles.every(b => b.count === bundles[0].count && b.frames.length >= 2), "the same particles, each with its frames");
  // The rest pose and the colours are the same particles in every clip's bundle: a clip can be swapped in place.
  // (Each bundle is quantized over its own clip's extent, so the rest pose agrees to the quantization step, not to the bit.)
  const apart = (x: Float32Array, y: Float32Array) => { let worst = 0; for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i])); return worst; };
  assert.ok(apart(bundles[1].positions, bundles[0].positions) < 2e-4 && apart(bundles[2].positions, bundles[0].positions) < 2e-4, `rest poses ${apart(bundles[1].positions, bundles[0].positions)}, ${apart(bundles[2].positions, bundles[0].positions)} apart`);
  assert.deepEqual(Array.from(bundles[2].colors.slice(0, 300)), Array.from(bundles[0].colors.slice(0, 300)));
  assert.match(fox.message, /idle: Survey, thinking: Walk, working: Run/);
  assert.match(fox.message, /No clip for listening, responding, complete, error: those play the idle clip/);
  // A model whose clip says nothing about a state is refused with what would make it work — never a guessed mapping.
  const lumen = await service.handle({ model: "lumen", animation: "auto", detail: "low" }, null);
  assert.ok(lumen.kind === "error" && /model-no-state-clips/.test(lumen.message) && /its clips are Bounce/.test(lumen.message) && /\.aion\.json/.test(lumen.message), lumen.message);
});

test("v0.20 deploying an animation: an FBX in the models folder, its sidecar naming the clip for each state", async () => {
  const shared = join(tempHome(), "my-models");
  mkdirSync(shared, { recursive: true });
  copyFileSync(join(FIXTURES, "waver.fbx"), join(shared, "waver.fbx"));
  writeFileSync(join(shared, `waver.fbx${SIDECAR_SUFFIX}`), JSON.stringify({ name: "Waver", states: { idle: "Nod", working: "Wave", responding: "Wave" } }));
  const library = new ModelLibrary({ home: tempHome(), assetsDir: ASSETS_DIR, shared });
  const entry = (await library.registry()).all().find(e => e.manifest.name === "Waver")!;
  assert.deepEqual(entry.manifest.particle?.states, { idle: "Nod", working: "Wave", responding: "Wave" });
  const shown = await new ModelService(library).handle({ model: "waver", animation: "auto", detail: "low" }, null);
  assert.ok(shown.kind === "show", shown.message);
  if (shown.kind !== "show") return;
  assert.equal(shown.states!.working, shown.states!.responding, "one clip for two states is converted once");
  assert.equal(shown.states!.idle!.animation!.name, "Nod");
  // A sidecar that names a state Aion does not have is a typo: reported, as any unknown key.
  writeFileSync(join(shared, `waver.fbx${SIDECAR_SUFFIX}`), JSON.stringify({ states: { sleeping: "Nod" } }));
  const again = new ModelLibrary({ home: tempHome(), assetsDir: ASSETS_DIR, shared });
  await again.registry();
  assert.ok(again.sharedProblems.some(problem => /waver\.fbx/.test(problem)), again.sharedProblems.join("; "));
});

test("v0.20 show_model: the presentation carries a bundle for each state; the hub accepts references and names only", async () => {
  const aion = await connectAion();
  type Out = { isError?: boolean; content: { text: string }[] };
  try {
    const shown = await aion.call("show_model", { model: "fox", animation: "auto" }) as Out;
    assert.ok(!shown.isError, shown.content[0].text);
    assert.match(shown.content[0].text, /its clips following your states/);
    const presentation = (await aion.link.run(backend => backend.state())).presentation as { kind: string; animation?: string; playing?: boolean; media: { id: string }; states?: Record<string, { media: { id: string }; animation: string }> };
    assert.equal(presentation.kind, "model");
    assert.equal(presentation.animation, "auto");
    assert.equal(presentation.playing, true);
    assert.deepEqual(Object.keys(presentation.states!).sort(), ["idle", "thinking", "working"]);
    assert.equal(presentation.states!.idle.media.id, presentation.media.id);
    assert.equal(new Set(Object.values(presentation.states!).map(clip => clip.media.id)).size, 3);
    // Pausing and resuming still act on what is on show.
    const paused = await aion.call("control_animation", { action: "pause" }) as Out;
    assert.ok(!paused.isError, paused.content[0].text);
    // A single clip by name is what it always was.
    const walk = await aion.call("show_model", { model: "fox", animation: "Walk" }) as Out;
    assert.ok(!walk.isError);
    assert.equal(((await aion.link.run(backend => backend.state())).presentation as { states?: unknown }).states, undefined);
    const none = await aion.call("show_model", { model: "lumen", animation: "auto" }) as Out;
    assert.ok(none.isError && /model-no-state-clips/.test(none.content[0].text));
    // Anything but a reference to a particle bundle and a clip name is refused by the hub.
    const { id: _id, ...content } = presentation as typeof presentation & { id?: string };
    const accepts = (value: unknown) => presentationSchema.safeParse(value).success;
    const plain = { kind: "model", media: presentation.media, model: "khronos-fox", label: "Fox", colors: "original", animation: "auto", playing: true };
    assert.equal(accepts({ ...plain, states: presentation.states }), true, JSON.stringify(Object.keys(content)));
    assert.equal(accepts({ ...plain, states: { idle: { ...presentation.states!.idle, script: "x" } } }), false);
    assert.equal(accepts({ ...plain, states: { dancing: presentation.states!.idle } }), false, "a state Aion does not have");
    assert.equal(accepts({ ...plain, states: { idle: { media: { id: "m0123456789abcdef01", mime: "image/png", bytes: 10 }, animation: "Survey" } } }), false, "not a particle bundle");
  } finally { await aion.close(); }
});

test("v0.20 playback: another clip on the same particles takes over smoothly, from its beginning", () => {
  const frames = (value: number) => [0, 1, 2, 3].map(k => Float32Array.from({ length: 6 }, () => value + k));
  const particles = { count: 2, extent: 1, fps: 10, positions: new Float32Array(6), colors: new Uint8Array(8), frames: frames(0) };
  const target = { visual: { kind: "model", id: "m", particles, colors: "original", playing: true }, hold: Infinity, label: "m" } as unknown as MorphTarget;
  const playback = new ModelPlayback();
  playback.reset(target);
  let last = 0;
  for (let i = 0; i < 12; i++) last = playback.sample(target, 0.025)!.positions[0];
  // The state changes: a clip far away (values around 100) is swapped in.
  (target.visual as unknown as { particles: typeof particles }).particles = { ...particles, frames: frames(100) };
  const first = playback.sample(target, 0.001)!.positions[0];
  assert.ok(Math.abs(first - last) < 0.5, `no jump at the hand-over (${last} → ${first})`);
  let previous = first, steps = 0;
  for (let t = 0; t < CLIP_BLEND_SECONDS + 0.05; t += 0.01) { const now = playback.sample(target, 0.01)!.positions[0]; assert.ok(now >= previous - 1e-6, "monotonic towards the new clip"); assert.ok(now - previous < 12, "and never abrupt"); previous = now; steps++; }
  assert.ok(steps > 30 && previous >= 100 && previous < 104, `the new clip alone after the hand-over (${previous})`);
  // The same clip again is no hand-over.
  const steady = playback.sample(target, 0.01)!.positions[0];
  assert.ok(steady >= 100);
});
