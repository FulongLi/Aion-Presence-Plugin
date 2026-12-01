import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPRESSIONS, EYE_EXPRESSIONS, EyesAnimator, LAUGH, packEyes, type EyeExpression } from "../src/core/eyes/expression";
import { FACE, FACE_SHAPES, FaceAnimator, HEADS, MOUTHS, type FaceShape } from "../src/core/eyes/face";
import { createEyesLayout, EYE_KINDS, EYE_PARAMS, eyesPoint, FACE_FLOATS, FACE_ROLES, FACE_WAVE } from "../src/core/eyes/layout";
import type { AionState } from "../src/core/state";
import { expressInput, setBodyFormInput } from "../src/host/schemas";
import { hubCommandSchema } from "../src/host/hub/protocol";

/**
 * v0.26: more of a face — five more expressions, heads with a wave (a blob, a flower, a star), small things an idle
 * face does by itself, a spin, and an answer to the pointer and to a touch.
 */
const E = EYE_PARAMS;
const LAYOUT = createEyesLayout(40000);
const roleOf = (i: number) => (Math.floor(Math.round(LAYOUT.bind[i * 4]) / 8) % 8) >> 1;
const kindOf = (i: number) => Math.round(LAYOUT.bind[i * 4]) % 8;
function run(eyes: EyesAnimator, seconds: number, state: AionState = "idle", from = 0, each?: (params: Float32Array, t: number) => void, inputs: Parameters<EyesAnimator["sample"]>[3] = {}) {
  let params: Float32Array = eyes.params;
  for (let k = 0; k < Math.round(seconds * 60); k++) { params = eyes.sample(1 / 60, state, from + k / 60, inputs); each?.(params, from + k / 60); }
  return params;
}
const outline = (params: Float32Array) => {
  const points: [number, number][] = [];
  for (let i = 0; i < LAYOUT.count; i++) if (roleOf(i) === FACE_ROLES.head && kindOf(i) === EYE_KINDS.edge) { const { position } = eyesPoint(LAYOUT, i, params, 0); points.push([position[0], position[1] - params[4 * E + 1]]); }
  return points;
};

test("v0.26 expressions: sad, angry, wink, focused and laughing — eyes and a mouth for each, reachable by name", () => {
  for (const name of ["sad", "angry", "wink", "focused", "laughing"] as const) {
    assert.ok(EYE_EXPRESSIONS.includes(name) && EXPRESSIONS[name] && MOUTHS[name], name);
    assert.ok(expressInput.safeParse({ expression: name }).success && hubCommandSchema.safeParse({ type: "express", expression: name }).success, `${name} through the tool and the hub`);
  }
  const p = (name: EyeExpression) => packEyes(EXPRESSIONS[name]);
  // Sad: the lids hang at the outer corners (the left eye's lid slopes down toward −u, its outer side), low and small.
  assert.ok(p("sad")[6] < -0.3 && p("sad")[E + 6] > 0.3 && p("sad")[3] < p("neutral")[3] * 0.7 && p("sad")[1] < p("neutral")[1] - 0.08, "sad");
  // Angry: the opposite slope — down at the inner corners.
  assert.ok(p("angry")[6] > 0.35 && p("angry")[E + 6] < -0.35, "angry");
  // A wink: one eye open, the other a thin arc.
  assert.ok(p("wink")[3] > p("neutral")[3] && p("wink")[E + 3] < p("neutral")[3] * 0.25 && p("wink")[E + 9] > 0.15, "wink");
  // Focused: cut from above and from below.
  assert.ok(p("focused")[4] > 0.2 && p("focused")[5] > 0.15 && p("focused")[E + 5] > 0.15, "focused");
  // Laughing: arcs, and the pair shakes for as long as it laughs.
  assert.ok(p("laughing")[3] < p("neutral")[3] * 0.25 && p("laughing")[9] > 0.1, "laughing: arcs");
  const eyes = new EyesAnimator();
  eyes.express("laughing", 10);
  const lifts: number[] = [];
  run(eyes, 3, "idle", 0, (params, t) => { if (t > 1.2) lifts.push(params[1]); });
  let turns = 0;
  for (let k = 2; k < lifts.length; k++) if ((lifts[k] - lifts[k - 1]) * (lifts[k - 1] - lifts[k - 2]) < 0) turns++;
  assert.ok(turns >= LAUGH.rate * 1.8 * 1.2 && Math.max(...lifts) - Math.min(...lifts) > 0.01, `it shakes (${turns} turns in 1.8 s)`);
  // The mouths: sad is a deeper frown than concerned; laughing opens wider than happy.
  assert.ok(MOUTHS.sad.bend > MOUTHS.concerned.bend && MOUTHS.laughing.height > MOUTHS.happy.height && MOUTHS.laughing.upper === 0.5);
});

test("v0.26 heads with a wave: a blob that never holds still, a flower of six, a star with a point up; the other heads are untouched", () => {
  assert.deepEqual([...FACE_SHAPES], ["round", "square", "egg", "pill", "diamond", "blob", "flower", "star"]);
  for (const shape of FACE_SHAPES) assert.ok(setBodyFormInput.safeParse({ body: "eyes", face: shape }).success && hubCommandSchema.safeParse({ type: "body", body: "eyes", face: shape }).success, shape);
  const worn = (shape: FaceShape, seconds = 3) => { const eyes = new EyesAnimator(); eyes.face.set(shape); return { eyes, params: run(eyes, seconds) }; };
  /** The outline's radius by direction (36 bins), and its bumps. */
  const profile = (params: Float32Array) => {
    const bins = Array.from({ length: 36 }, () => [0, 0]);
    for (const [x, y] of outline(params)) { const bin = Math.min(35, Math.floor((Math.atan2(y, x) + Math.PI) / (Math.PI * 2) * 36)); bins[bin][0] += Math.hypot(x, y); bins[bin][1]++; }
    const radii = bins.map(([sum, n]) => sum / n);
    let peaks = 0;
    for (let k = 0; k < 36; k++) if (radii[k] > radii[(k + 35) % 36] && radii[k] >= radii[(k + 1) % 36]) peaks++;
    return { radii, peaks, depth: (Math.max(...radii) - Math.min(...radii)) / (Math.max(...radii) + Math.min(...radii)) };
  };
  const star = profile(worn("star").params), flower = profile(worn("flower").params), round = profile(worn("round").params);
  assert.ok(star.peaks === 5 && Math.abs(star.depth - HEADS.star.wave) < 0.03, `star: five points (${star.peaks}), ${star.depth.toFixed(3)} deep`);
  assert.ok(flower.peaks === 6 && Math.abs(flower.depth - HEADS.flower.wave) < 0.02, `flower: six petals (${flower.peaks})`);
  assert.ok(round.depth < 0.01, "round: no wave");
  // The star's top is a point: straight up is its longest reach.
  const up = worn("star").params, top = outline(up).filter(([x]) => Math.abs(x) < 0.05).map(p => p[1]);
  assert.ok(Math.max(...top) > HEADS.star.height * (1 + HEADS.star.wave) - 0.03, "a point straight up");
  assert.equal(worn("round").params[FACE_WAVE + 1], 0);
  assert.equal(worn("pill").params.length, FACE_FLOATS);
  // The blob turns its bumps slowly: the same head, another outline a few seconds later.
  const blob = worn("blob", 2), early = profile(blob.params).radii, phase = blob.params[FACE_WAVE + 2];
  const later = run(blob.eyes, 2, "idle", 2);
  assert.ok(Math.abs(later[FACE_WAVE + 2] - phase - HEADS.blob.drift * 2) < 0.02 && profile(later).radii.some((r, k) => Math.abs(r - early[k]) > 0.03), "the blob drifts");
  // From a star to a flower nothing pops: the wave goes flat, the lobes change, it grows again.
  const { eyes } = worn("star");
  eyes.face.set("flower");
  let before = eyes.params.slice(), worst = 0, flat = false;
  run(eyes, 2.5, "idle", 3, params => {
    if (params[FACE_WAVE] === 6 && Math.abs(params[FACE_WAVE + 1]) < 0.004) flat = true;
    for (let i = 0; i < LAYOUT.count; i += 97) if (roleOf(i) === FACE_ROLES.head) { const a = eyesPoint(LAYOUT, i, before, 0).position, b = eyesPoint(LAYOUT, i, params, 0).position; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    before = params.slice();
  });
  assert.ok(flat && worst < 0.03 && eyes.params[FACE_WAVE] === 6 && Math.abs(eyes.params[FACE_WAVE + 1] - HEADS.flower.wave) < 0.005, `star → flower without a pop (${worst.toFixed(3)} a frame at most)`);
  // Parameters without the wave (the two eyes alone, or six slots) still draw: no wave.
  const six = worn("star").params.slice(0, FACE_WAVE);
  assert.ok(profile(six as Float32Array).depth < 0.01);
});

test("v0.26 a spin: the whole face turns once round and is upright again", () => {
  const face = new FaceAnimator(), params = new Float32Array(FACE_FLOATS);
  face.hasMouth = true;
  const still = { expression: "neutral", talk: 0, roll: 0, lift: 0, gazeX: 0, gazeY: 0, tempo: 1 };
  const frame = () => { packEyes(EXPRESSIONS.neutral, params); return face.apply(params, 1 / 60, still); };
  face.spin();
  assert.equal(face.spinning, false, "no face, no spin");
  face.set("egg");
  for (let k = 0; k < 80; k++) frame();
  const upright = params.slice();
  face.spin(1);
  assert.equal(face.spinning, true);
  const tilts: number[] = [];
  let worst = 0, before = params.slice();
  for (let k = 0; k < Math.ceil(FACE.spin * 60) + 2; k++) {
    frame(); tilts.push(params[4 * E + 10]);
    for (let i = 0; i < LAYOUT.count; i += 211) { const a = eyesPoint(LAYOUT, i, before, 0).position, b = eyesPoint(LAYOUT, i, params, 0).position; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    before = params.slice();
  }
  assert.ok(Math.max(...tilts) > Math.PI * 1.9 && tilts.every((t, k) => k === 0 || t >= tilts[k - 1] - 1e-9 || t === 0), "the head turns all the way round, one way");
  assert.equal(face.spinning, false);
  // (Quick: at its fastest a grain on the outline covers about a quarter of the head's radius a frame — a turn, not a jump.)
  assert.ok(worst > 0.1 && worst < 0.3, `turning, not jumping (${worst.toFixed(3)} a frame at most)`);
  for (let i = 0; i < FACE_FLOATS; i++) assert.ok(Math.abs(params[i] - upright[i]) < 1e-6, "upright again, exactly");
  // Half-way round, the eyes are below the mouth: everything turned together about the head's centre.
  face.spin(-1);
  for (let k = 0; k < Math.round(FACE.spin * 30); k++) frame();
  assert.ok(params[1] < params[2 * E + 1], "upside down half-way");
});

test("v0.26 an idle face does small things by itself — and only an idle face, never the eyes alone", () => {
  const watch = (eyes: EyesAnimator, seconds: number, state: AionState = "idle", inputs: Parameters<EyesAnimator["sample"]>[3] = {}) => {
    const worn = new Set<string>(); let spins = 0, was = false, glances = 0, last = 0;
    // (The time in the state stays under two minutes, so a long watch is not a face falling asleep.)
    for (let k = 0; k < Math.round(seconds * 60); k++) {
      const params = eyes.sample(1 / 60, state, (k / 60) % 90, inputs);
      worn.add(eyes.expression);
      if (eyes.face.spinning && !was) spins++;
      was = eyes.face.spinning;
      const gaze = params[0] + params[E]; if (Math.abs(gaze - last) > 0.08) glances++; last = gaze;
    }
    return { worn, spins, glances };
  };
  const faced = new EyesAnimator(); faced.face.set("round");
  const first = watch(faced, 5.5);
  assert.deepEqual([...first.worn], ["neutral"], "nothing in its first seconds");
  const minutes = watch(faced, 240);
  assert.ok(minutes.worn.size >= 5 && ["curious", "happy", "wink"].every(name => minutes.worn.has(name)) && !minutes.worn.has("laughing") && !minutes.worn.has("sad"), `a few different things (${[...minutes.worn].join(", ")})`);
  assert.ok(minutes.spins >= 1 && minutes.spins <= 6, `now and then a spin (${minutes.spins} in four minutes)`);
  // …at a calm pace: most of the time it is simply itself.
  const calm = new EyesAnimator(); calm.face.set("round");
  let neutral = 0, frames = 0;
  run(calm, 100, "idle", 0, () => { frames++; if (calm.expression === "neutral") neutral++; });
  assert.ok(neutral / frames > 0.8 && neutral / frames < 0.97, `neutral ${(neutral / frames * 100).toFixed(0)} % of the time`);
  // Not while Aion works or answers, not with reduced motion, and never without a face.
  for (const state of ["thinking", "responding", "working"] as const) { const eyes = new EyesAnimator(); eyes.face.set("round"); const seen = watch(eyes, 40, state); assert.ok(seen.worn.size === 1 && seen.spins === 0, `${state}: ${[...seen.worn].join(", ")}`); }
  const reduced = new EyesAnimator(); reduced.face.set("round");
  assert.deepEqual([...watch(reduced, 60, "idle", { calm: true }).worn], ["neutral"], "reduced motion: none");
  const alone = new EyesAnimator();
  assert.deepEqual([...watch(alone, 60).worn], ["neutral"], "the eyes alone are as they were");
  // An expression asked for comes first.
  const asked = new EyesAnimator(); asked.face.set("round"); asked.express("sad", 30);
  assert.deepEqual([...watch(asked, 25).worn].filter(name => name !== "neutral"), ["sad"]);
});

test("v0.26 a touch: pleased at once, laughing at the third; the eyes and the mouth follow where it looks", () => {
  const eyes = new EyesAnimator(); eyes.face.set("round");
  run(eyes, 2, "thinking");
  eyes.pet();
  run(eyes, 0.3, "thinking", 2);
  assert.equal(eyes.expression, "happy", "answered even while it thinks");
  run(eyes, 1.5, "thinking", 2.3);
  assert.equal(eyes.expression, "thinking", "and back to what it was doing");
  eyes.pet(); run(eyes, 0.3, "thinking", 4); eyes.pet(); run(eyes, 0.3, "thinking", 4.3); eyes.pet();
  run(eyes, 0.4, "thinking", 4.6);
  assert.equal(eyes.expression, "laughing", "three touches in a row");
  run(eyes, 2.4, "thinking", 5);
  assert.equal(eyes.expression, "thinking");
  // A touch means nothing to the eyes alone.
  const alone = new EyesAnimator(); run(alone, 1); alone.pet(); run(alone, 0.3, "idle", 1);
  assert.equal(alone.expression, "neutral");
  // Looking: the features slide inside the head toward what is looked at; the head itself barely moves.
  const looking = (look: [number, number] | null) => { const a = new EyesAnimator(); a.face.hasMouth = true; a.face.set("round"); return run(a, 3, "listening", 0, undefined, { look }).slice(); };
  const ahead = looking([0, 0]), right = looking([1, 0]), up = looking([0, 1]);
  const middle = (p: Float32Array) => [(p[0] + p[E]) / 2, (p[1] + p[E + 1]) / 2];
  assert.ok(middle(right)[0] - middle(ahead)[0] > FACE.turn[0] * 0.8 && right[2 * E] - ahead[2 * E] > FACE.turn[0] * 0.8, "to the right: eyes and mouth");
  assert.ok(middle(up)[1] - middle(ahead)[1] > FACE.turn[1] * 0.8 && up[2 * E + 1] - ahead[2 * E + 1] > FACE.turn[1] * 0.8, "up: eyes and mouth");
  assert.ok(Math.abs(right[4 * E] - ahead[4 * E]) < 0.03 && Math.abs(up[4 * E + 1] - ahead[4 * E + 1]) < 0.03, "the head stays");
  for (let i = 0; i < LAYOUT.count; i += 53) if (roleOf(i) !== FACE_ROLES.head) { const { position } = eyesPoint(LAYOUT, i, right, 0); assert.ok(Math.hypot(position[0], position[1] - right[4 * E + 1]) < 0.9, "still inside the head"); }
});
