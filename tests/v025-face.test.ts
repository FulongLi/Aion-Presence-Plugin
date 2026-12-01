import { test } from "node:test";
import assert from "node:assert/strict";
import { Aion } from "../src/core/aion";
import { EXPRESSIONS, EyesAnimator, packEyes } from "../src/core/eyes/expression";
import { FACE, FACE_SHAPES, FaceAnimator, HEADS, MOUTHS, type FaceShape } from "../src/core/eyes/face";
import { createEyesLayout, EYE_KINDS, EYE_PARAMS, eyesPoint, FACE_FLOATS, FACE_ROLES, FACE_SHARES, FACE_SLOTS, HEAD_RING } from "../src/core/eyes/layout";
import { PresenceStore } from "../src/core/store";
import { hubCommandSchema } from "../src/host/hub/protocol";
import type { AionState } from "../src/core/state";
import { connectAion } from "./helpers";

/**
 * v0.25: a face around the eyes — a head outline and a mouth drawn by the eyes' own grains with the eyes' own formula.
 * With no face the eyes are exactly what they were.
 */
const E = EYE_PARAMS;
const LAYOUT = createEyesLayout(60000);
const roleOf = (i: number) => (Math.floor(Math.round(LAYOUT.bind[i * 4]) / 8) % 8) >> 1;
const kindOf = (i: number) => Math.round(LAYOUT.bind[i * 4]) % 8;
/** An animator run for `seconds` at 60 fps in one state, with its face. */
function run(eyes: EyesAnimator, seconds: number, state: AionState = "idle", from = 0, each?: (params: Float32Array, t: number) => void) {
  let params: Float32Array = eyes.params;
  for (let k = 0; k < Math.round(seconds * 60); k++) { params = eyes.sample(1 / 60, state, from + k / 60); each?.(params, from + k / 60); }
  return params;
}
/** (v0.28: a face has no mouth unless it is asked for; these tests are of the face with one.) */
const faced = (shape: FaceShape, seconds = 3) => { const eyes = new EyesAnimator(); eyes.face.hasMouth = true; eyes.face.set(shape); return { eyes, params: run(eyes, seconds) }; };
/** The points a role draws (edge grains only when `edge`), as [x, y]. */
function drawn(params: Float32Array, role: number, edge?: boolean) {
  const out: [number, number][] = [];
  for (let i = 0; i < LAYOUT.count; i++) {
    if (roleOf(i) !== role || (edge !== undefined && (kindOf(i) === EYE_KINDS.edge) !== edge)) continue;
    const { position } = eyesPoint(LAYOUT, i, params, 0);
    out.push([position[0], position[1]]);
  }
  return out;
}
const box = (points: [number, number][]) => {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
};

test("v0.25 roles: with no face every grain draws its home eye, exactly as the two eyes alone", () => {
  assert.equal(FACE_SLOTS, 6);
  const counts = { edge: [0, 0, 0], fill: [0, 0, 0] };
  for (let i = 0; i < LAYOUT.count; i++) counts[kindOf(i) === EYE_KINDS.edge ? "edge" : "fill"][roleOf(i)]++;
  const fills = counts.fill.reduce((a, b) => a + b), edges = counts.edge.reduce((a, b) => a + b);
  assert.ok(Math.abs(counts.fill[FACE_ROLES.eye] / fills - FACE_SHARES.fill.eye) < 0.02 && Math.abs(counts.fill[FACE_ROLES.head] / fills - FACE_SHARES.fill.head) < 0.02, "the fill's shares");
  assert.ok(Math.abs(counts.edge[FACE_ROLES.eye] / edges - FACE_SHARES.edge.eye) < 0.02, "a third of the edge stays with the eyes");
  assert.ok(counts.edge[FACE_ROLES.head] / edges > 0.4 && counts.edge[FACE_ROLES.mouth] / edges > 0.05, `the head has most of the rest (${(counts.edge[FACE_ROLES.head] / edges).toFixed(2)})`);
  // The eyes keep the same share of their edge in every direction (so their outline stays even inside a face).
  const eyeShare = Array.from({ length: 8 }, () => [0, 0]);
  for (let i = 0; i < LAYOUT.count; i++) {
    if (kindOf(i) !== EYE_KINDS.edge) continue;
    const bin = Math.min(7, Math.floor(LAYOUT.bind[i * 4 + 1] / (Math.PI * 2) * 8));
    eyeShare[bin][1]++; if (roleOf(i) === FACE_ROLES.eye) eyeShare[bin][0]++;
  }
  for (const [mine, all] of eyeShare) assert.ok(Math.abs(mine / all - FACE_SHARES.edge.eye) < 0.05, `even in every direction (${(mine / all).toFixed(2)})`);

  // No face: the six-slot parameters of an animator and the two eyes alone place every grain identically.
  const eyes = new EyesAnimator();
  for (const state of ["idle", "thinking", "responding", "complete", "error"] as const) {
    const params = run(eyes, 0.7, state);
    assert.equal(params.length, FACE_FLOATS);
    for (let slot = 2; slot < FACE_SLOTS; slot++) assert.deepEqual(Array.from(params.subarray(slot * E, slot * E + E)), Array.from(params.subarray((slot % 2) * E, (slot % 2) * E + E)), "the other slots hold their home eye");
    const alone = params.slice(0, 2 * E);
    for (let i = 0; i < LAYOUT.count; i += 11) assert.deepEqual(eyesPoint(LAYOUT, i, params, 1.3).position, eyesPoint(LAYOUT, i, alone, 1.3).position);
  }
  // And two eyes packed on their own (as before v0.25) are still drawn by every grain.
  const packed = packEyes(EXPRESSIONS.neutral);
  assert.equal(packed.length, E * 2);
  for (let i = 0; i < LAYOUT.count; i += 97) assert.ok(eyesPoint(LAYOUT, i, packed).position.every(Number.isFinite));
});

test("v0.25 a round face: an even outline around two smaller eyes and a mouth", () => {
  const { eyes, params } = faced("round");
  assert.equal(eyes.face.level, 1);
  const head = drawn(params, FACE_ROLES.head, true), body = drawn(params, FACE_ROLES.head, false);
  const centreY = params[4 * E + 1];
  // The outline is a circle of the head's radius, a fine line (finer than the eye's edge would be at this size).
  const radii = head.map(([x, y]) => Math.hypot(x, y - centreY));
  const mean = radii.reduce((a, b) => a + b) / radii.length, spread = Math.sqrt(radii.reduce((a, r) => a + (r - mean) ** 2, 0) / radii.length);
  assert.ok(Math.abs(mean - HEADS.round.width) < 0.01 && spread < 0.006, `a circle, a fine line (radius ${mean.toFixed(3)} ± ${spread.toFixed(4)})`);
  // …and even all the way round: no direction has many more grains than another.
  const bins = new Array(12).fill(0);
  for (const [x, y] of head) bins[Math.min(11, Math.floor((Math.atan2(y - centreY, x) + Math.PI) / (Math.PI * 2) * 12))]++;
  assert.ok(Math.max(...bins) / Math.min(...bins) < 1.3, `an even outline (${Math.min(...bins)}…${Math.max(...bins)} grains a twelfth)`);
  // v0.29: the head is hollow — its other grains are gathered onto the outline (none inside it, lit or not).
  assert.ok(body.every(([x, y]) => Math.abs(Math.hypot(x, y - centreY) - HEADS.round.width) < HEAD_RING), "the head's fill is on its outline");
  for (let i = 0; i < LAYOUT.count; i += 7) if (roleOf(i) === FACE_ROLES.head) assert.ok(eyesPoint(LAYOUT, i, params, 0).tone > 0.3, "and lit");
  // The eyes: inside the head, above the mouth, smaller than on their own, still two.
  const alone = box(drawn(run(new EyesAnimator(), 3), FACE_ROLES.eye)), inside = box(drawn(params, FACE_ROLES.eye));
  assert.ok(inside.width < alone.width * 0.7 && inside.height < alone.height * 0.6, "smaller eyes");
  const mouth = box(drawn(params, FACE_ROLES.mouth));
  assert.ok(mouth.maxY < inside.minY - 0.1 && Math.abs(mouth.cx) < 0.05 && mouth.minY > centreY - 0.8, "the mouth below the eyes, in the middle");
  for (const [x, y] of [...drawn(params, FACE_ROLES.eye), ...drawn(params, FACE_ROLES.mouth)]) assert.ok(Math.hypot(x, y - centreY) < 0.8, "features well inside the head");
});

test("v0.25 head shapes: round, square, egg, pill and diamond are different outlines, and one morphs into another", () => {
  const outline = (shape: FaceShape) => {
    const { params } = faced(shape);
    const points = drawn(params, FACE_ROLES.head, true), cy = params[4 * E + 1];
    const b = box(points);
    // The reach toward a diagonal, relative to a circle through the sides; and the width near the top and the bottom.
    const diagonal = points.filter(([x, y]) => Math.abs(Math.abs(Math.atan2((y - cy) / (b.height / 2), x / (b.width / 2))) - Math.PI / 4) < 0.08 && y > cy).map(([x, y]) => Math.hypot(x / (b.width / 2), (y - cy) / (b.height / 2)));
    const widthAt = (share: number) => { const band = points.filter(([, y]) => Math.abs((y - cy) / (b.height / 2) - share) < 0.06).map(p => Math.abs(p[0])); return Math.max(...band) * 2; };
    return { width: b.width, height: b.height, diagonal: diagonal.reduce((a, c) => a + c, 0) / diagonal.length, top: widthAt(0.6), bottom: widthAt(-0.6) };
  };
  const o = Object.fromEntries(FACE_SHAPES.map(shape => [shape, outline(shape)])) as Record<FaceShape, ReturnType<typeof outline>>;
  assert.ok(Math.abs(o.round.width - o.round.height) < 0.03 && Math.abs(o.round.diagonal - 1) < 0.02, "round: a circle");
  assert.ok(o.square.diagonal > 1.15, `square: corners (${o.square.diagonal.toFixed(2)})`);
  assert.ok(o.diamond.diagonal < 0.93, `diamond: drawn in at the diagonals (${o.diamond.diagonal.toFixed(2)})`);
  assert.ok(o.pill.width > o.pill.height * 1.5, "pill: wide");
  assert.ok(o.egg.height > o.egg.width && o.egg.top < o.egg.bottom * 0.85, `egg: taller, narrower above (${o.egg.top.toFixed(2)} vs ${o.egg.bottom.toFixed(2)})`);
  assert.ok(Math.abs(o.round.top - o.round.bottom) < 0.05, "the others are the same above and below");
  // One shape morphs into another: no grain jumps.
  const { eyes } = faced("round");
  eyes.face.set("pill");
  let before = eyes.params.slice(), worst = 0;
  run(eyes, 2.5, "idle", 3, params => {
    for (let i = 0; i < LAYOUT.count; i += 301) { const a = eyesPoint(LAYOUT, i, before, 0).position, b = eyesPoint(LAYOUT, i, params, 0).position; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    before = params.slice();
  });
  assert.ok(worst < 0.05, `a morph (${worst.toFixed(3)} a frame at most)`);
  assert.ok(Math.abs(eyes.params[4 * E + 2] - HEADS.pill.width) < 0.02 && Math.abs(eyes.params[4 * E + 3] - HEADS.pill.height) < 0.02, "and it arrives");
});

test("v0.25 the mouth: it wears the eyes' expression, and speaks while Aion answers", () => {
  assert.deepEqual(Object.keys(MOUTHS).sort(), Object.keys(EXPRESSIONS).sort(), "a mouth for every expression");
  const worn = (expression: keyof typeof EXPRESSIONS) => {
    const { eyes } = faced("round", 2);
    eyes.express(expression, 30);
    const params = run(eyes, expression === "sleepy" ? 6 : 2.5, "idle", 2);
    const points = drawn(params, FACE_ROLES.mouth), b = box(points);
    const middle = points.filter(([x]) => Math.abs(x - b.cx) < b.width * 0.12).map(p => p[1]), ends = points.filter(([x]) => Math.abs(x - b.cx) > b.width * 0.4).map(p => p[1]);
    const mean = (v: number[]) => v.reduce((a, c) => a + c, 0) / v.length;
    return { ...b, curve: mean(middle) - mean(ends), tilt: params[2 * E + 10], topFlat: Math.max(...middle) - Math.max(...ends) };
  };
  const neutral = worn("neutral"), happy = worn("happy"), surprised = worn("surprised"), concerned = worn("concerned"), confused = worn("confused"), thinking = worn("thinking");
  assert.ok(neutral.curve < -0.012 && neutral.height < 0.12, `neutral: a closed smile, its middle lower than its ends (${neutral.curve.toFixed(3)})`);
  assert.ok(concerned.curve > 0.012, `concerned: a frown (${concerned.curve.toFixed(3)})`);
  assert.ok(happy.width > neutral.width * 1.25 && happy.height > neutral.height * 1.5 && happy.topFlat < 0.03, "happy: a wide open smile with a flat top");
  assert.ok(surprised.height > surprised.width * 1.2 && surprised.height > neutral.height * 2, "surprised: an O");
  assert.ok(confused.tilt < -0.15, "confused: slanted");
  assert.ok(thinking.cx > 0.04 && thinking.width < neutral.width * 0.7, "thinking: pursed, to one side");

  // Speaking: the mouth opens and closes with the answer, never a loop; quiet again when it ends. (Kept within the
  // first six seconds of the face: after that an idle face does small things by itself — v0.26.)
  const { eyes } = faced("round", 1.15);
  const heights: number[] = [];
  run(eyes, 4, "responding", 0, params => heights.push(params[2 * E + 3]));
  const rest = FACE.mouth * MOUTHS.neutral.height;
  const opens = heights.filter((h, k) => k > 0 && k < heights.length - 1 && h > heights[k - 1] && h >= heights[k + 1] && h > rest * 3);
  assert.ok(Math.max(...heights) > rest * 5 && Math.min(...heights.slice(30)) < rest * 2.2, `it opens (${(Math.max(...heights) / rest).toFixed(1)}×) and closes (${(Math.min(...heights.slice(30)) / rest).toFixed(1)}×)`);
  assert.ok(opens.length >= 6 && opens.length <= 20, `in syllables (${opens.length} in four seconds)`);
  assert.ok(new Set(opens.map(h => h.toFixed(3))).size > opens.length / 2, "of different sizes: not a loop");
  const quiet: number[] = [];
  run(eyes, 0.8, "idle", 0, params => quiet.push(params[2 * E + 3]));
  assert.ok(Math.max(...quiet.slice(30)) < rest * 1.3, "and it is quiet when the answer ends");
  // With the host's real loudness, the mouth follows it.
  const loud = new EyesAnimator(); loud.face.hasMouth = true; loud.face.set("round"); run(loud, 2);
  for (let k = 0; k < 40; k++) loud.sample(1 / 60, "speaking", k / 60, { amplitude: 0.6 });
  const open = loud.params[2 * E + 3];
  for (let k = 0; k < 40; k++) loud.sample(1 / 60, "speaking", (40 + k) / 60, { amplitude: 0.03 });
  assert.ok(open > rest * 4 && loud.params[2 * E + 3] < open * 0.5, "the host's voice opens it");
});

test("v0.25 the face grows out of the eyes and returns into them, without a jump; the eyes are then what they were", () => {
  // The face alone, around eyes that hold still (a blink is quick by design; it is not what is measured here).
  const face = new FaceAnimator(), params = new Float32Array(FACE_FLOATS);
  const still = { expression: "neutral", talk: 0, roll: 0, lift: 0, gazeX: 0, gazeY: 0, tempo: 1 };
  let before: Float32Array | null = null, worst = 0;
  const frames = (seconds: number) => {
    for (let k = 0; k < Math.round(seconds * 60); k++) {
      packEyes(EXPRESSIONS.neutral, params); face.apply(params, 1 / 60, still);
      if (before) for (let i = 0; i < LAYOUT.count; i += 151) { const a = eyesPoint(LAYOUT, i, before, 0).position, b = eyesPoint(LAYOUT, i, params, 0).position; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); }
      before = params.slice();
    }
  };
  frames(0.2); face.set("egg"); frames(FACE.seconds + 0.4);
  assert.equal(face.level, 1);
  face.set(null); frames(FACE.seconds + 0.2);
  assert.equal(face.level, 0);
  // (v0.29: the head's fill travels on to the outline, a little further than into the head.)
  assert.ok(worst > 0.01 && worst < 0.06, `the grains travel, none jumps (${worst.toFixed(3)} a frame at most)`);

  const eyes = new EyesAnimator(), plain = new EyesAnimator();
  run(eyes, 1); run(plain, 1);
  eyes.face.set("egg");
  run(eyes, FACE.seconds + 0.4, "idle", 1); run(plain, FACE.seconds + 0.4, "idle", 1);
  assert.equal(eyes.face.level, 1);
  eyes.face.set(null);
  run(eyes, FACE.seconds + 0.2, "idle", 2.5); run(plain, FACE.seconds + 0.2, "idle", 2.5);
  assert.equal(eyes.face.level, 0);
  // The face never touched the eyes' own animation: blinks, gaze and springs are where they would have been.
  assert.deepEqual(Array.from(eyes.params), Array.from(plain.params));
  // An unknown shape is ignored.
  eyes.face.set("heart" as never);
  assert.equal(eyes.face.shape, null);
});

test("v0.25 set_body_form: a face comes with the eyes, is kept, and is taken off by name", async () => {
  // The store: the face is part of the body; undefined keeps it.
  const store = new PresenceStore();
  assert.equal(store.snapshot().face, null);
  assert.equal(store.setBody("eyes", "round"), true);
  assert.deepEqual([store.snapshot().body, store.snapshot().face], ["eyes", "round"]);
  assert.equal(store.setBody("eyes"), false, "the same body and face: nothing to do");
  assert.equal(store.setBody("eyes", "pill"), true);
  assert.equal(store.setBody("sphere"), true);
  assert.equal(store.snapshot().face, "pill", "kept while another body is worn");
  assert.equal(store.setBody("eyes", null), true);
  assert.equal(store.snapshot().face, null);
  // The hub's schema.
  assert.ok(hubCommandSchema.safeParse({ type: "body", body: "eyes", face: "diamond" }).success);
  assert.ok(hubCommandSchema.safeParse({ type: "body", body: "eyes", face: "none" }).success);
  assert.ok(!hubCommandSchema.safeParse({ type: "body", body: "eyes", face: "heart" }).success);
  // Aion: the surface hands the face to the eyes.
  const aion = new Aion({ activity: () => "idle", presenting: () => false, signal: () => ({}) as never });
  aion.setBody("eyes"); aion.setFace("square");
  assert.equal(aion.eyes.face.shape, "square");

  const client = await connectAion();
  try {
    const text = async (args: Record<string, unknown>) => { const r = await client.call("set_body_form", args) as { isError?: boolean; content: { text: string }[] }; return { error: Boolean(r.isError), text: r.content[0].text }; };
    const state = async () => { const s = await client.link.run(backend => backend.state()); return [s.body, s.face]; };
    const shown = await text({ body: "eyes", face: "round" });
    assert.ok(!shown.error && /Aion Eyes with a round face/.test(shown.text), shown.text);
    assert.deepEqual(await state(), ["eyes", "round"]);
    await text({ body: "eyes", face: "egg" });
    assert.deepEqual(await state(), ["eyes", "egg"]);
    await text({ body: "eyes" });
    assert.deepEqual(await state(), ["eyes", "egg"], "the eyes asked for again: the face stays");
    const refused = await text({ body: "figure", face: "round" });
    assert.ok(refused.error && /invalid-arguments/.test(refused.text), refused.text);
    const off = await text({ body: "eyes", face: "none" });
    assert.ok(!off.error && !/face/.test(off.text.split(".")[0]), off.text);
    assert.deepEqual(await state(), ["eyes", null]);
  } finally { await client.close(); }
});
