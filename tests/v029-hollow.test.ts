import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPRESSIONS, EyesAnimator, packEyes } from "../src/core/eyes/expression";
import { FACE, FACE_SHAPES, FaceAnimator, HEADS } from "../src/core/eyes/face";
import { createEyesLayout, EYE_KINDS, EYE_PARAMS, eyesPoint, FACE_FLOATS, FACE_ROLES, FACE_WAVE, HEAD_RING } from "../src/core/eyes/layout";

/**
 * v0.29: a hollow head. The owner saw, on a real GPU, that the face's fill had not gone away with v0.28 — the WebGPU
 * renderer draws an unlit grain as a dark disc, so the "removed" fill was a black layer in front of the eyes. Now no
 * grain is inside the head at all: its fill is gathered onto the outline, and everything else is in the eyes.
 */
const E = EYE_PARAMS;
const LAYOUT = createEyesLayout(40000);
const roleOf = (i: number) => (Math.floor(Math.round(LAYOUT.bind[i * 4]) / 8) % 8) >> 1;
const kindOf = (i: number) => Math.round(LAYOUT.bind[i * 4]) % 8;
const worn = (shape: (typeof FACE_SHAPES)[number], seconds = 3) => {
  const eyes = new EyesAnimator(); eyes.face.set(shape);
  let params: Float32Array = eyes.params;
  for (let k = 0; k < Math.round(seconds * 60); k++) params = eyes.sample(1 / 60, "listening", k / 60);
  return params.slice();
};

test("v0.29 every grain of a face is on its outline or in an eye: nothing inside the head, lit or unlit", () => {
  for (const shape of FACE_SHAPES) {
    const params = worn(shape), head = HEADS[shape];
    assert.equal(params[FACE_WAVE + 3], 1, `${shape}: hollow`);
    const cx = params[4 * E], cy = params[4 * E + 1], hw = params[4 * E + 2], hh = params[4 * E + 3], n = params[4 * E + 8], taper = params[4 * E + 15], tilt = params[4 * E + 10];
    const boxes = [0, 1].map(eye => ({ x: params[eye * E], y: params[eye * E + 1], w: params[eye * E + 2] * 1.15, h: params[eye * E + 3] * 1.15 }));
    const counts = { outline: 0, eyes: 0 };
    for (let i = 0; i < LAYOUT.count; i++) {
      const { position: [x, y, z], tone } = eyesPoint(LAYOUT, i, params, 0.7);
      assert.ok(tone > 0.3, `${shape}: no unlit grain (a dark disc on a GPU)`);
      if (roleOf(i) !== FACE_ROLES.head) { assert.ok(boxes.some(b => Math.abs(x - b.x) <= b.w && Math.abs(y - b.y) <= b.h), `${shape}: every other grain is in an eye`); counts.eyes++; continue; }
      // Where the outline is in this grain's direction: back into the head's own frame, without its wave.
      const phi = LAYOUT.bind[i * 4 + 1], wave = 1 + params[FACE_WAVE + 1] * Math.cos(params[FACE_WAVE] * phi + params[FACE_WAVE + 2]);
      const dx = x - cx, dy = y - cy, c = Math.cos(-tilt), s = Math.sin(-tilt);
      const lx = (dx * c - dy * s) / wave, ly = (dx * s + dy * c) / wave;
      const v = ly / hh, u = lx / (hw * (1 + taper * v));
      const rho = Math.pow(Math.pow(Math.abs(u), n) + Math.pow(Math.abs(v), n), 1 / n);
      assert.ok(Math.abs(rho - 1) < HEAD_RING, `${shape}: a head grain is on the outline (${rho.toFixed(3)}), ${kindOf(i) === EYE_KINDS.edge ? "edge" : "fill"}`);
      assert.ok(Math.abs(z) < 0.03, "and flat: the eyes are in front of nothing");
      counts.outline++;
    }
    assert.ok(counts.outline > LAYOUT.count * 0.35 && counts.eyes > LAYOUT.count * 0.4, `${shape}: ${JSON.stringify(counts)}`);
    assert.ok(Math.abs(hw - head.width) < 0.03 && Math.abs(hh - head.height) < 0.03);
  }
});

test("v0.29 the head hollows as the face forms and fills again as it leaves; the eyes alone are untouched", () => {
  const face = new FaceAnimator(), params = new Float32Array(FACE_FLOATS);
  const still = { expression: "neutral", talk: 0, roll: 0, lift: 0, gazeX: 0, gazeY: 0, tempo: 1 };
  const frame = () => { packEyes(EXPRESSIONS.neutral, params); return face.apply(params, 1 / 60, still); };
  frame();
  assert.equal(params[FACE_WAVE + 3], 0, "no face: nothing is hollow");
  const alone = packEyes(EXPRESSIONS.neutral);
  for (let i = 0; i < LAYOUT.count; i += 13) assert.deepEqual(eyesPoint(LAYOUT, i, params, 1).position, eyesPoint(LAYOUT, i, alone, 1).position, "the eyes alone, exactly as ever");
  face.set("round");
  const levels: number[] = [];
  let before = params.slice(), worst = 0;
  const track = () => {
    frame(); levels.push(params[FACE_WAVE + 3]);
    for (let i = 0; i < LAYOUT.count; i += 173) { const a = eyesPoint(LAYOUT, i, before, 0).position, b = eyesPoint(LAYOUT, i, params, 0).position; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    before = params.slice();
  };
  for (let k = 0; k < Math.round((FACE.seconds + 0.3) * 60); k++) track();
  assert.ok(levels.every((v, k) => k === 0 || v >= levels[k - 1]) && levels[levels.length - 1] === 1, "it hollows as it grows");
  face.set(null);
  for (let k = 0; k < Math.round((FACE.seconds + 0.2) * 60); k++) track();
  assert.equal(params[FACE_WAVE + 3], 0);
  assert.ok(worst < 0.06, `the grains travel, none jumps (${worst.toFixed(3)} a frame at most)`);
  // Parameters without the last vec4 (six slots only): the head is filled, as a buffer of v0.25 would be.
  const six = worn("round").slice(0, FACE_WAVE);
  let insideHead = 0;
  for (let i = 0; i < LAYOUT.count; i += 7) if (roleOf(i) === FACE_ROLES.head && kindOf(i) !== EYE_KINDS.edge && Math.hypot(...eyesPoint(LAYOUT, i, six, 0).position.slice(0, 2) as [number, number]) < 0.8) insideHead++;
  assert.ok(insideHead > 100);
});
