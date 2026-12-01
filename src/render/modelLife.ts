/**
 * Life for a formed model (v0.24): the motion of a creature as a whole — breathing, a sway, a hop, a lean, a droop —
 * for the state Aion is in. A model file often has no clip at all (most are still meshes); this is not a clip of the
 * character and never moves a limb: the whole body is squashed, stretched, tilted and lifted about the point it stands
 * on, as a soft toy would be. Pure functions of time and state; the playback applies them to the particles.
 */
import type { ClipState } from "../visual/models/states";

/** How the body is held at one moment. Lengths are fractions of the body's height (shake: of its width); angles in radians. */
export interface LifePose {
  /** Stretch along the height: 0.05 is 5 % taller (and narrower, keeping its volume); negative squashes. */
  stretch: number;
  /** How far it is off the ground. */
  lift: number;
  /** Tilt to the side, about the point it stands on. */
  tilt: number;
  /** Lean forward (positive) or back. */
  lean: number;
  /** A sideways shiver. */
  shake: number;
  /** v0.28: turned about its own upright axis (radians): a shake of the head, a look to the side, a spin. */
  turn: number;
}

const TAU = Math.PI * 2;
const frac = (x: number) => x - Math.floor(x);
/**
 * One hop over u = 0…1: off the ground in an arc; squashed as it leaves and as it lands, stretched in the air, and at
 * rest (smoothly) at both ends, so a hop can begin and end at any moment without a jolt.
 */
const hop = (u: number, height: number, give: number): Pick<LifePose, "lift" | "stretch"> => ({
  lift: height * 4 * u * (1 - u), stretch: give * 0.5 * (Math.cos(2 * TAU * u) - Math.cos(TAU * u)),
});

/** Seconds between two hops of an idle creature, and how long a hop lasts. */
export const IDLE_HOP = { every: 7, lasts: 0.9 } as const;

/**
 * The pose of a state at time `t` (seconds, running on) and `since` (seconds since the state began: a jump of joy or a
 * shiver happens once, then the state settles).
 */
export function lifePose(state: ClipState, t: number, since: number): LifePose {
  const breath = 0.018 * Math.sin(TAU * t / 3.4);
  switch (state) {
    case "idle": {
      // Breathing and a slow sway; now and then a little hop.
      const at = frac(t / IDLE_HOP.every) * IDLE_HOP.every, hopping = at < IDLE_HOP.lasts ? hop(at / IDLE_HOP.lasts, 0.07, 0.06) : { lift: 0, stretch: 0 };
      return { stretch: breath + hopping.stretch, lift: hopping.lift, tilt: 0.035 * Math.sin(TAU * t / 5.2), lean: 0, shake: 0, turn: 0 };
    }
    case "listening":
      // Attentive: leaning towards you, a little taller, almost still.
      return { stretch: 0.02 + breath * 0.5, lift: 0, tilt: 0.02 * Math.sin(TAU * t / 6), lean: 0.11, shake: 0, turn: 0 };
    case "thinking":
      // Head from side to side, leaning back a little.
      return { stretch: breath, lift: 0, tilt: 0.12 * Math.sin(TAU * t / 2.8), lean: -0.03, shake: 0, turn: 0 };
    case "working": {
      // Busy: quick small bounces.
      const bounce = hop(frac(t * 2.2), 0.035, 0.035);
      return { stretch: bounce.stretch, lift: bounce.lift, tilt: 0.02 * Math.sin(TAU * t / 1.7), lean: 0.03, shake: 0, turn: 0 };
    }
    case "responding":
      // Talking: the body rises and falls in phrases, never evenly.
      return { stretch: breath + 0.03 * Math.sin(TAU * 3.1 * t) * (0.6 + 0.4 * Math.sin(TAU * 0.7 * t)), lift: 0, tilt: 0.025 * Math.sin(TAU * t / 2.1), lean: 0.02, shake: 0, turn: 0 };
    case "complete": {
      // Two jumps of joy, then at ease (breathing and swaying throughout, so the jumps end without a jolt).
      const jump = since < 1.4 ? hop(frac(since / 0.7), 0.16, 0.07) : { lift: 0, stretch: 0 };
      return { stretch: breath + jump.stretch, lift: jump.lift, tilt: 0.035 * Math.sin(TAU * t / 5.2), lean: 0, shake: 0, turn: 0 };
    }
    case "error":
      // A shiver, then drooping.
      return { stretch: -0.06 + breath * 0.5, lift: 0, tilt: 0, lean: 0.06, shake: 0.02 * Math.sin(TAU * 9 * since) * Math.exp(-since * 3), turn: 0 };
  }
}

const mix = (a: LifePose, b: LifePose, w: number): LifePose => ({
  stretch: a.stretch + (b.stretch - a.stretch) * w, lift: a.lift + (b.lift - a.lift) * w, tilt: a.tilt + (b.tilt - a.tilt) * w,
  lean: a.lean + (b.lean - a.lean) * w, shake: a.shake + (b.shake - a.shake) * w, turn: a.turn + (b.turn - a.turn) * w,
});

/**
 * v0.28, body language for a formed model: what its whole body does for a moment when a gesture is asked for — a nod
 * (two bows), a shake of the head for a shrug, a jump, a small step, a rocking wave, a start of surprise, a thinking
 * tilt, a turn toward its side to point, a turn once round, a look to one side and the other. Added to the pose of
 * the state it is in; never a limb.
 */
export const LIFE_GESTURES = ["nod", "shrug", "jump", "step", "wave", "surprise", "think", "point", "turn", "look-around"] as const;
export type LifeGesture = typeof LIFE_GESTURES[number];
export const GESTURE_SECONDS: Record<LifeGesture, number> = { nod: 0.9, shrug: 1, jump: 0.7, step: 0.45, wave: 1.2, surprise: 0.6, think: 1.7, point: 1.7, turn: 0.9, "look-around": 2 };
const NONE: LifePose = { stretch: 0, lift: 0, tilt: 0, lean: 0, shake: 0, turn: 0 };
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
export function gesturePose(name: LifeGesture, share: number): LifePose {
  const u = Math.max(0, Math.min(1, share)), swell = Math.sin(Math.PI * u), held = smooth(u / 0.2) * smooth((1 - u) / 0.25);
  switch (name) {
    case "nod": return { ...NONE, lean: 0.2 * Math.sin(TAU * u) ** 2 };
    case "shrug": return { ...NONE, turn: 0.55 * Math.sin(TAU * 2.5 * u) * swell };
    case "jump": return { ...NONE, ...hop(u, 0.22, 0.09) };
    case "step": return { ...NONE, ...hop(u, 0.08, 0.05) };
    case "wave": return { ...NONE, tilt: 0.17 * Math.sin(TAU * 2 * u) * swell };
    case "surprise": { const up = Math.sin(Math.PI * Math.min(1, u * 1.6)) * (1 - u); return { ...NONE, stretch: 0.12 * up, lift: 0.05 * up }; }
    case "think": return { ...NONE, tilt: 0.14 * held };
    case "point": return { ...NONE, tilt: -0.1 * held, turn: -0.35 * held };
    // Once round: it ends where it began (a full turn is no turn), so nothing jumps when the gesture is over.
    case "turn": return { ...NONE, turn: TAU * u * u * u * (u * (u * 6 - 15) + 10) };
    case "look-around": return { ...NONE, turn: -0.6 * Math.sin(TAU * u) * smooth(u / 0.15) * smooth((1 - u) / 0.15) };
  }
}
const add = (a: LifePose, b: LifePose): LifePose => ({ stretch: a.stretch + b.stretch, lift: a.lift + b.lift, tilt: a.tilt + b.tilt, lean: a.lean + b.lean, shake: a.shake + b.shake, turn: a.turn + b.turn });

/** Seconds over which one state's motion gives way to the next. */
export const LIFE_BLEND_SECONDS = 0.4;
/** How far behind the body its top follows a tilt (floppy ears, a tail): seconds. */
const FOLLOW_SECONDS = 0.18;

export interface LifeBounds { cx: number; cz: number; floor: number; height: number; width: number }

/** Where a model stands: the middle of its base, its height and its width, from its rest pose. */
export function lifeBounds(positions: Float32Array, count: number): LifeBounds {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, floor: minY, height: Math.max(1e-6, maxY - minY), width: Math.max(1e-6, maxX - minX) };
}

/** The state's motion over time, with a smooth hand-over when the state changes. */
export class ModelLife {
  private time = 0;
  private state: ClipState | null = null;
  private since = 0;
  /** The pose the body was in when the state changed (and its trailing pose): what the new state's motion takes over from. */
  private from: { pose: LifePose; follow: LifePose } | null = null;
  private blend = 0;
  private last: { pose: LifePose; follow: LifePose } | null = null;
  /** v0.28: the gesture under way, and how far into it (seconds). */
  private acting: { name: LifeGesture; at: number } | null = null;

  reset() { this.time = 0; this.state = null; this.since = 0; this.from = null; this.blend = 0; this.last = null; this.acting = null; }
  /** v0.28: body language — a gesture on top of the state's motion; a new one takes over from the one under way. */
  gesture(name: LifeGesture) { if ((LIFE_GESTURES as readonly string[]).includes(name)) this.acting = { name, at: 0 }; }
  get gestureNow(): LifeGesture | null { return this.acting?.name ?? null; }

  /** The pose now and the pose a moment ago (what the top of the body follows). */
  step(state: ClipState, dt: number): { pose: LifePose; follow: LifePose } {
    const step = Math.max(0, dt);
    if (this.state !== state) {
      // From wherever the body is — also in the middle of an earlier hand-over.
      if (this.state && this.last) { this.from = this.last; this.blend = LIFE_BLEND_SECONDS; }
      this.state = state; this.since = 0;
    }
    this.time += step; this.since += step;
    if (this.blend > 0) this.blend = Math.max(0, this.blend - step);
    let pose = lifePose(state, this.time, this.since), follow = lifePose(state, this.time - FOLLOW_SECONDS, Math.max(0, this.since - FOLLOW_SECONDS));
    if (this.from && this.blend > 0) {
      const u = 1 - this.blend / LIFE_BLEND_SECONDS, w = u * u * (3 - 2 * u);
      pose = mix(this.from.pose, pose, w); follow = mix(this.from.follow, follow, w);
    } else this.from = null;
    this.last = { pose, follow };
    // (The gesture is added after the hand-over is remembered: a change of state takes over from the state's own pose.)
    if (this.acting) {
      this.acting.at += step;
      const seconds = GESTURE_SECONDS[this.acting.name];
      if (this.acting.at >= seconds) this.acting = null;
      else return { pose: add(pose, gesturePose(this.acting.name, this.acting.at / seconds)), follow: add(follow, gesturePose(this.acting.name, (this.acting.at - FOLLOW_SECONDS) / seconds)) };
    }
    return this.last;
  }
}

/**
 * Places every particle of `from` into `out` for a pose: the body keeps its volume when it stretches, turns about the
 * point it stands on, and its top lags a little behind a tilt.
 */
export function applyLife(from: Float32Array, out: Float32Array, count: number, bounds: LifeBounds, pose: LifePose, follow: LifePose): void {
  const sy = Math.max(0.5, 1 + pose.stretch), sxz = 1 / Math.sqrt(sy);
  const ct = Math.cos(pose.tilt), st = Math.sin(pose.tilt), cl = Math.cos(pose.lean), sl = Math.sin(pose.lean);
  const lag = (follow.tilt - pose.tilt) * 0.6, shift = pose.shake * bounds.width, lift = pose.lift * bounds.height;
  const cy = Math.cos(pose.turn), syaw = Math.sin(pose.turn);
  for (let i = 0; i < count; i++) {
    // (v0.28: first turned about its own upright axis.)
    const x0 = (from[i * 3] - bounds.cx) * sxz, z0 = (from[i * 3 + 2] - bounds.cz) * sxz;
    const x = x0 * cy + z0 * syaw, y = (from[i * 3 + 1] - bounds.floor) * sy, z = z0 * cy - x0 * syaw;
    const h = y / bounds.height;
    const x1 = x * ct - y * st - lag * h * h * bounds.height, y1 = x * st + y * ct;
    out[i * 3] = bounds.cx + x1 + shift;
    out[i * 3 + 1] = bounds.floor + y1 * cl - z * sl + lift;
    out[i * 3 + 2] = bounds.cz + z * cl + y1 * sl;
  }
}
