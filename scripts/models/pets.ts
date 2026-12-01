/**
 * Aion's own companions (v0.27): four small 3D characters designed for this project — a ball, a star, a cloud and a
 * sprout — each rigged, each with two eyes, and each with five looping clips named for Aion's states (Idle, Think,
 * Talk, Happy, Sad), so `show_model {animation: "alive"}` makes them act as Aion: they idle and blink, think with a
 * tilt and a glance, talk with their whole body, jump for joy when work is done and droop on an error. They depict no
 * one else's character and are safe to bundle.
 *
 * They are made for particles: on a dark stage a face reads by light, so the eyes are white and dense (their material
 * asks for more grains than its area would get) on a coloured body. v0.28: no mouth — the eyes say it and the body
 * does the rest. Expressions are bone scales, not morph targets (a blink squashes an eye bone), which keeps each file
 * small. Built by `npm run models:originals`.
 */
import { CatmullRomCurve3, SphereGeometry, TubeGeometry, Vector3, type BufferGeometry } from "three";
import { periodic, placed, RigBuilder, type BonePose, type ClipFrame, type Influence, type V3 } from "../lib/rig";

const TAU = Math.PI * 2;
/** The face's material gets this many times the grains of its area: on a body of dust, the eyes are solid light. */
const FACE_DENSITY = 9;
const whole = (bone: number) => (): Influence => [[bone, 1]];

interface Pet {
  rig: RigBuilder; root: number; body: number; eyeL: number; eyeR: number;
  /** Soft parts that trail the body (an antenna, hands, leaves, drops): their bone, their side (−1, 0, 1), how much. */
  trailing: { bone: number; side: number; gain?: number }[];
  /** It hovers (no feet): idling it bobs, sad it sinks. */
  floats: boolean;
}

/**
 * A face on the body's front (+z): two tall rounded eyes, each on its own bone, in a material that asks for many times
 * the grains of its small area (FACE_DENSITY). `front(x, y)` is the body's surface.
 */
function face(rig: RigBuilder, body: number, o: { front: (x: number, y: number) => number; eye: [number, number]; eyeSize: [number, number]; light: number }) {
  const bones = { eyeL: 0, eyeR: 0 };
  for (const side of [1, -1]) {
    const x = o.eye[0] * side, y = o.eye[1], z = o.front(x, y);
    const bone = rig.bone(side > 0 ? "eye.L" : "eye.R", body, [x, y, z]);
    if (side > 0) bones.eyeL = bone; else bones.eyeR = bone;
    // Turned to lie on the surface (a ball's eyes look slightly outward).
    const turn = Math.atan2(o.front(x + 0.02, y) - o.front(x - 0.02, y), 0.04) * -180 / Math.PI;
    rig.part(placed(new SphereGeometry(1, 24, 16), [x, y, z + 0.015], [0, turn, 0], [o.eyeSize[0], o.eyeSize[1], 0.05]), o.light, whole(bone));
  }
  return bones;
}

const pulse = (t: number, at: number, width = 0.13) => Math.max(0, 1 - Math.abs(t - at) / width);
/** An eye: `close` 0 open … 1 shut (a little wider as it shuts), looking by `look` (model units). */
const eye = (close: number, look: [number, number] = [0, 0]): BonePose => ({ s: [1 + 0.12 * close, Math.max(0.1, 1 - 0.9 * close), 1], t: [look[0], look[1], 0] });
/** The five state clips, the same acting for every companion (each body makes it its own). */
function clips(p: Pet) {
  const { rig, root, body, eyeL, eyeR } = p;
  const hover = (t: number, seconds: number, amount = 0.07) => p.floats ? amount * Math.sin(TAU * t / seconds) : 0;
  const trail = (swing: number, splay: number): Record<number, BonePose> => Object.fromEntries(p.trailing.map(a => [a.bone, { r: [swing * (a.gain ?? 1), 0, splay * a.side * (a.gain ?? 1)] as V3 }]));
  const frame = (o: { lift?: number; body?: BonePose; left?: BonePose; right?: BonePose; trail?: Record<number, BonePose> }): ClipFrame =>
    ({ bones: { [root]: { t: [0, o.lift ?? 0, 0] }, [body]: o.body ?? {}, [eyeL]: o.left ?? eye(0), [eyeR]: o.right ?? eye(0), ...(o.trail ?? trail(0, 0)) } });

  // Idle: breathing, a slow sway, a blink and later a double blink.
  rig.clip("Idle", 3.2, 48, t => {
    const breath = Math.sin(TAU * t / 3.2), shut = Math.max(pulse(t, 0.9), pulse(t, 2.3), pulse(t, 2.62));
    return frame({ lift: hover(t, 3.2), body: { s: [1 - 0.02 * breath, 1 + 0.03 * breath, 1 - 0.02 * breath], r: [0, 0, 1.5 * Math.sin(TAU * t / 3.2 + 1)] }, left: eye(shut), right: eye(shut), trail: trail(4 * breath, 2.5 * Math.sin(TAU * t / 3.2 + 0.6)) });
  });
  // Think: tilted, leaning back a little, one eye narrowed, both looking up and aside.
  rig.clip("Think", 3.2, 48, t => {
    const slow = Math.sin(TAU * t / 3.2), shut = pulse(t, 1.9);
    return frame({ lift: hover(t, 3.2, 0.04), body: { r: [-4, 0, 9 + 2.5 * slow], s: [1, 1 + 0.015 * slow, 1] }, left: eye(shut, [0.05, 0.06]), right: eye(Math.max(0.38, shut), [0.05, 0.06]), trail: trail(12 + 4 * slow, -6) });
  });
  // Talk: with its whole body — it rises and settles in syllables of different sizes, leaning toward the listener on
  // the strong ones and rocking a little from side to side, its eyes widening with them.
  const beat = periodic([[0, 0], [0.12, 1], [0.3, 0.15], [0.45, 1.2], [0.62, 0.25], [0.8, 0.8], [0.95, 0], [1.1, 1.1], [1.3, 0.2], [1.45, 0.7]], 1.6);
  rig.clip("Talk", 1.6, 24, t => {
    const b = Math.max(0, beat(t)), shut = pulse(t, 0.95);
    return frame({ lift: hover(t, 1.6, 0.04) + (p.floats ? 0.05 * b : 0), body: { s: [1 - 0.035 * b, 1 + 0.06 * b, 1 - 0.035 * b], r: [5 * b, 0, 3 * Math.sin(TAU * t / 1.6)] }, left: eye(shut - 0.06 * b), right: eye(shut - 0.06 * b), trail: trail(-8 * b, 5 * b) });
  });
  // Happy: a jump with squash and stretch — crouch, launch, in the air, a deeper landing, a small rebound — eyes
  // squeezed in a smile.
  const squash = periodic([[0, 0], [0.14, 0.08], [0.29, 0.45], [0.37, 0.06], [0.5, 0], [0.98, 0], [1.08, 0.78], [1.17, 0.5], [1.28, 0.02], [1.45, 0]], 1.6);
  const stretch = periodic([[0, 0], [0.3, 0], [0.42, 0.36], [0.6, 0.1], [0.76, 0], [0.96, 0.14], [1.04, 0.02], [1.2, 0], [1.33, 0.13], [1.48, 0]], 1.6);
  const swing = periodic([[0, 0], [0.28, 8], [0.45, -28], [0.72, -6], [0.95, 14], [1.1, 32], [1.24, -14], [1.4, 6]], 1.6);
  const splay = periodic([[0, 0], [0.4, -4], [0.75, 4], [1.0, 2], [1.1, 14], [1.3, -4]], 1.6);
  rig.clip("Happy", 1.6, 32, t => {
    const s = (t - 0.36) / (1.04 - 0.36), sq = Math.max(0, squash(t)), st = Math.max(0, stretch(t));
    return frame({ lift: s > 0 && s < 1 ? 4 * 0.75 * s * (1 - s) : 0, body: { s: [1 + 0.16 * sq - 0.08 * st, 1 - 0.28 * sq + 0.18 * st, 1 + 0.16 * sq - 0.08 * st] }, left: eye(0.72), right: eye(0.72), trail: trail(swing(t), splay(t)) });
  });
  // Sad: lower and wider, bowed, eyes half shut and cast down, everything drooping; it sways slowly.
  rig.clip("Sad", 3.2, 48, t => {
    const slow = Math.sin(TAU * t / 3.2), shut = Math.max(0.45, pulse(t, 2.0, 0.2));
    return frame({ lift: p.floats ? -0.14 + 0.03 * slow : 0, body: { s: [1.07, 0.88, 1.07], r: [9, 0, 2.5 * slow] }, left: eye(shut, [0, -0.05]), right: eye(shut, [0, -0.05]), trail: trail(28 + 3 * slow, 12) });
  });
}

/** Pip: a hovering ball with a glowing bead on an antenna and two small hands at its sides. */
export function pip(): Uint8Array {
  const rig = new RigBuilder();
  const root = rig.bone("root", null, [0, 0, 0]), body = rig.bone("body", root, [0, 0.25, 0]);
  const centre = 1.25, size: V3 = [1, 0.96, 0.95];
  const front = (x: number, y: number) => size[2] * Math.sqrt(Math.max(0, 1 - (x / size[0]) ** 2 - ((y - centre) / size[1]) ** 2));
  const m = { body: rig.material("pip-body", "#58a6f5"), light: rig.material("pip-light", "#ffffff", FACE_DENSITY), stalk: rig.material("pip-stalk", "#3c7fd0"), bead: rig.material("pip-bead", "#ffc04d", 4) };
  rig.part(placed(new SphereGeometry(1, 44, 30), [0, centre, 0], [0, 0, 0], size), m.body, whole(body));
  const f = face(rig, body, { front, eye: [0.34, 1.3], eyeSize: [0.14, 0.24], light: m.light });
  const antenna = rig.bone("antenna", body, [0, centre + size[1] - 0.02, 0]);
  rig.part(new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 2.19, 0), new Vector3(0.05, 2.5, 0), new Vector3(0.22, 2.74, 0.04)]), 24, 0.04, 8), m.stalk, whole(antenna));
  rig.part(placed(new SphereGeometry(0.13, 20, 14), [0.25, 2.8, 0.05]), m.bead, whole(antenna));
  const trailing: Pet["trailing"] = [{ bone: antenna, side: 1 }];
  for (const side of [1, -1]) {
    const hand = rig.bone(side > 0 ? "hand.L" : "hand.R", body, [0.9 * side, 1.15, 0]);
    rig.part(placed(new SphereGeometry(0.19, 20, 14), [1.24 * side, 1.02, 0.2]), m.body, whole(hand));
    trailing.push({ bone: hand, side, gain: 0.7 });
  }
  clips({ rig, root, body, ...f, trailing, floats: true });
  return rig.toGlb();
}

/** How far a soft five-pointed star reaches in direction θ (one point straight up), as a share of its radius. */
const starReach = (theta: number) => 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.cos(5 * (theta - Math.PI / 2)), 1.5);

/** Stella: a puffy five-pointed star standing on two of its points. */
export function stella(): Uint8Array {
  const rig = new RigBuilder();
  const root = rig.bone("root", null, [0, 0, 0]), body = rig.bone("body", root, [0, 0.05, 0]);
  const radius = 1.3, depth = 0.6, centre = 1.1;
  // A ball with its poles on z, pushed out to the star's reach in the x–y plane and flattened in z: thick in the middle,
  // thin toward the points.
  const geometry: BufferGeometry = new SphereGeometry(1, 80, 44).rotateX(Math.PI / 2);
  const at = geometry.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), reach = starReach(Math.atan2(y, x)) * radius;
    at.setXYZ(i, x * reach, y * reach + centre, at.getZ(i) * depth);
  }
  const front = (x: number, y: number) => { const rho = Math.hypot(x, y - centre) / (starReach(Math.atan2(y - centre, x)) * radius); return depth * Math.sqrt(Math.max(0, 1 - rho * rho)); };
  const m = { body: rig.material("stella-body", "#ffc233"), light: rig.material("stella-light", "#ffffff", FACE_DENSITY) };
  // The points trail a little: each is weighted to a bone of its own toward its tip.
  const tips = [0, 1, 2, 3, 4].map(k => { const a = Math.PI / 2 + k * TAU / 5; return { a, bone: rig.bone(`point.${k}`, body, [Math.cos(a) * radius * 0.5, centre + Math.sin(a) * radius * 0.5, 0]) }; });
  rig.part(geometry, m.body, p => {
    const theta = Math.atan2(p.y - centre, p.x), rho = Math.hypot(p.x, p.y - centre) / radius;
    const tip = tips.reduce((best, t) => Math.cos(theta - t.a) > Math.cos(theta - best.a) ? t : best);
    const w = Math.max(0, Math.min(1, (rho - 0.5) / 0.45)) * Math.max(0, Math.cos(theta - tip.a)) ** 3;
    return [[body, 1 - w], [tip.bone, w]];
  });
  const f = face(rig, body, { front, eye: [0.31, 1.12], eyeSize: [0.13, 0.225], light: m.light });
  // The top point nods forward and back; the two arms splay; the two it stands on stay.
  const trailing: Pet["trailing"] = [{ bone: tips[0].bone, side: 0, gain: 0.5 }, { bone: tips[1].bone, side: -1, gain: 0.45 }, { bone: tips[4].bone, side: 1, gain: 0.45 }];
  clips({ rig, root, body, ...f, trailing, floats: false });
  return rig.toGlb();
}

/** Nimbo: a hovering cloud with three drops beneath it. */
export function nimbo(): Uint8Array {
  const rig = new RigBuilder();
  const root = rig.bone("root", null, [0, 0, 0]), body = rig.bone("body", root, [0, 0.75, 0]);
  const m = { body: rig.material("nimbo-body", "#9cbdf0"), light: rig.material("nimbo-light", "#ffffff", FACE_DENSITY), drop: rig.material("nimbo-drop", "#58c6ff", 3) };
  const puffs: [V3, number][] = [[[0, 1.45, 0], 0.78], [[-0.78, 1.28, 0], 0.52], [[0.8, 1.3, 0], 0.55], [[-0.36, 1.92, -0.05], 0.5], [[0.4, 1.86, -0.05], 0.56], [[0, 1.2, -0.25], 0.6]];
  for (const [at, r] of puffs) rig.part(placed(new SphereGeometry(r, 36, 24), at, [0, 0, 0], [1, 1, 0.82]), m.body, whole(body));
  const front = (x: number, y: number) => Math.max(...puffs.map(([at, r]) => at[2] + 0.82 * r * Math.sqrt(Math.max(0, 1 - ((x - at[0]) / r) ** 2 - ((y - at[1]) / r) ** 2))));
  const f = face(rig, body, { front, eye: [0.31, 1.45], eyeSize: [0.13, 0.225], light: m.light });
  const trailing: Pet["trailing"] = [];
  for (const [k, x] of [-0.5, 0, 0.5].entries()) {
    const drop = rig.bone(`drop.${k}`, body, [x, 0.8, 0]);
    // A drop: a ball drawn out to a point above.
    const geometry = new SphereGeometry(0.11, 16, 12);
    const at = geometry.attributes.position;
    for (let i = 0; i < at.count; i++) { const up = Math.max(0, at.getY(i) / 0.11); at.setXYZ(i, at.getX(i) * (1 - 0.75 * up * up), at.getY(i) + 0.14 * up * up, at.getZ(i) * (1 - 0.75 * up * up)); }
    rig.part(placed(geometry, [x, k === 1 ? 0.3 : 0.42, 0.05]), m.drop, whole(drop));
    trailing.push({ bone: drop, side: Math.sign(x), gain: 0.6 });
  }
  clips({ rig, root, body, ...f, trailing, floats: true });
  return rig.toGlb();
}

/** Sprout: a seed drawn up to a point, two leaves on top, two small feet. */
export function sprout(): Uint8Array {
  const rig = new RigBuilder();
  const root = rig.bone("root", null, [0, 0, 0]), body = rig.bone("body", root, [0, 0.1, 0]);
  const centre = 1, r = 0.92, pull = 0.5;
  const geometry = new SphereGeometry(r, 44, 32);
  const at = geometry.attributes.position;
  const narrow = (up: number) => 1 - 0.42 * up * up;
  for (let i = 0; i < at.count; i++) { const up = Math.max(0, at.getY(i) / r); at.setXYZ(i, at.getX(i) * narrow(up), at.getY(i) + centre + pull * up * up, at.getZ(i) * narrow(up)); }
  // (The face sits on the lower, round part, where the seed is still a ball.)
  const front = (x: number, y: number) => Math.sqrt(Math.max(0, r * r - x * x - (y - centre) ** 2));
  const m = { body: rig.material("sprout-body", "#6fd06a"), light: rig.material("sprout-light", "#ffffff", FACE_DENSITY), leaf: rig.material("sprout-leaf", "#b6f27a", 2), foot: rig.material("sprout-foot", "#4fa457") };
  rig.part(geometry, m.body, whole(body));
  const f = face(rig, body, { front, eye: [0.32, 1.0], eyeSize: [0.135, 0.23], light: m.light });
  const top = centre + r + pull;
  const trailing: Pet["trailing"] = [];
  for (const side of [1, -1]) {
    const leaf = rig.bone(side > 0 ? "leaf.L" : "leaf.R", body, [0, top - 0.05, 0]);
    rig.part(placed(new SphereGeometry(1, 24, 12), [0.36 * side, top + 0.2, 0], [0, 0, 32 * side], [0.42, 0.05, 0.2]), m.leaf, whole(leaf));
    trailing.push({ bone: leaf, side, gain: 0.8 });
    rig.part(placed(new SphereGeometry(0.24, 20, 12), [0.36 * side, 0.1, 0.16], [0, 0, 0], [1, 0.45, 1.3]), m.foot, whole(root));
  }
  clips({ rig, root, body, ...f, trailing, floats: false });
  return rig.toGlb();
}

export const PETS = { pip, stella, nimbo, sprout } as const;
