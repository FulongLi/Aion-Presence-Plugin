import { seeded } from "./random";

/**
 * Iron filings round magnets (v0.31). A bar magnetised along its length is, outside itself, exactly the field of two
 * sheets of magnetic pole — its end faces, one north and one south (the "pole" or Gilbert model) — and each sheet is
 * summed here from a small grid of point poles by Coulomb's law. The filings lie on a sheet of paper just above the
 * magnets: each is a short needle that turns to lie along the field in the paper's plane, and the tapping that makes
 * the picture lets them creep towards where the field is stronger.
 *
 * Units: lengths in the frame's own (the paper spans −1…1), fields relative to one another (a pole sheet of unit
 * strength); the picture does not depend on the magnet's actual strength, only the pattern's does on its shape.
 */
/** A pole face: a square sheet of pole, `width` on a side, standing on the table; its centre, the direction across it (radians) and its sign (north +1). */
export interface PoleFace { x: number; y: number; across: number; width: number; sign: 1 | -1 }

/** A point pole: where it is (x, y, z) and its strength (north positive). */
export type Pole = [number, number, number, number];

/** Point poles per side of a pole face. */
const FACE = 4;

/** The faces as point poles: each face FACE × FACE of them (the midpoint rule). */
export function poles(faces: readonly PoleFace[], grid = FACE): Pole[] {
  const out: Pole[] = [];
  for (const face of faces) {
    const c = Math.cos(face.across), s = Math.sin(face.across), share = face.sign * face.width * face.width / (grid * grid);
    for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) {
      const across = ((i + 0.5) / grid - 0.5) * face.width, up = ((j + 0.5) / grid - 0.5) * face.width;
      out.push([face.x + c * across, face.y + s * across, up, share]);
    }
  }
  return out;
}

/** The field at a point (Coulomb's law for poles: q r̂ / r²), into `out` as [Bx, By, Bz]. */
export function fieldAt(all: readonly Pole[], x: number, y: number, z: number, out: number[] = [0, 0, 0]): number[] {
  let bx = 0, by = 0, bz = 0;
  for (const pole of all) {
    const dx = x - pole[0], dy = y - pole[1], dz = z - pole[2], r2 = dx * dx + dy * dy + dz * dz, k = pole[3] / (r2 * Math.sqrt(r2));
    bx += k * dx; by += k * dy; bz += k * dz;
  }
  out[0] = bx; out[1] = by; out[2] = bz;
  return out;
}

/** The arrangements on show. */
export const MAGNET_LAYOUTS = ["bar", "attract", "repel", "horseshoe"] as const;
export type MagnetLayout = typeof MAGNET_LAYOUTS[number];

/** Magnets on the table: their pole faces (the physics), and for the picture their outlines (closed polylines, flat x, y) and where N and S are written. */
export interface Arrangement {
  layout: MagnetLayout;
  faces: PoleFace[];
  outlines: number[][];
  marks: { x: number; y: number; pole: "N" | "S" }[];
  /** The paper lies this far above the magnets' mid-plane: on top of them, plus a card's thickness. */
  height: number;
}

/** A straight bar: centre, length, width, and the direction its north pole points (radians from +x). */
function bar(x: number, y: number, length: number, width: number, angle: number): Pick<Arrangement, "faces" | "outlines" | "marks"> {
  const c = Math.cos(angle), s = Math.sin(angle), l = length / 2, w = width / 2;
  const corner = (a: number, b: number) => [x + c * a - s * b, y + s * a + c * b];
  return {
    faces: [{ x: x + c * l, y: y + s * l, across: angle + Math.PI / 2, width, sign: 1 }, { x: x - c * l, y: y - s * l, across: angle + Math.PI / 2, width, sign: -1 }],
    outlines: [[...corner(-l, -w), ...corner(l, -w), ...corner(l, w), ...corner(-l, w), ...corner(-l, -w)], [...corner(0, -w), ...corner(0, w)]],
    marks: [{ x: x + c * l * 0.55, y: y + s * l * 0.55, pole: "N" }, { x: x - c * l * 0.55, y: y - s * l * 0.55, pole: "S" }],
  };
}

export function arrange(layout: MagnetLayout): Arrangement {
  const width = layout === "bar" ? 0.2 : 0.17, height = width / 2 + 0.02;
  const join = (...parts: Pick<Arrangement, "faces" | "outlines" | "marks">[]): Arrangement =>
    ({ layout, height, faces: parts.flatMap(part => part.faces), outlines: parts.flatMap(part => part.outlines), marks: parts.flatMap(part => part.marks) });
  switch (layout) {
    case "bar": return join(bar(0, 0, 0.8, width, 0));
    // Unlike poles face each other across the gap: the field runs straight from one to the other.
    case "attract": return join(bar(-0.55, 0, 0.62, width, 0), bar(0.55, 0, 0.62, width, 0));
    // Like poles face each other: the fields push apart, and midway between them there is no field at all.
    case "repel": return join(bar(-0.55, 0, 0.62, width, 0), bar(0.55, 0, 0.62, width, Math.PI));
    // A horseshoe is a bar bent round: magnetised along its length, its only poles are its two ends, side by side.
    case "horseshoe": {
      const half = 0.3, top = 0.22, bend = -0.25, w = width / 2, outer: number[] = [], inner: number[] = [];
      for (let k = 0; k <= 24; k++) {
        const a = Math.PI + Math.PI * k / 24;
        outer.push((half + w) * Math.cos(a), bend + (half + w) * Math.sin(a)); inner.unshift((half - w) * Math.cos(a), bend + (half - w) * Math.sin(a));
      }
      // (unshift keeps x, y pairs reversed as pairs: rebuild the inner arc from right to left.)
      const back: number[] = [];
      for (let k = 24; k >= 0; k--) { const a = Math.PI + Math.PI * k / 24; back.push((half - w) * Math.cos(a), bend + (half - w) * Math.sin(a)); }
      return {
        layout, height,
        faces: [{ x: -half, y: top, across: 0, width, sign: 1 }, { x: half, y: top, across: 0, width, sign: -1 }],
        outlines: [[-half - w, top, ...outer, half + w, top, half - w, top, ...back, -half + w, top, -half - w, top]],
        marks: [{ x: -half, y: top - 0.2, pole: "N" }, { x: half, y: top - 0.2, pole: "S" }],
      };
    }
  }
}

export const FILINGS = {
  /** A filing's length. */
  length: 0.052,
  /** Taps of the paper, and how far a filing creeps at most in one (towards the stronger field). */
  taps: 24, creep: 0.006,
  /** A filing creeps only where the pull on it (the gradient of the field's strength squared) exceeds this. */
  friction: 1.2,
} as const;

export interface Filings {
  count: number;
  /** Per filing: its centre x, y and the direction it lies in (radians; a needle has no head, so within a half turn). */
  x: Float32Array; y: Float32Array; angle: Float32Array;
  /** The field's direction in the paper's plane at each filing, and how much of the field lies in that plane (0…1: over a pole a filing stands on end). */
  along: Float32Array; flat: Float32Array;
  /** One tap of the paper: the filings creep towards the stronger field and turn into it. Returns the share that crept. */
  tap(): number;
  taps: number;
}

/**
 * `count` filings sprinkled evenly on the paper (a disc of radius `reach`), lying any way; `tap()` then turns each
 * into the field and lets it creep. The same seed, the same sprinkle.
 */
export function filings(arrangement: Arrangement, count: number, reach = 1.12, seed = 1): Filings {
  const all = poles(arrangement.faces), height = arrangement.height, random = seeded(seed * 31337 + arrangement.faces.length);
  const x = new Float32Array(count), y = new Float32Array(count), angle = new Float32Array(count), along = new Float32Array(count), flat = new Float32Array(count), b = [0, 0, 0];
  const stride = [7919, 7907, 7901, 7883].find(prime => count % prime !== 0) ?? 1;
  for (let i = 0; i < count; i++) {
    // Evenly over the disc, jittered (a sunflower's seeds, then a small random step): no clumps, no grid.
    // (Numbered in a scrambled order, so that any first part of the filings still covers the whole paper.)
    const seat = (i * stride + 11) % count, r = reach * Math.sqrt((seat + 0.5) / count), turn = seat * 2.39996323;
    x[i] = r * Math.cos(turn) + (random() - 0.5) * 0.02; y[i] = r * Math.sin(turn) + (random() - 0.5) * 0.02;
    const out = Math.hypot(x[i], y[i]);
    if (out > reach) { x[i] *= reach / out; y[i] *= reach / out; }
    angle[i] = random() * Math.PI;
  }
  const measure = (i: number) => {
    fieldAt(all, x[i], y[i], height, b);
    const inPlane = Math.hypot(b[0], b[1]);
    along[i] = Math.atan2(b[1], b[0]); flat[i] = inPlane / (Math.hypot(inPlane, b[2]) || 1);
  };
  for (let i = 0; i < count; i++) measure(i);
  const squared = (px: number, py: number) => { fieldAt(all, px, py, height, b); return b[0] * b[0] + b[1] * b[1] + b[2] * b[2]; };
  const filed: Filings = {
    count, x, y, angle, along, flat, taps: 0,
    tap() {
      let crept = 0;
      const h = 0.01;
      for (let i = 0; i < count; i++) {
        // The pull on a filing (a small induced magnet) is along the gradient of B²; friction holds it where that is slight.
        const gx = (squared(x[i] + h, y[i]) - squared(x[i] - h, y[i])) / (2 * h), gy = (squared(x[i], y[i] + h) - squared(x[i], y[i] - h)) / (2 * h), pull = Math.hypot(gx, gy);
        if (pull > FILINGS.friction) {
          const step = FILINGS.creep * Math.min(1, (pull - FILINGS.friction) / (4 * FILINGS.friction)) / pull;
          x[i] += gx * step; y[i] += gy * step;
          const r = Math.hypot(x[i], y[i]);
          if (r > reach) { x[i] *= reach / r; y[i] *= reach / r; }
          crept++;
          measure(i);
        }
        // It turns into the field by the shorter way (a needle has no head).
        let turn = along[i] - angle[i];
        turn -= Math.PI * Math.round(turn / Math.PI);
        angle[i] += turn * 0.45;
      }
      filed.taps++;
      return crept / Math.max(1, count);
    },
  };
  return filed;
}

/** How well the filings lie along the field: the mean of |cos| of the angle between each and the field there (1: all aligned; 2/π ≈ 0.64: any way). */
export function alignment(filed: Filings): number {
  let sum = 0;
  for (let i = 0; i < filed.count; i++) sum += Math.abs(Math.cos(filed.angle[i] - filed.along[i]));
  return sum / filed.count;
}
