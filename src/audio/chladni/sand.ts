import type { PlateField, PlateShape } from "./plate";

/**
 * The sand on the plate (v0.30). A grain on a vibrating plate is thrown about where the plate moves and left alone
 * where it does not: each moment it hops a random way, as far as the plate's motion under it is large — and not at all
 * where that motion is below what lifts a grain. Nothing pulls the grains to the nodal lines; they end up there
 * because that is where hopping stops. That is all this does, for every grain, every frame.
 *
 * Coordinates are the plate's own: [−1, 1]² (a drum: the unit disc). A small share of the grains never moves: it lies
 * along the plate's edge, so the plate can be seen before the sand has drawn anything.
 */
export const SAND = {
  /** How far a grain hops in a sixtieth of a second where the plate moves most (a share of the plate's half width). */
  hop: 0.12,
  /** A hop grows with the plate's motion to this power: below 1, a grain near a line still makes its way onto it. */
  reach: 0.6,
  /** Motion below this (a share of the plate's largest) does not lift a grain: the width of a line of sand. */
  rest: 0.035,
  /** The least a thrown grain travels (a share of a full hop). */
  least: 0.09,
  /** The share of the grains that marks the plate's edge. */
  edge: 0.07,
};

/** A drum's sand lies within this share of its radius. */
const HOOP = 0.955;
/** 1024 directions round the circle (a grain's hop takes one). */
const DIRECTIONS = Float32Array.from({ length: 2048 }, (_, k) => k % 2 === 0 ? Math.cos((k >> 1) / 1024 * Math.PI * 2) : Math.sin((k >> 1) / 1024 * Math.PI * 2));
const lcg = (seed: number) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

/** The plate's motion at a point, from its field (bilinear; 0 outside it). */
export function amplitudeAt(field: PlateField, x: number, y: number): number {
  const n = field.size, fx = (x + 1) / 2 * (n - 1), fy = (y + 1) / 2 * (n - 1);
  if (!(fx >= 0 && fy >= 0 && fx <= n - 1 && fy <= n - 1)) return 0;
  const ix = Math.min(n - 2, Math.floor(fx)), iy = Math.min(n - 2, Math.floor(fy)), tx = fx - ix, ty = fy - iy, a = field.amplitude, o = iy * n + ix;
  const v = (i: number) => Math.max(0, a[i]);
  return (v(o) * (1 - tx) + v(o + 1) * tx) * (1 - ty) + (v(o + n) * (1 - tx) + v(o + n + 1) * tx) * ty;
}

export class Sand {
  /** x, y of every grain (the plate's coordinates). */
  readonly at: Float32Array;
  /** The grains from here on mark the edge and never move. */
  readonly loose: number;
  private seed: number;

  constructor(readonly count: number, readonly shape: PlateShape, seed = 0x5a9d) {
    this.at = new Float32Array(count * 2);
    const scatter = lcg(seed);
    this.seed = (seed ^ 0x9e3779b9) >>> 0;
    // Every k-th grain is an edge grain, so any prefix of the grains (a lower quality tier) still shows the whole plate.
    const every = Math.max(2, Math.round(1 / SAND.edge));
    let loose = 0;
    for (let i = 0; i < count; i++) if (i % every !== every - 1) loose++;
    this.loose = loose;
    for (let i = 0; i < count; i++) {
      if (i % every === every - 1) {
        // Along the edge: round the rim of a drum, round the four sides of a square.
        const u = scatter();
        if (shape === "drum") { this.at[i * 2] = Math.cos(u * Math.PI * 2); this.at[i * 2 + 1] = Math.sin(u * Math.PI * 2); }
        else { const side = Math.floor(u * 4), t = (u * 4 - side) * 2 - 1; this.at[i * 2] = side === 0 ? t : side === 1 ? 1 : side === 2 ? -t : -1; this.at[i * 2 + 1] = side === 0 ? -1 : side === 1 ? t : side === 2 ? 1 : -t; }
        scatter();
      } else if (shape === "drum") { const r = Math.sqrt(scatter()) * HOOP, a = scatter() * Math.PI * 2; this.at[i * 2] = r * Math.cos(a); this.at[i * 2 + 1] = r * Math.sin(a); }
      else { this.at[i * 2] = (scatter() * 2 - 1) * 0.985; this.at[i * 2 + 1] = (scatter() * 2 - 1) * 0.985; }
    }
  }

  /** Whether grain `i` marks the edge. */
  isEdge(i: number) { const every = Math.max(2, Math.round(1 / SAND.edge)); return i % every === every - 1; }

  /** The sand strewn afresh, evenly, as before any sound. */
  strew(seed = 0x5a9d) { this.at.set(new Sand(this.count, this.shape, seed).at); }

  /**
   * `dt` seconds of the plate sounding: `field` is its motion, `drive` how hard it is driven (0…1: how loud the sound
   * is, times how strongly the plate answers that frequency). A weaker motion lifts grains only where the plate moves
   * most, and throws them less far; below a few percent nothing moves at all. Returns the share of the loose grains
   * that were thrown (0 when the sand has settled or nothing sounds).
   */
  step(field: PlateField | null, drive: number, dt: number): number {
    if (!field || !(drive > 0.02) || !(dt > 0)) return 0;
    const level = Math.min(1, drive);
    const reach = SAND.hop * level * Math.sqrt(Math.min(0.1, dt) * 60), at = this.at, drum = this.shape === "drum";
    // (What lifts a grain is an acceleration: at a share `level` of the full motion, a share 1 / level more of it is needed.)
    const every = Math.max(2, Math.round(1 / SAND.edge)), n = field.size, a = field.amplitude, half = (n - 1) / 2, last = n - 2, rest = SAND.rest / level, power = SAND.reach, least = SAND.least;
    let seed = this.seed, moved = 0;
    for (let i = 0; i < this.count; i++) {
      if (i % every === every - 1) continue;
      let x = at[i * 2], y = at[i * 2 + 1];
      // The plate's motion under the grain (bilinear in its field; inlined — this runs for every grain, every frame).
      const fx = (x + 1) * half, fy = (y + 1) * half;
      let ix = fx | 0, iy = fy | 0;
      if (ix > last) ix = last; if (iy > last) iy = last;
      const tx = fx - ix, ty = fy - iy, o = iy * n + ix;
      const v0 = a[o] > 0 ? a[o] : 0, v1 = a[o + 1] > 0 ? a[o + 1] : 0, v2 = a[o + n] > 0 ? a[o + n] : 0, v3 = a[o + n + 1] > 0 ? a[o + n + 1] : 0;
      const lift = (v0 + (v1 - v0) * tx) * (1 - ty) + (v2 + (v3 - v2) * tx) * ty - rest;
      if (lift <= 0) continue;
      // One random number: a direction (a table of 1024) and a length. A grain that is thrown at all is thrown a
      // real distance (`least`), so one at the edge of a line lands somewhere inside it — the lines fill, instead of
      // the sand stopping at their two edges.
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const turn = (seed >>> 22) * 2, far = reach * (Math.pow(lift, power) + least) * (0.4 + 1.2 * ((seed & 0x3fffff) / 4194304));
      x += DIRECTIONS[turn] * far; y += DIRECTIONS[turn + 1] * far;
      moved++;
      // The sand stays on the plate: a grain that would leave is turned back at the edge.
      // (A drum's sand is kept off its hoop — the outermost few percent, where a membrane held at its rim is always
      // nearly still and would otherwise take all the sand from the lines inside.)
      if (drum) { const r2 = x * x + y * y; if (r2 > HOOP * HOOP) { const r = Math.sqrt(r2), back = Math.max(0, 2 * HOOP - r) / r; x *= back; y *= back; } }
      else { if (x > 0.995) x = 1.99 - x; else if (x < -0.995) x = -1.99 - x; if (y > 0.995) y = 1.99 - y; else if (y < -0.995) y = -1.99 - y; }
      at[i * 2] = x; at[i * 2 + 1] = y;
    }
    this.seed = seed;
    return moved / Math.max(1, this.loose);
  }

  /** The share of the loose grains that lie where the plate is nearly still (its motion below `below`). */
  settled(field: PlateField, below = SAND.rest * 2): number {
    const every = Math.max(2, Math.round(1 / SAND.edge));
    let on = 0;
    for (let i = 0; i < this.count; i++) if (i % every !== every - 1 && amplitudeAt(field, this.at[i * 2], this.at[i * 2 + 1]) < below) on++;
    return on / Math.max(1, this.loose);
  }
}
