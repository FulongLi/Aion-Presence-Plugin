/**
 * Aion Eyes as particles (v0.4.1, the cartoon design): two simple, luminous shapes — no iris, no pupil, no glint, no
 * brow. Each eye is one soft rounded form filled with silver-white grains and drawn with a crisp bright edge, and it
 * expresses everything by its outline: how wide and tall it is, how round, where the lids cut it, how far it bends
 * into an arc (a happy "^", a sleepy "‿"), and how it tilts. Procedural (no image), in Aion's particle language.
 *
 * Every grain is bound to one eye and one place in the eye's polar shape space: a direction φ and a radius r, as a
 * share of the distance from the centre to the superellipse |u|^n + |v|^n = 1 in that direction (r ≈ 1 on the edge,
 * 0…1 inside). Because the fill is bound by direction and share rather than by position, it stays inside the outline
 * whatever the roundness, its density changes only smoothly as the shape deforms, and every particle keeps its
 * place: one continuous body, never grains popping in or out. The live shape comes
 * from per-eye parameters the animator uploads each frame (EyeParams, see expression.ts). The GPU
 * (render/physics/eyes.ts) and this CPU reference (`eyesPoint`) evaluate the identical expression.
 *
 * A binding is two vec4 per particle:
 *   bind  = (kind + 8 × slot, φ, r, tone)     slot = eye + 2 × role; eye 0 is on the viewer's left, 1 on the right
 *   local = (depth jitter, phase, 0, 0)
 *
 * v0.25, a face around the eyes: every grain also has a **role** — eye, mouth or head — and the live parameters come in
 * six slots (FACE_SLOTS): the two eyes, then the mouth and the head, each twice (once per home eye). With no face, the
 * mouth's and the head's slots hold their home eye's parameters, so every grain draws its eye exactly as before; with
 * a face they hold the mouth's and the head's, and the grains travel there as the parameters do (core/eyes/face.ts).
 * Which grains take which role is chosen so that the eyes keep an even edge and the head gets an even outline: on a
 * round head an eye's edge grains would crowd its sides, so the head takes fewer of them there and the mouth the rest.
 */
export const EYE_KINDS = { edge: 0, fill: 1 } as const;
export type EyeKind = keyof typeof EYE_KINDS;

/** Share of all particles per component (summing to 1): a crisp outline and a solid, glowing body. */
export const EYE_SHARES: Record<EyeKind, number> = { edge: 0.3, fill: 0.7 };

/** The eyes at rest. World units, except `n` (superellipse exponent) and the radii (shares of the outline). */
export const EYE_GEOMETRY = {
  /** 2 is an ellipse, 4 a rounded square: a little above 3 is the friendly rounded-rectangle of animated robot eyes. */
  n: 3.2,
  /** Centre of each eye from the middle, and height of the eye line. */
  spacing: 0.64,
  centreY: 0.05,
  halfWidth: 0.33,
  halfHeight: 0.5,
  /** The edge's cross-section (shape units). */
  edgeWidth: 0.014,
  /** The fill stops just inside the edge, so the outline reads as a line. */
  fillRadius: 0.955,
  /** A shallow bulge toward the viewer (the eyes are graphic, not eyeballs). */
  depth: 0.05,
  /** Grain size relative to the sphere's: a fine edge, and fill grains large enough to read as one luminous body. */
  edgeGrain: 0.72,
  fillGrain: 1.18,
};

export interface EyesLayout { count: number; bind: Float32Array; local: Float32Array }

/** v0.25: what a grain draws when Aion has a face (with none, every grain draws its home eye). */
export const FACE_ROLES = { eye: 0, mouth: 1, head: 2 } as const;
export type FaceRole = keyof typeof FACE_ROLES;
/** Parameter slots: eye left, eye right, then mouth and head once per home eye. */
export const FACE_SLOTS = 6;
/**
 * v0.26: after the slots, one vec4 for the head's wave — lobes, amplitude (a share of its radius) and phase — which
 * makes its outline a flower, a star or a blob: the head's grains are moved out and in by 1 + amplitude·cos(lobes·φ +
 * phase) about its centre. FACE_FLOATS is the whole buffer.
 */
export const FACE_WAVE = 16 * FACE_SLOTS;
export const FACE_FLOATS = FACE_WAVE + 4;
/**
 * v0.29: the fourth float of that vec4 is how hollow the head is (0…1). At 1 the head's fill grains are not inside it
 * at all: each is gathered onto the outline, in a thin band of this width (a share of the head's radius) around it —
 * the head is a line, and nothing lies over the eyes. (The WebGPU renderer draws an unlit grain as a dark disc, so a
 * fill that was merely unlit still covered them.)
 */
export const HEAD_RING = 0.022;
/**
 * Shares of the grains per role. Fill grains: fixed shares. Edge grains: the eyes keep a fixed share at every
 * direction, the head takes its share where an eye's edge is sparsest and proportionally less where it is denser
 * (so a round head's outline is even), and the mouth takes what is left.
 */
export const FACE_SHARES = { fill: { eye: 0.48, mouth: 0.1, head: 0.42 }, edge: { eye: 0.34, head: 0.6 } } as const;

const random = (initial: number) => { let seed = initial; return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; };

/** Distance from the centre to the superellipse of exponent `n` in direction `phi` (shape units). */
export const reach = (phi: number, n = EYE_GEOMETRY.n) => Math.pow(Math.pow(Math.abs(Math.cos(phi)), n) + Math.pow(Math.abs(Math.sin(phi)), n), -1 / n);

/** The superellipse contour point in direction `phi` (shape units). */
export function contour(phi: number, n = EYE_GEOMETRY.n): [number, number] {
  const r = reach(phi, n);
  return [Math.cos(phi) * r, Math.sin(phi) * r];
}

/** Inverse-CDF sampling over a tabulated weight on [0, 2π). */
function sampler(weight: (t: number) => number, steps = 512) {
  const cdf = [0];
  for (let i = 1; i <= steps; i++) cdf.push(cdf[i - 1] + weight(((i - 0.5) / steps) * Math.PI * 2));
  return (share: number) => {
    const goal = share * cdf[steps];
    let lo = 1, hi = steps;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < goal) lo = mid + 1; else hi = mid; }
    const f = (goal - cdf[lo - 1]) / Math.max(1e-12, cdf[lo] - cdf[lo - 1]);
    return ((lo - 1 + f) / steps) * Math.PI * 2;
  };
}

export function createEyesLayout(count: number, seed = 0x0e1e5): EyesLayout {
  const bind = new Float32Array(count * 4), local = new Float32Array(count * 4);
  const next = random(seed);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const { n, halfWidth: w, halfHeight: h } = EYE_GEOMETRY;
  const step = 1e-3;
  // The edge is evenly dense along its length; the fill evenly dense over its area (a sector's area grows with the
  // square of its reach), both measured on the eye at rest.
  const edgeAngle = sampler(t => {
    const [x0, y0] = contour(t - step, n), [x1, y1] = contour(t + step, n);
    return Math.hypot((x1 - x0) * w, (y1 - y0) * h);
  });
  const fillAngle = sampler(t => reach(t, n) ** 2);
  // v0.25: roles, drawn from their own sequence so the eyes' own binding is exactly what it was.
  const role = random(seed ^ 0xface);
  const edgeDensity = (t: number) => { const [x0, y0] = contour(t - step, n), [x1, y1] = contour(t + step, n); return Math.hypot((x1 - x0) * w, (y1 - y0) * h); };
  let sparsest = Infinity;
  for (let k = 0; k < 720; k++) sparsest = Math.min(sparsest, edgeDensity((k / 720) * Math.PI * 2));
  for (let i = 0; i < count; i++) {
    const kind: EyeKind = next() < EYE_SHARES.edge ? "edge" : "fill";
    const eye = next() < 0.5 ? 0 : 1;
    let angle: number, radius: number, tone: number;
    if (kind === "edge") {
      angle = edgeAngle(next()); radius = 1 + gaussian() * EYE_GEOMETRY.edgeWidth; tone = 0.86 + next() * 0.14;
    } else {
      // Uniform over the area: r = √U. A faint gradient keeps the body solid but lets the edge lead.
      angle = fillAngle(next()); radius = Math.sqrt(next()) * EYE_GEOMETRY.fillRadius; tone = 0.48 + 0.14 * radius + next() * 0.22;
    }
    const pick = role();
    let part: FaceRole;
    if (kind === "edge") {
      const head = FACE_SHARES.edge.head * sparsest / edgeDensity(angle);
      part = pick < FACE_SHARES.edge.eye ? "eye" : pick < FACE_SHARES.edge.eye + head ? "head" : "mouth";
    } else part = pick < FACE_SHARES.fill.eye ? "eye" : pick < FACE_SHARES.fill.eye + FACE_SHARES.fill.head ? "head" : "mouth";
    bind[i * 4] = EYE_KINDS[kind] + 8 * (eye + 2 * FACE_ROLES[part]); bind[i * 4 + 1] = angle; bind[i * 4 + 2] = radius; bind[i * 4 + 3] = Math.max(0, Math.min(1, tone));
    local[i * 4] = gaussian() * 0.006; local[i * 4 + 1] = next() * Math.PI * 2;
  }
  return { count, bind, local };
}

/**
 * The live parameters of the two eyes, 16 floats per eye (uploaded as four vec4 each; expression.ts chooses them):
 *   0 centre x, 1 centre y, 2 half width, 3 half height                                   (world)
 *   4 upper lid closure, 5 lower lid closure (0 open … 0.5 meeting in the middle), 6 upper lid slope across the
 *     eye (signed in u), 7 lower lid curve (the middle rising: a cheek pushing up)
 *   8 roundness n, 9 bend (world: the middle lifts by this much, the ends stay — an arc), 10 tilt (radians),
 *   11 brightness
 *   12 edge light, 13 fill light, 14 shimmer (0…1, the grains' own slow life), 15 taper (v0.25: the width grows by
 *     this share toward the top and shrinks toward the bottom; negative is an egg, narrower above)
 * With a face there are FACE_SLOTS of these (the eyes first); a buffer that holds only the two eyes draws every grain
 * as its eye.
 */
export const EYE_PARAMS = 16;

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Where the lids leave the eye at horizontal position `u`: the visible band [bottom, top] in shape units, within the
 * eye's own height ±vmax there (at least |v|, so the edge's own width is never clamped). The upper lid comes down
 * (and slopes), the lower lid comes up (and rises in the middle); they never cross. With both lids open the band is
 * the whole height and the shape is unchanged.
 */
export function lidBand(u: number, p: ArrayLike<number>, o: number, v = 0): [number, number, number] {
  const n = Math.max(1.6, p[o + 8]);
  const vmax = Math.max(0.05, Math.abs(v), Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(u)), n)), 1 / n));
  const top = Math.min(vmax, 1 - 2 * p[o + 4] - p[o + 6] * u);
  const bottom = Math.min(Math.max(-vmax, -1 + 2 * p[o + 5] + p[o + 7] * (1 - u * u)), top - 0.05);
  return [vmax, Math.max(top, -vmax + 0.05), bottom];
}

/**
 * CPU reference of the GPU eyes position (render/physics/eyes.ts evaluates the identical expression). `params` are
 * EYE_PARAMS × 2 floats; `clock` gives the grains their slow shimmer.
 */
/** The share of the edge's width that is left on a shape of this half width: all of it up to 0.5, then less. */
export const edgeNarrowing = (halfWidth: number) => Math.min(1, 0.5 / Math.max(1e-3, halfWidth)) ** 2;

/**
 * Grain size by the size of the shape: smaller features (an eye inside a face, a mouth) are drawn with finer grains, a
 * full-size eye with its own, and a head with larger ones, so its long outline reads as a line.
 */
export const fineness = (halfWidth: number) => Math.max(0.62, Math.min(1, 0.5 + 0.5 * halfWidth / 0.26)) + 0.3 * Math.max(0, Math.min(1, (halfWidth - 0.6) / 0.3));

export function eyesPoint(layout: EyesLayout, index: number, params: ArrayLike<number>, clock = 0): { position: [number, number, number]; tone: number; kind: number; eye: number; role: number; grain: number } {
  if (params.length < EYE_PARAMS * 2) throw new Error("invalid-eye-params");
  const i = index * 4;
  const packed = Math.round(layout.bind[i]);
  const kind = packed % 8, slot = Math.floor(packed / 8) % 8, eye = slot % 2, role = slot >> 1;
  const angle = layout.bind[i + 1], radius = layout.bind[i + 2], tone = layout.bind[i + 3];
  const jitter = layout.local[i], phase = layout.local[i + 1];
  const o = ((slot + 1) * EYE_PARAMS <= params.length ? slot : eye) * EYE_PARAMS, p = params;
  const [cx, cy, hw, hh] = [p[o], p[o + 1], p[o + 2], p[o + 3]];
  const n = Math.max(1.6, p[o + 8]), bend = p[o + 9], tilt = p[o + 10];
  const edge = kind === EYE_KINDS.edge;
  // The point in shape space, a fill grain breathing very slightly in place.
  const [cu, cv] = contour(angle, n);
  // (A large outline — a head — keeps a line as fine as an eye's: the edge's width does not grow with the shape.)
  const inside = edge ? 1 + (radius - 1) * edgeNarrowing(hw) : radius * (1 + Math.sin(clock * 1.1 + phase) * 0.012 * p[o + 14]);
  // v0.29: a hollow head — its fill grains gathered onto the outline.
  const hollow = !edge && role === FACE_ROLES.head && params.length >= FACE_FLOATS ? p[FACE_WAVE + 3] : 0;
  const r = inside + (1 + (radius / EYE_GEOMETRY.fillRadius - 0.5) * HEAD_RING - inside) * hollow;
  const u = cu * r, v = cv * r;
  // The lids: the visible band at u, and the shape squashed into it.
  const [vmax, top, bottom] = lidBand(u, p, o, v);
  const squash = bottom + (v + vmax) / (2 * vmax) * (top - bottom);
  // An edge grain on a lid line glows a little more as the eye closes (the lid is the line you see).
  const closed = 1 - smoothstep(0.15, 0.75, (top - bottom) / (2 * vmax));
  // Into the world: sized, bent into an arc (the ends stay, the middle lifts), tilted about the eye's centre.
  // v0.26: the head's wave (a flower, a star, a blob), about its centre.
  const wave = role === FACE_ROLES.head && params.length >= FACE_FLOATS ? 1 + p[FACE_WAVE + 1] * Math.cos(p[FACE_WAVE] * angle + p[FACE_WAVE + 2]) : 1;
  const lx = u * hw * (1 + p[o + 15] * squash) * wave, ly = (squash * hh + bend * (1 - Math.min(1, u * u))) * wave;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const x = cx + lx * c - ly * s, y = cy + lx * s + ly * c;
  const z = EYE_GEOMETRY.depth * Math.max(0, 1 - u * u - squash * squash) + jitter;
  // The fill is lit a little from above (friendly, not glassy); the edge glows a little more as the lids close.
  const light = tone * p[o + 11] * (edge ? p[o + 12] * (1 + closed * 0.2) : p[o + 13] * (0.93 + v * 0.09));
  return { position: [x, y, z], tone: Math.max(0, Math.min(1, light)), kind, eye, role, grain: (edge ? EYE_GEOMETRY.edgeGrain : EYE_GEOMETRY.fillGrain) * fineness(hw) };
}
