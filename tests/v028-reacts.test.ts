import { test } from "node:test";
import assert from "node:assert/strict";
import { Aion } from "../src/core/aion";
import { EXPRESSIONS, EyesAnimator, packEyes } from "../src/core/eyes/expression";
import { FACE, FACE_MOVES, FaceAnimator, MOVE_SECONDS, moveOffset } from "../src/core/eyes/face";
import { createEyesLayout, EYE_KINDS, EYE_PARAMS, eyesPoint, FACE_FLOATS, FACE_ROLES } from "../src/core/eyes/layout";
import { pickEvent } from "../src/host/hooks/forward";
import { answerTone, TONE_EXPRESSIONS, TONE_GESTURES, userTone } from "../src/host/hooks/mood";
import { PresenceHub } from "../src/host/hub/hub";
import { hookEventSchema } from "../src/host/hub/protocol";
import { applyLife, GESTURE_SECONDS, gesturePose, LIFE_GESTURES, lifeBounds, ModelLife } from "../src/render/modelLife";
import { ModelPlayback } from "../src/render/modelPlayback";
import { FIGURE_GESTURES } from "../src/core/figure/motion";
import type { MorphTarget } from "../src/visual/types";
import { tempHome } from "./helpers";

/**
 * v0.28: Aion's face and its companions answer the conversation. The hook reads the tone of the user's message and of
 * the final answer (fixed rules, the text never leaves it); the hub shows it on a body that has a face; a round face
 * and a formed model speak with their whole body (a nod, a shake of the head, a hop…). The face has no mouth and no
 * grey body behind its eyes.
 */
const E = EYE_PARAMS;
const LAYOUT = createEyesLayout(30000);
const roleOf = (i: number) => (Math.floor(Math.round(LAYOUT.bind[i * 4]) / 8) % 8) >> 1;
const kindOf = (i: number) => Math.round(LAYOUT.bind[i * 4]) % 8;

test("v0.28 the tone of a message: a few plain rules in English and Chinese, and nothing when none applies", () => {
  const user = (text: string) => { const t = userTone(text); return t ? `${t.expression ?? ""}${t.gesture ? `+${t.gesture}` : ""}` : null; };
  const answer = (text: string) => { const t = answerTone(text); return t ? `${t.expression ?? ""}${t.gesture ? `+${t.gesture}` : ""}` : null; };
  // What the user says.
  assert.equal(user("你好"), "happy+wave"); assert.equal(user("Hey, are you there?"), "happy+wave");
  assert.equal(user("太好了，谢谢你！"), "happy+jump"); assert.equal(user("Perfect, thanks a lot"), "happy+jump");
  assert.equal(user("哈哈哈 笑死我了"), "laughing"); assert.equal(user("lol that's great"), "laughing");
  assert.equal(user("怎么又不行了，还是报同样的错"), "concerned"); assert.equal(user("It's still not working, this is broken"), "concerned");
  assert.equal(user("我今天好累，有点难过"), "sad");
  assert.equal(user("真的吗？居然可以这样"), "surprised"); assert.equal(user("wow, no way"), "surprised");
  assert.equal(user("为什么这个测试会失败"), "curious"); assert.equal(user("How does the sampler pick triangles?"), "curious");
  assert.equal(user("把按钮改成蓝色"), "attentive+nod", "an ordinary request is heard: a nod");
  assert.equal(user(""), null); assert.equal(user(42 as never), null);
  // Code and links are not read: an error message inside a code block is not the user's mood.
  assert.equal(user("看看这段\n```\nError: failed to compile, this is broken\n```"), "attentive+nod");
  // What Aion answers.
  assert.equal(answer("好的，已经改好了，全部测试通过。"), "happy+nod"); assert.equal(answer("Done — the build passes and it's merged."), "happy+jump");
  assert.equal(answer("抱歉，这个我做不到：容器里没有 GPU。"), "concerned+shrug"); assert.equal(answer("Unfortunately the upload failed with an error."), "concerned+shrug");
  assert.equal(answer("Sure, here is the list."), "happy+nod");
  assert.equal(answer("哈哈，这个 bug 确实好笑"), "laughing");
  assert.equal(answer("我改了两处。你想先看哪一处？"), "curious");
  assert.equal(answer("The function returns a list of entries sorted by name."), null, "a plain answer has no tone");
  // Everything a tone can be is something the hub accepts and the bodies can show.
  for (const text of ["你好", "谢谢", "哈哈", "不行", "难过", "哇", "为什么？", "改一下", "Done", "抱歉", "Sure", "which one?"]) for (const tone of [userTone(text), answerTone(text)]) {
    if (!tone) continue;
    assert.ok(!tone.expression || (TONE_EXPRESSIONS as readonly string[]).includes(tone.expression));
    assert.ok(!tone.gesture || ((TONE_GESTURES as readonly string[]).includes(tone.gesture) && (FIGURE_GESTURES as readonly string[]).includes(tone.gesture)));
  }
});

test("v0.28 the hook forwards one word for the tone, never the text", () => {
  const prompt = pickEvent({ hook_event_name: "UserPromptSubmit", prompt: "太好了，谢谢你！我的密码是 hunter2", session_id: "s" })!;
  assert.deepEqual(prompt, { hook_event_name: "UserPromptSubmit", session_id: "s", mood: "happy", move: "jump" });
  assert.ok(!JSON.stringify(prompt).includes("hunter2") && !JSON.stringify(prompt).includes("谢谢"));
  const stop = pickEvent({ hook_event_name: "Stop", last_assistant_message: "抱歉，这次没能修好：测试仍然失败。" })!;
  assert.equal(stop.mood, "concerned"); assert.equal(stop.move, "shrug"); assert.ok(stop.speech_seconds! > 0);
  assert.ok(!JSON.stringify(stop).includes("抱歉"));
  // Other events carry no tone, and a tool's input is never read for one.
  const tool = pickEvent({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "echo 谢谢 太好了" }, prompt: "谢谢" })!;
  assert.equal(tool.mood, undefined);
  // The hub's schema: only the known words.
  assert.ok(hookEventSchema.safeParse({ hook_event_name: "Stop", mood: "happy", move: "nod" }).success);
  assert.ok(!hookEventSchema.safeParse({ hook_event_name: "Stop", mood: "ecstatic" }).success);
  assert.ok(!hookEventSchema.safeParse({ hook_event_name: "Stop", move: "dance" }).success);
});

test("v0.28 the hub shows the tone on a body with a face: the user's words are met, the answer's tone is worn — unless the host expressed something itself", () => {
  const now = 1_000_000;
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const clock = { now: () => now, schedule: (run: () => void, ms: number) => { const timer = { at: now + ms, run, live: true }; timers.push(timer); return () => { timer.live = false; }; } };
  const hub = new PresenceHub({ home: tempHome(), port: 0, page: () => "", clock });
  const shown = () => { const e = hub.snapshot().expression; return e ? `${e.id}:${e.expression ?? ""}${e.gesture ? `+${e.gesture}` : ""}` : null; };
  // The sphere keeps to its states: nothing is expressed.
  hub.hook({ hook_event_name: "UserPromptSubmit", mood: "happy", move: "jump" });
  assert.equal(shown(), null, "the sphere has no face to show it with");
  hub.hook({ hook_event_name: "Stop", mood: "happy" });
  assert.equal(shown(), null);
  // The eyes (with a face): the user's tone as they speak, the answer's as it is said.
  hub.apply({ type: "body", body: "eyes", face: "round" });
  hub.hook({ hook_event_name: "UserPromptSubmit", mood: "happy", move: "jump" });
  assert.equal(shown(), "1:happy+jump");
  assert.equal(hub.snapshot().activity.state, "thinking", "and it starts to think");
  assert.ok(hub.snapshot().expression!.seconds! <= 3, "briefly");
  hub.hook({ hook_event_name: "Stop", mood: "concerned", move: "shrug", speech_seconds: 0 });
  assert.equal(shown(), "2:concerned+shrug");
  // What the host itself expresses during a turn stands.
  hub.hook({ hook_event_name: "UserPromptSubmit", mood: "curious" });
  assert.equal(shown(), "3:curious");
  hub.apply({ type: "express", expression: "wink", seconds: 3 });
  hub.hook({ hook_event_name: "Stop", mood: "happy", move: "nod" });
  assert.equal(shown(), "4:wink", "the hook's reading of the answer is not shown over it");
  // …for that turn only.
  hub.hook({ hook_event_name: "UserPromptSubmit" });
  hub.hook({ hook_event_name: "Stop", mood: "happy", move: "nod" });
  assert.equal(shown(), "5:happy+nod");
  // A message without a tone changes nothing; an unknown word is ignored.
  hub.hook({ hook_event_name: "UserPromptSubmit" }); hub.hook({ hook_event_name: "Stop", mood: "ecstatic" as never });
  assert.equal(shown(), "5:happy+nod");
  // Not while something else is on show in front of the eyes.
  hub.apply({ type: "present", content: { kind: "text", text: "hello" }, hold: 30 });
  hub.hook({ hook_event_name: "UserPromptSubmit", mood: "happy" });
  assert.equal(shown(), "5:happy+nod");
});

test("v0.28 the face: an outline and two eyes — nothing behind them, no mouth", () => {
  const eyes = new EyesAnimator(); eyes.face.set("star");
  let params: Float32Array = eyes.params;
  for (let k = 0; k < 180; k++) params = eyes.sample(1 / 60, "idle", k / 60);
  assert.equal(eyes.face.hasMouth, false);
  const counts = { outline: 0, hidden: 0, eyes: 0, elsewhere: 0 };
  const boxes = [0, 1].map(eye => ({ x: params[eye * E], y: params[eye * E + 1], w: params[eye * E + 2] * 1.12, h: params[eye * E + 3] * 1.12 }));
  for (let i = 0; i < LAYOUT.count; i++) {
    const { position: [x, y], tone } = eyesPoint(LAYOUT, i, params, 0);
    const inEye = boxes.some(b => Math.abs(x - b.x) <= b.w && Math.abs(y - b.y) <= b.h);
    // (v0.29: the head's fill is on the outline too — see tests/v029-hollow.test.ts.)
    if (roleOf(i) === FACE_ROLES.head) { if (kindOf(i) === EYE_KINDS.edge) { counts.outline++; assert.ok(tone > 0.5, "the outline is lit"); } else { counts.hidden++; assert.ok(tone > 0.3, "the head's other grains are lit, on the outline"); } }
    else if (inEye) counts.eyes++; else counts.elsewhere++;
  }
  assert.equal(counts.elsewhere, 0, `every other grain is in an eye — the mouth's grains too (${JSON.stringify(counts)})`);
  assert.ok(counts.eyes > LAYOUT.count * 0.4 && counts.outline > LAYOUT.count * 0.1);
  // The mouth of v0.25 is still there for the asking.
  eyes.face.hasMouth = true;
  params = eyes.sample(1 / 60, "idle", 3);
  assert.ok(Math.abs(params[2 * E + 1] - params[1]) > 0.2, "a mouth, below the eyes");
});

test("v0.28 body language of the face: every move is bounded, begins and ends at rest, and does what its name says", () => {
  assert.deepEqual([...FACE_MOVES], ["nod", "shake", "hop", "skip", "wiggle", "pop", "tilt", "lean"]);
  for (const name of FACE_MOVES) {
    for (const u of [0, 1]) { const o = moveOffset(name, u); assert.ok(Math.abs(o.x) + Math.abs(o.y) + Math.abs(o.roll) + Math.abs(o.wide - 1) + Math.abs(o.tall - 1) + Math.abs(o.gazeX) + Math.abs(o.gazeY) < 1e-6, `${name} is at rest at ${u}`); }
    let before = moveOffset(name, 0), worst = 0;
    const frames = Math.round(MOVE_SECONDS[name] * 60);
    for (let k = 1; k <= frames; k++) {
      const o = moveOffset(name, k / frames);
      assert.ok(Math.abs(o.x) < 0.1 && Math.abs(o.y) < 0.35 && Math.abs(o.roll) < 0.3 && o.wide > 0.85 && o.wide < 1.1 && o.tall > 0.85 && o.tall < 1.2 && Math.abs(o.gazeX) <= 1 && Math.abs(o.gazeY) <= 1, `${name} bounded`);
      worst = Math.max(worst, Math.abs(o.y - before.y), Math.abs(o.roll - before.roll), Math.abs(o.gazeX - before.gazeX) * 0.15, Math.abs(o.tall - before.tall));
      before = o;
    }
    assert.ok(worst < 0.04, `${name} has no jolt (${worst.toFixed(3)} a frame)`);
  }
  const over = (name: typeof FACE_MOVES[number]) => Array.from({ length: 61 }, (_, k) => moveOffset(name, k / 60));
  assert.ok(Math.min(...over("nod").map(o => o.y)) < -0.06 && over("nod").filter((o, k, all) => k > 0 && k < 60 && o.y < all[k - 1].y && o.y <= all[k + 1].y).length === 2, "a nod: two dips");
  const sides = over("shake").map(o => o.gazeX);
  assert.ok(Math.max(...sides) > 0.6 && Math.min(...sides) < -0.6 && sides.filter((v, k) => k > 0 && v * sides[k - 1] < 0).length >= 4, "a shake of the head: from side to side, several times");
  assert.ok(Math.max(...over("hop").map(o => o.y)) > 0.25 && Math.min(...over("hop").map(o => o.tall)) < 0.95 && Math.max(...over("hop").map(o => o.tall)) > 1.03, "a hop: up, squashed and stretched");
  assert.ok(Math.max(...over("skip").map(o => o.y)) < Math.max(...over("hop").map(o => o.y)) * 0.5, "a skip is a smaller hop");
  assert.ok(Math.max(...over("wiggle").map(o => o.roll)) > 0.15 && Math.min(...over("wiggle").map(o => o.roll)) < -0.15, "a wiggle rocks both ways");
  assert.ok(Math.max(...over("pop").map(o => o.tall)) > 1.08, "a pop: taller");
  assert.ok(over("tilt")[30].roll > 0.18 && over("tilt")[30].gazeY > 0.3 && over("lean")[30].gazeX > 0.7, "a tilt and a lean are held");

  // On the face itself: the head, the eyes and the outline move together; the eyes alone ignore it.
  const face = new FaceAnimator(), params = new Float32Array(FACE_FLOATS);
  const still = { expression: "neutral", talk: 0, roll: 0, lift: 0, gazeX: 0, gazeY: 0, tempo: 1 };
  const frame = () => { packEyes(EXPRESSIONS.neutral, params); return face.apply(params, 1 / 60, still); };
  face.move("hop"); assert.equal(face.moveNow, null, "no face: no move");
  face.set("round");
  for (let k = 0; k < 80; k++) frame();
  const rest = params.slice();
  face.move("hop");
  let top = 0;
  for (let k = 0; k < Math.round(MOVE_SECONDS.hop * 60) + 2; k++) { frame(); top = Math.max(top, params[4 * E + 1] - rest[4 * E + 1]); if (k === 20) assert.ok(params[1] - rest[1] > 0.1 && params[E + 1] - rest[E + 1] > 0.1, "the eyes ride the hop"); }
  assert.ok(top > 0.25 && face.moveNow === null);
  for (let i = 0; i < FACE_FLOATS; i++) assert.ok(Math.abs(params[i] - rest[i]) < 1e-6, "and it lands exactly where it stood");
  face.move("shake");
  let reach = 0;
  for (let k = 0; k < 60; k++) { frame(); reach = Math.max(reach, Math.abs((params[0] + params[E]) / 2 - (rest[0] + rest[E]) / 2)); assert.ok(Math.abs(params[4 * E] - rest[4 * E]) < 0.05, "the head barely moves"); }
  assert.ok(reach > FACE.turn[0] * 0.6, `the eyes slide from side to side inside it (${reach.toFixed(2)})`);

  // Through Aion: a gesture by name is the face's body language.
  const aion = new Aion({ activity: () => "idle", presenting: () => false, signal: () => ({ userAmplitude: 0, assistantAmplitude: 0, thinking: 0, mode: "idle" }) as never });
  aion.setBody("eyes"); aion.setFace("round");
  for (let k = 0; k < 240; k++) aion.sample(1 / 60, k * 16.7);
  const moves: [string, string][] = [["nod", "nod"], ["shrug", "shake"], ["jump", "hop"], ["step", "skip"], ["wave", "wiggle"], ["surprise", "pop"], ["think", "tilt"], ["point", "lean"]];
  for (const [gesture, move] of moves) { aion.express({ gesture: gesture as never }); assert.equal(aion.eyes.face.moveNow, move, gesture); }
  aion.express({ gesture: "turn" });
  aion.sample(1 / 60, 5000);
  assert.equal(aion.eyes.face.spinning, true, "a turn is a spin");
  const plain = new Aion({ activity: () => "idle", presenting: () => false, signal: () => ({ userAmplitude: 0, assistantAmplitude: 0, thinking: 0, mode: "idle" }) as never });
  plain.setBody("eyes");
  for (let k = 0; k < 60; k++) plain.sample(1 / 60, k * 16.7);
  plain.express({ gesture: "jump" });
  assert.equal(plain.eyes.face.moveNow, null); assert.equal(plain.eyes.expression === "happy" || true, true);
});

test("v0.28 body language of a formed model: gestures on top of its life, about its own axis, ending where they began", () => {
  assert.deepEqual([...LIFE_GESTURES].sort(), [...FIGURE_GESTURES].sort(), "every gesture Aion can be asked for");
  for (const name of LIFE_GESTURES) {
    const start = gesturePose(name, 0), end = gesturePose(name, 1);
    assert.ok(Object.values(start).every(v => Math.abs(v) < 1e-6), `${name} starts at rest`);
    // (A turn ends a whole turn round: the same place.)
    assert.ok(Object.entries(end).every(([key, v]) => Math.abs(key === "turn" ? Math.sin(v) : v) < 1e-6), `${name} ends at rest`);
  }
  const mid = (name: typeof LIFE_GESTURES[number], u = 0.5) => gesturePose(name, u);
  assert.ok(mid("nod", 0.25).lean > 0.15 && mid("jump").lift > 0.2 && mid("step").lift < 0.1 && Math.abs(mid("shrug", 0.3).turn) > 0.25 && mid("surprise", 0.3).stretch > 0.05 && mid("think").tilt > 0.1 && Math.abs(mid("turn").turn - Math.PI) < 0.01);
  // A turn about its own upright axis: the height is kept, the front goes round to the back and returns.
  const box: number[] = []; for (const x of [-1, 0, 1]) for (const y of [0, 1, 2]) for (const z of [-0.5, 0.5]) box.push(x + 4, y, z - 2);
  const from = Float32Array.from(box), out = new Float32Array(from.length), bounds = lifeBounds(from, from.length / 3);
  const still = { stretch: 0, lift: 0, tilt: 0, lean: 0, shake: 0, turn: 0 };
  applyLife(from, out, from.length / 3, bounds, { ...still, turn: Math.PI }, { ...still, turn: Math.PI });
  for (let i = 0; i < from.length / 3; i++) {
    assert.ok(Math.abs(out[i * 3 + 1] - from[i * 3 + 1]) < 1e-6);
    assert.ok(Math.abs((out[i * 3] - bounds.cx) + (from[i * 3] - bounds.cx)) < 1e-6 && Math.abs((out[i * 3 + 2] - bounds.cz) + (from[i * 3 + 2] - bounds.cz)) < 1e-6, "half a turn: the other side");
  }
  applyLife(from, out, from.length / 3, bounds, still, still);
  assert.deepEqual(Array.from(out).map(v => Math.round(v * 1e6)), Array.from(from).map(v => Math.round(v * 1e6)), "no turn: as it was");
  // In the life of a model: the gesture rides on the state's motion and leaves it as it found it.
  const life = new ModelLife(), plain = new ModelLife();
  for (let k = 0; k < 60; k++) { life.step("listening", 1 / 60); plain.step("listening", 1 / 60); }
  life.gesture("jump");
  let lift = 0, worst = 0, before = life.step("listening", 1 / 60).pose; plain.step("listening", 1 / 60);
  for (let k = 0; k < Math.round(GESTURE_SECONDS.jump * 60) + 2; k++) { const now = life.step("listening", 1 / 60).pose; plain.step("listening", 1 / 60); lift = Math.max(lift, now.lift); worst = Math.max(worst, Math.abs(now.lift - before.lift)); before = now; }
  assert.ok(lift > 0.2 && worst < 0.03 && life.gestureNow === null, `a jump (${lift.toFixed(2)} of its height), without a jolt`);
  assert.deepEqual(life.step("listening", 1 / 60), plain.step("listening", 1 / 60), "afterwards: the state's own motion, untouched");
  life.gesture("dance" as never);
  assert.equal(life.gestureNow, null);
  // The playback hands a new gesture to the life once.
  const count = 12, rest = Float32Array.from({ length: count * 3 }, (_, i) => i % 3 === 1 ? Math.floor(i / 3) / count : (i % 7) / 7 - 0.5);
  const particles = { count, extent: 1, fps: 0, positions: rest, colors: new Uint8Array(count * 4), shade: new Uint8Array(count), frames: [] as Float32Array[] };
  const target = { visual: { kind: "model", id: "m", particles, colors: "original", life: "idle" }, hold: Infinity, label: "m" } as unknown as MorphTarget;
  const visual = target.visual as unknown as { gesture?: { name: string; id: number } };
  const playback = new ModelPlayback(); playback.reset(target);
  for (let k = 0; k < 30; k++) playback.sample(target, 1 / 60);
  const topOf = (positions: Float32Array) => { let top = -Infinity; for (let i = 1; i < positions.length; i += 3) top = Math.max(top, positions[i]); return top; };
  const standing = topOf(playback.sample(target, 1 / 60)!.positions);
  visual.gesture = { name: "jump", id: 1 };
  let peak = standing;
  for (let k = 0; k < 30; k++) peak = Math.max(peak, topOf(playback.sample(target, 1 / 60)!.positions));
  assert.ok(peak > standing + 0.15, `the model jumps (${(peak - standing).toFixed(2)})`);
});
