import { EYE_GEOMETRY, EYE_PARAMS, FACE_FLOATS, FACE_WAVE } from "./layout";
import { Spring } from "./spring";

/**
 * A face around Aion's eyes (v0.25): a head outline and a mouth, drawn by the same grains with the same formula as the
 * eyes — a superellipse with lids, an arc, a tilt and now a taper — so a face is two more shapes, not another body.
 * The head has a few simple shapes (round, a rounded square, an egg, a pill, a rounded diamond) and the mouth follows
 * the expression the eyes wear, and opens and closes while Aion answers. With no face the eyes are exactly what they
 * were: the mouth's and the head's grains draw their home eye.
 *
 * Everything moves through springs, as the eyes do: a change of head shape is a morph, the face grows out of the eyes
 * and returns into them (`FACE.seconds`).
 */
export const FACE_SHAPES = ["round", "square", "egg", "pill", "diamond", "blob", "flower", "star"] as const;
export type FaceShape = typeof FACE_SHAPES[number];
export const isFaceShape = (value: unknown): value is FaceShape => typeof value === "string" && (FACE_SHAPES as readonly string[]).includes(value);

/**
 * A head: half width and half height (world units), the superellipse exponent, the taper (negative: narrower above),
 * and (v0.26) a wave around it — `lobes` bumps of `wave` (a share of its radius), the first at `phase`, turning by
 * `drift` radians a second (a blob is never still).
 */
export interface HeadShape { width: number; height: number; round: number; taper: number; lobes: number; wave: number; phase: number; drift: number }
const head = (shape: Partial<HeadShape>): HeadShape => ({ width: 1, height: 1, round: 2, taper: 0, lobes: 0, wave: 0, phase: 0, drift: 0, ...shape });
export const HEADS: Record<FaceShape, HeadShape> = {
  round: head({}),
  square: head({ width: 0.98, height: 0.92, round: 4.4 }),
  egg: head({ width: 0.88, height: 1.05, round: 2.15, taper: -0.2 }),
  pill: head({ width: 1.24, height: 0.76, round: 3.4 }),
  diamond: head({ width: 1.08, height: 1.08, round: 1.62 }),
  // A soft three-lobed shape that slowly turns its bumps: never quite the same outline twice.
  blob: head({ width: 0.98, height: 0.96, lobes: 3, wave: 0.075, phase: 0.6, drift: 0.5 }),
  // Six petals.
  flower: head({ width: 0.97, height: 0.97, lobes: 6, wave: 0.07, phase: 0 }),
  // Five soft points, one straight up.
  star: head({ width: 0.95, height: 0.95, lobes: 5, wave: 0.15, phase: -Math.PI / 2 }),
};

export const FACE = {
  /** Seconds for the face to grow out of the eyes, or to return into them. */
  seconds: 1.1,
  /** The eyes inside a face: their size, and their distance from the middle, as shares of the eyes on their own. */
  eyeScale: 0.44, eyeSpread: 0.56,
  /** The eye line and the mouth, as shares of the head's half height (from its centre). */
  eyeY: 0.1, mouthY: -0.4,
  /** The mouth's half width and half height at width 1 and height 1 (world units). */
  mouth: 0.17,
  /** Light: the head is a clear outline around a faint body; the eyes stay the brightest thing in it. */
  headEdge: 1.15, headFill: 0.2, eyeFill: 1.2, mouthEdge: 0.55, mouthFill: 0.85,
  /** How much of the pair's lift and roll the whole head takes (the rest stays with the eyes, inside it). */
  ride: 0.8, lean: 0.5,
  /** v0.26: how far the eyes and the mouth slide inside the head at the edge of the gaze (world units, across and up). */
  turn: [0.13, 0.08] as const,
  /** v0.26: a spin — the whole face turns once round — takes this long (seconds). */
  spin: 0.85,
};

/**
 * A mouth: width and height (1: FACE.mouth), roundness, how far it is cut from above (0.5: a half shape with a flat
 * top — an open smile), its arc (negative curves up at the ends: a smile; positive: a frown), tilt, and its offset.
 */
export interface MouthShape { width: number; height: number; round: number; upper: number; bend: number; tilt: number; dx: number; dy: number }
const mouth = (shape: Partial<MouthShape>): MouthShape => ({ width: 1, height: 0.15, round: 2.4, upper: 0, bend: 0, tilt: 0, dx: 0, dy: 0, ...shape });

/** The mouth for each of the eyes' expressions (keys of EYE_EXPRESSIONS). */
export const MOUTHS: Record<string, MouthShape> = {
  // A gentle closed smile.
  neutral: mouth({ bend: -0.04 }),
  // Lips a little parted, still.
  attentive: mouth({ width: 0.7, height: 0.26, round: 2.2, bend: -0.015 }),
  // Pursed, to one side.
  thinking: mouth({ width: 0.5, height: 0.17, dx: 0.07, tilt: 0.14 }),
  // A small "o".
  curious: mouth({ width: 0.4, height: 0.44, round: 2, dx: 0.02 }),
  // An open smile: a half shape with a flat top.
  happy: mouth({ width: 1.4, height: 1.25, round: 2.1, upper: 0.5, dy: 0.05 }),
  // "O".
  surprised: mouth({ width: 0.58, height: 0.9, round: 2 }),
  // A slanted line.
  confused: mouth({ width: 0.85, tilt: -0.24, dx: -0.03 }),
  // A small round mouth, breathing.
  sleepy: mouth({ width: 0.34, height: 0.3, round: 2 }),
  // A frown.
  concerned: mouth({ width: 0.8, bend: 0.05, dy: -0.02 }),
  // v0.26. Sad: a small deep frown, low.
  sad: mouth({ width: 0.62, bend: 0.085, dy: -0.05 }),
  // Angry: a wide flat line pressed thin, bent down a little.
  angry: mouth({ width: 1.05, height: 0.12, round: 3.2, bend: 0.03 }),
  // A wink: a smile pulled to the winking side.
  wink: mouth({ width: 0.95, height: 0.18, bend: -0.06, dx: 0.05, tilt: 0.16 }),
  // Focused: a short straight line.
  focused: mouth({ width: 0.55, height: 0.13, round: 3 }),
  // Laughing: wide open, flat on top.
  laughing: mouth({ width: 1.5, height: 1.7, round: 2.05, upper: 0.5, dy: 0.07 }),
};

/** Spring frequency (rad/s) and damping ratio: the head soft and a little bouncy, the mouth quick enough to speak. */
const HEAD_SPRING: [number, number] = [9, 0.55];
const MOUTH_SPRINGS: Record<keyof MouthShape, [number, number]> = {
  width: [26, 0.6], height: [38, 0.62], round: [14, 0.9], upper: [18, 0.9], bend: [20, 0.6], tilt: [14, 0.55], dx: [16, 0.6], dy: [16, 0.6],
};
const HEAD_KEYS = ["width", "height", "round", "taper"] as const;
/** The wave grows and fades without overshoot (a bump that bounced would read as a wobble). */
const WAVE_SPRING: [number, number] = [9, 1];
const MOUTH_KEYS = Object.keys(MOUTH_SPRINGS) as (keyof MouthShape)[];
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * t * (t * (t * 6 - 15) + 10); };

export interface FaceInputs {
  /** The expression the eyes wear (a key of MOUTHS). */
  expression: string;
  /** Speech: how far the mouth opens right now (0…1). */
  talk: number;
  /** The pair of eyes: its roll (radians), its lift (world, with nods and breath) and where it looks (−1…1). */
  roll: number; lift: number; gazeX: number; gazeY: number;
  /** The tempo of the expression (sleepy is slow), and reduced motion. */
  tempo: number;
}

/**
 * Animates the face and writes it into the eyes' parameters: `params` holds the two eyes as they are on their own
 * (slots 0 and 1, from packEyes) and receives all six slots.
 */
export class FaceAnimator {
  /** The face asked for; null is none (the eyes on their own). */
  shape: FaceShape | null = null;
  /** How much of the face is there (0: only eyes, 1: a face), eased. */
  level = 0;
  private progress = 0;
  /** The head keeps its shape while it returns into the eyes. */
  private worn: FaceShape = "round";
  private readonly head = Object.fromEntries(HEAD_KEYS.map(key => [key, new Spring(HEADS.round[key])])) as Record<typeof HEAD_KEYS[number], Spring>;
  private readonly mouth = Object.fromEntries(MOUTH_KEYS.map(key => [key, new Spring(MOUTHS.neutral[key])])) as Record<keyof MouthShape, Spring>;
  /** The head's wave: its amplitude through a spring; the lobes change only while it is flat, so nothing pops. */
  private readonly wave = new Spring(0);
  private lobes = 0;
  private phase = 0;
  /** A spin under way: seconds since it began, and its direction; null when the face is upright. */
  private turning: { at: number; way: 1 | -1 } | null = null;
  private readonly alone = new Float32Array(EYE_PARAMS * 2);
  private readonly part = new Float32Array(EYE_PARAMS);

  set(shape: FaceShape | null) {
    if (shape !== null && !isFaceShape(shape)) return;
    // A face that appears starts as the shape asked for; a face that is there morphs into it.
    if (shape && this.progress === 0) {
      for (const key of HEAD_KEYS) { this.head[key].value = HEADS[shape][key]; this.head[key].velocity = 0; }
      this.wave.value = HEADS[shape].wave; this.wave.velocity = 0; this.lobes = HEADS[shape].lobes; this.phase = HEADS[shape].phase;
    }
    this.shape = shape;
  }

  /** v0.26: the whole face turns once round (a playful moment). Ignored while it is not fully there or already turning. */
  spin(way: 1 | -1 = 1) { if (this.level >= 1 && !this.turning) this.turning = { at: 0, way }; }
  get spinning() { return this.turning !== null; }

  apply(params: Float32Array, dt: number, input: FaceInputs): Float32Array {
    if (params.length < FACE_FLOATS) throw new Error("invalid-face-params");
    const step = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    const goal = this.shape ? 1 : 0;
    this.progress = goal > this.progress ? Math.min(goal, this.progress + step / FACE.seconds) : Math.max(goal, this.progress - step / FACE.seconds);
    this.level = ease(this.progress);
    if (this.shape) this.worn = this.shape;
    const E = EYE_PARAMS, L = this.level;
    if (L <= 0) {
      // No face: every grain draws its home eye.
      params.copyWithin(2 * E, 0, 2 * E); params.copyWithin(4 * E, 0, 2 * E);
      params.fill(0, FACE_WAVE, FACE_WAVE + 4);
      this.turning = null;
      return params;
    }
    // The springs, in small steps (as the eyes').
    const wanted = MOUTHS[input.expression] ?? MOUTHS.neutral;
    const talk = Math.max(0, Math.min(1, input.talk));
    const sub = Math.max(1, Math.ceil(step / (1 / 240)));
    for (let k = 0; k < sub; k++) {
      const h = step / sub;
      for (const key of HEAD_KEYS) this.head[key].step(HEADS[this.worn][key], h, HEAD_SPRING[0], HEAD_SPRING[1]);
      // The wave: toward this head's while the lobes are its own, flat otherwise — and the lobes change while flat.
      const mine = this.lobes === HEADS[this.worn].lobes;
      this.wave.step(mine ? HEADS[this.worn].wave : 0, h, WAVE_SPRING[0], WAVE_SPRING[1]);
      if (!mine && Math.abs(this.wave.value) < 0.003) { this.lobes = HEADS[this.worn].lobes; this.phase = HEADS[this.worn].phase; this.wave.value = 0; this.wave.velocity = 0; }
      for (const key of MOUTH_KEYS) {
        let target = wanted[key];
        // Speaking opens the mouth and rounds it; a mouth cut flat (the open smile) opens fully.
        if (key === "height") target += talk * 1.05;
        else if (key === "width") target *= 1 - talk * 0.2;
        else if (key === "upper") target *= 1 - talk;
        else if (key === "bend") target *= 1 - talk * 0.75;
        else if (key === "round") target += (2.1 - target) * talk;
        const [omega, zeta] = MOUTH_SPRINGS[key];
        this.mouth[key].step(target, h, omega * (key === "height" ? 1 : input.tempo), zeta);
      }
    }
    this.alone.set(params.subarray(0, 2 * E));
    const alone = this.alone, part = this.part;
    const half = { width: Math.max(0.3, this.head.width.value), height: Math.max(0.3, this.head.height.value) };
    const gx = Math.max(-1, Math.min(1, input.gazeX)), gy = Math.max(-1, Math.min(1, input.gazeY));
    // The head rides most of the pair's lift (a hop of joy lifts the whole face) and leans with part of its roll.
    const centre = input.lift * FACE.ride, eyeLine = centre + FACE.eyeY * half.height;
    this.phase += HEADS[this.worn].drift * step;
    // A spin: once round, eased, about the head's centre — the eyes, the mouth and the outline together.
    let spin = 0;
    if (this.turning) {
      this.turning.at += step;
      const share = this.turning.at / FACE.spin;
      if (share >= 1) this.turning = null; else spin = this.turning.way * Math.PI * 2 * ease(share);
    }
    const sc = Math.cos(spin), ss = Math.sin(spin);
    const write = (slot: number, home: number) => {
      const x = part[0], y = part[1] - centre;
      for (let i = 0; i < E; i++) {
        const value = i === 0 ? x * sc - y * ss : i === 1 ? centre + x * ss + y * sc : i === 10 ? part[10] + spin : part[i];
        params[slot * E + i] = alone[home * E + i] + (value - alone[home * E + i]) * L;
      }
    };

    // The eyes, inside the face: smaller, closer, on the eye line; everything else is theirs.
    for (let eye = 0; eye < 2; eye++) {
      part.set(alone.subarray(eye * E, eye * E + E));
      // (Looking somewhere, the features slide that way inside the head, as if it turned: FACE.turn.)
      part[0] = alone[eye * E] * FACE.eyeSpread + gx * FACE.turn[0];
      part[1] = eyeLine + (alone[eye * E + 1] - EYE_GEOMETRY.centreY - input.lift) * FACE.eyeScale + input.lift * (1 - FACE.ride) + gy * FACE.turn[1];
      part[2] *= FACE.eyeScale; part[3] *= FACE.eyeScale; part[9] *= FACE.eyeScale; part[13] *= FACE.eyeFill;
      write(eye, eye);
    }

    // The mouth: below the eyes, turning with them about the eye line, shifting with the gaze as they do.
    const m = this.mouth, c = Math.cos(input.roll), s = Math.sin(input.roll);
    const mx = gx * (0.05 + FACE.turn[0]) + m.dx.value, my = FACE.mouthY * half.height - FACE.eyeY * half.height + gy * (0.03 + FACE.turn[1]) + m.dy.value;
    part[0] = mx * c - my * s; part[1] = eyeLine + mx * s + my * c;
    part[2] = FACE.mouth * Math.max(0.12, m.width.value); part[3] = FACE.mouth * Math.max(0.1, m.height.value);
    part[4] = Math.max(0, Math.min(0.5, m.upper.value)); part[5] = 0; part[6] = 0; part[7] = 0;
    part[8] = Math.max(1.6, Math.min(6, m.round.value)); part[9] = m.bend.value; part[10] = m.tilt.value + input.roll; part[11] = 1;
    part[12] = FACE.mouthEdge; part[13] = FACE.mouthFill; part[14] = 1; part[15] = 0;
    write(2, 0); write(3, 1);

    // The head: one outline around it all, with a faint body.
    part[0] = gx * 0.012; part[1] = centre; part[2] = half.width; part[3] = half.height;
    part[4] = 0; part[5] = 0; part[6] = 0; part[7] = 0;
    part[8] = Math.max(1.6, Math.min(6, this.head.round.value)); part[9] = 0; part[10] = input.roll * FACE.lean; part[11] = 1;
    part[12] = FACE.headEdge; part[13] = FACE.headFill; part[14] = 1; part[15] = this.head.taper.value;
    write(4, 0); write(5, 1);
    // The wave: nothing while the head is still mostly eyes; then it grows with the face.
    params[FACE_WAVE] = this.lobes; params[FACE_WAVE + 1] = this.wave.value * L * L; params[FACE_WAVE + 2] = this.phase; params[FACE_WAVE + 3] = 0;
    return params;
  }
}
