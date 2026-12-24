import { cloud, orbitalNamed, type Cloud } from "./hydrogen";
import { alignment, arrange, FILINGS, filings, MAGNET_LAYOUTS, type Filings, type MagnetLayout } from "./magnets";
import { seeded } from "./random";
import { detections, ELECTRON_SLITS, SLIT_MODES, slitReach, type SlitMode } from "./slits";

/**
 * Experiments Aion's particles perform (v0.31): each is a real phenomenon in which the particles are the thing itself —
 * the places an electron is found, the electrons arriving at a screen, iron filings on a sheet of paper. An experiment
 * owns one place and one tone per grain, in the body's frame (x right, y up, z towards the viewer, about −1.2…1.2),
 * and moves the places as its time passes. The same name, setting and number of grains always give the same
 * experiment, so the target the body forms and the playback that then moves it agree grain for grain.
 */
export const PHENOMENA = ["orbital", "slits", "filings"] as const;
export type PhenomenonName = typeof PHENOMENA[number];

export interface Experiment {
  name: PhenomenonName;
  count: number;
  /** x, y, z per grain. */
  positions: Float32Array;
  /** 0…1 per grain; they do not change while the experiment runs. */
  tones: Float32Array;
  /** `dt` seconds pass. Returns whether any grain moved. */
  step(dt: number): boolean;
  /** Numbers that say how far it has got, for diagnostics and tests. */
  report(): Record<string, number>;
}

/** Every `STRUCTURE`-th grain draws the apparatus (a barrier, a screen's frame, a magnet's outline): so every prefix of the grains has its share. */
const STRUCTURE = 12;

/** Grains strewn evenly along polylines (flat x, y each) in proportion to their length × weight; returns their places in order. */
function along(lines: { points: number[]; weight?: number }[], count: number, random: () => number, spread = 0.006): Float32Array {
  const out = new Float32Array(count * 2), segments: [number, number, number, number, number][] = [];
  let total = 0;
  for (const line of lines) for (let i = 0; i + 3 < line.points.length; i += 2) {
    const length = Math.hypot(line.points[i + 2] - line.points[i], line.points[i + 3] - line.points[i + 1]) * (line.weight ?? 1);
    if (length > 0) { total += length; segments.push([line.points[i], line.points[i + 1], line.points[i + 2], line.points[i + 3], total]); }
  }
  for (let k = 0; k < count; k++) {
    const want = (k + random()) / count * total;
    let low = 0, high = segments.length - 1;
    while (low < high) { const mid = (low + high) >> 1; if (segments[mid][4] < want) low = mid + 1; else high = mid; }
    const segment = segments[low] ?? [0, 0, 0, 0, 0], t = random();
    out[k * 2] = segment[0] + (segment[2] - segment[0]) * t + (random() - 0.5) * spread;
    out[k * 2 + 1] = segment[1] + (segment[3] - segment[1]) * t + (random() - 0.5) * spread;
  }
  return out;
}

// ── The hydrogen atom's electron cloud ────────────────────────────────────────────────────────────────────────────────

/** The radius that holds 95 % of the electron is drawn this large. */
export const CLOUD_SCALE = 1.04;
/** Each second this share of the points is drawn again: a point is one measurement of where the electron is, and the next finds it elsewhere. */
export const CLOUD_REDRAWN = 0.22;

function orbitalExperiment(setting: string, count: number): Experiment {
  const orbital = orbitalNamed(setting) ?? orbitalNamed("3dz2")!, drawn: Cloud = cloud(orbital, count), scale = CLOUD_SCALE / drawn.extent;
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  // The orbital's axis stands upright: its z is the body's y.
  const place = (i: number) => { positions[i * 3] = drawn.at[i * 3] * scale; positions[i * 3 + 1] = drawn.at[i * 3 + 2] * scale; positions[i * 3 + 2] = drawn.at[i * 3 + 1] * scale; };
  for (let i = 0; i < count; i++) {
    place(i);
    // The two signs of the wave: one bright, one dim.
    const grain = ((i * 40503) >>> 0) % 1000 / 1000;
    tones[i] = drawn.sign[i] > 0 ? 0.86 + grain * 0.14 : 0.52 + grain * 0.12;
  }
  let owed = 0, cursor = 0, redrawn = 0;
  return {
    name: "orbital", count, positions, tones,
    step(dt) {
      owed += CLOUD_REDRAWN * count * Math.min(0.1, dt);
      let moved = false;
      while (owed >= 1) {
        owed -= 1;
        // (A stride coprime to any count walks through every grain.)
        cursor = (cursor + 7919) % count;
        // A grain keeps its sign of the wave (its tone), so it is drawn again within its own lobes.
        if (drawn.redraw(cursor, drawn.sign[cursor])) { place(cursor); moved = true; redrawn++; }
      }
      return moved;
    },
    report: () => ({ n: orbital.n, l: orbital.l, m: orbital.m, extent: drawn.extent, scale, redrawn }),
  };
}

// ── The double slit ───────────────────────────────────────────────────────────────────────────────────────────────────

export const SLIT_SCENE = {
  /** The screen (seen face-on, at the top): its half width and its lower and upper edges. */
  screen: { half: 1.06, bottom: 0.02, top: 1.04 },
  /** The barrier (seen from above, below the screen) and its slits; the electron gun under it. */
  barrier: { y: -0.52, half: 0.6, slit: 0.1, gap: 0.05 },
  gun: { y: -1.02, radius: 0.055, rim: 0.014 },
  /** Seconds before the first electron, and until the last; the count rises as the cube of the time, so the first come one by one. */
  wait: 1.2, duration: 26, power: 3,
  /** Seconds an electron whose path is known takes from the gun through its slit to the screen. */
  flight: 0.55,
} as const;

function slitExperiment(setting: string, count: number): Experiment {
  const mode: SlitMode = (SLIT_MODES as readonly string[]).includes(setting) ? setting as SlitMode : "two";
  const scene = SLIT_SCENE, random = seeded(count * 13 + SLIT_MODES.indexOf(mode) + 5);
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const structure = Math.ceil(count / STRUCTURE), electrons = count - structure;
  // The apparatus: the screen's frame, the barrier with its open slits, and — when the slits are watched — a detector at each.
  const { half, bottom, top } = scene.screen, b = scene.barrier, open = mode === "one" ? [-1] : [-1, 1];
  const barrier: number[][] = [], edges = [-b.half, ...[-1, 1].flatMap(side => open.includes(side) ? [side * b.slit - b.gap / 2, side * b.slit + b.gap / 2] : []).sort((p, q) => p - q), b.half];
  for (let i = 0; i + 1 < edges.length; i += 2) barrier.push([edges[i], b.y, edges[i + 1], b.y]);
  const ring = (cx: number, cy: number, r: number) => Array.from({ length: 13 }, (_, k) => [cx + r * Math.cos(k * Math.PI / 6), cy + r * Math.sin(k * Math.PI / 6)]).flat();
  const drawn = along([
    { points: [-half, bottom, half, bottom, half, top, -half, top, -half, bottom], weight: 0.55 },
    ...barrier.map(points => ({ points, weight: 2.2 })),
    ...(mode === "watched" ? open.map(side => ({ points: ring(side * (b.slit + 0.11), b.y + 0.07, 0.035), weight: 2 })) : []),
  ], structure, random);
  // Where each electron lands, and when it is fired.
  const landing = detections(ELECTRON_SLITS, mode, electrons, count), reach = slitReach(ELECTRON_SLITS);
  const lands = new Float32Array(electrons * 2), from = new Float32Array(electrons * 2), slit = new Int8Array(electrons), fired = new Float32Array(electrons);
  const known = mode !== "two";
  for (let k = 0; k < electrons; k++) {
    lands[k * 2] = landing[k] / reach * (half - 0.02); lands[k * 2 + 1] = bottom + 0.03 + random() * (top - bottom - 0.06);
    // The electrons wait in the gun: a small ring that thins as they leave.
    const r = scene.gun.radius + (random() - 0.5) * scene.gun.rim, turn = random() * Math.PI * 2;
    from[k * 2] = r * Math.cos(turn); from[k * 2 + 1] = scene.gun.y + r * Math.sin(turn);
    slit[k] = mode === "one" ? -1 : random() < 0.5 ? -1 : 1;
    fired[k] = scene.wait + scene.duration * Math.pow((k + 1) / electrons, 1 / scene.power);
  }
  // Grain i is the apparatus when i is a multiple of STRUCTURE, an electron otherwise: `electron[i]` is its number, or −1.
  const electron = new Int32Array(count);
  let s = 0, e = 0;
  for (let i = 0; i < count; i++) {
    if (i % STRUCTURE === 0 && s < structure) {
      electron[i] = -1; positions[i * 3] = drawn[s * 2]; positions[i * 3 + 1] = drawn[s * 2 + 1]; tones[i] = 0.5; s++;
    } else if (e < electrons) {
      electron[i] = e; positions[i * 3] = from[e * 2]; positions[i * 3 + 1] = from[e * 2 + 1]; tones[i] = 0.82 + (((i * 40503) >>> 0) % 1000) / 1000 * 0.18; e++;
    } else { electron[i] = -1; positions[i * 3] = drawn[0]; positions[i * 3 + 1] = drawn[1]; tones[i] = 0.5; }
    positions[i * 3 + 2] = (((i * 2654435761) >>> 0) % 1000 / 1000 - 0.5) * 0.02;
  }
  const grainOf = new Int32Array(electrons);
  for (let i = 0; i < count; i++) if (electron[i] >= 0) grainOf[electron[i]] = i;
  let time = 0, landed = 0;
  /** Electrons numbered below `done` have landed and lie still. */
  let done = 0;
  return {
    name: "slits", count, positions, tones,
    step(dt) {
      const before = time;
      time += Math.min(0.1, dt);
      let moved = false;
      for (let k = done; k < electrons && fired[k] <= time; k++) {
        const i = grainOf[k] * 3, age = time - fired[k];
        if (!known || age >= scene.flight) {
          // Unwatched, an electron has no path: it is simply found at one point of the screen.
          positions[i] = lands[k * 2]; positions[i + 1] = lands[k * 2 + 1];
          if (k === done) done++;
        } else {
          // Its slit is known, so it did take a path: from the gun through that slit to the screen.
          const sx = slit[k] * b.slit, t = age / scene.flight, first = 0.36;
          if (t < first) { const u = t / first; positions[i] = from[k * 2] + (sx - from[k * 2]) * u; positions[i + 1] = from[k * 2 + 1] + (b.y - from[k * 2 + 1]) * u; }
          else { const u = (t - first) / (1 - first); positions[i] = sx + (lands[k * 2] - sx) * u; positions[i + 1] = b.y + (lands[k * 2 + 1] - b.y) * u; }
        }
        moved = true;
      }
      landed = done;
      return moved || before === 0;
    },
    report() {
      // The fringes' visibility among the electrons that have landed: 2⟨cos(2π d s / λ)⟩ — 1 for the full pattern, 0 without interference.
      let sum = 0;
      for (let k = 0; k < landed; k++) sum += Math.cos(2 * Math.PI * ELECTRON_SLITS.separation * landing[k] / ELECTRON_SLITS.wavelength);
      return { electrons, landed, time, visibility: landed ? 2 * sum / landed : 0, mode: SLIT_MODES.indexOf(mode) };
    },
  };
}

// ── Iron filings ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const FILING_SCENE = {
  /** Seconds the filings lie as they were sprinkled, and between two taps of the paper. */
  wait: 0.9, tap: 0.13,
  /** The least share of its length a filing shows (over a pole it stands on end). */
  upright: 0.14,
} as const;

const LETTERS: Record<"N" | "S", number[]> = {
  N: [-0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5],
  S: [0.5, 0.32, 0.25, 0.5, -0.25, 0.5, -0.5, 0.28, -0.25, 0.04, 0.25, -0.04, 0.5, -0.28, 0.25, -0.5, -0.25, -0.5, -0.5, -0.32],
};

function filingExperiment(setting: string, count: number): Experiment {
  const layout: MagnetLayout = (MAGNET_LAYOUTS as readonly string[]).includes(setting) ? setting as MagnetLayout : "bar";
  const arrangement = arrange(layout), random = seeded(count * 17 + MAGNET_LAYOUTS.indexOf(layout) + 9);
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  // Each filing is drawn by a few grains in a row: more of them when there are many grains.
  const perFiling = count >= 20000 ? 6 : count >= 8000 ? 5 : 4;
  const structure = Math.ceil(count / STRUCTURE), number = Math.floor((count - structure) / perFiling);
  const filed: Filings = filings(arrangement, number);
  const size = 0.085;
  const drawn = along([
    ...arrangement.outlines.map(points => ({ points })),
    ...arrangement.marks.map(mark => ({ points: LETTERS[mark.pole].map((v, i) => (i % 2 ? mark.y : mark.x) + v * size), weight: 2.5 })),
  ], count - number * perFiling, random, 0.004);
  // Grain i: the magnets' outline when i is a multiple of STRUCTURE (and the few left over), otherwise grain `part` of filing `of`.
  const of = new Int32Array(count), part = new Float32Array(count);
  let s = 0, f = 0;
  for (let i = 0; i < count; i++) {
    if ((i % STRUCTURE === 0 && s < structure) || f >= number * perFiling) {
      of[i] = -1; positions[i * 3] = drawn[s * 2]; positions[i * 3 + 1] = drawn[s * 2 + 1]; positions[i * 3 + 2] = 0.03; tones[i] = 1; s++;
    } else {
      of[i] = Math.floor(f / perFiling); part[i] = (f % perFiling) / (perFiling - 1) - 0.5; f++;
      tones[i] = 0.5 + (((of[i] * 40503) >>> 0) % 1000) / 1000 * 0.3;
    }
  }
  const place = () => {
    for (let i = 0; i < count; i++) {
      const k = of[i];
      if (k < 0) continue;
      const reach = part[i] * FILINGS.length * Math.max(FILING_SCENE.upright, filed.flat[k]);
      positions[i * 3] = filed.x[k] + Math.cos(filed.angle[k]) * reach; positions[i * 3 + 1] = filed.y[k] + Math.sin(filed.angle[k]) * reach;
    }
  };
  place();
  let time = 0, next: number = FILING_SCENE.wait;
  return {
    name: "filings", count, positions, tones,
    step(dt) {
      time += Math.min(0.1, dt);
      if (filed.taps >= FILINGS.taps || time < next) return false;
      filed.tap(); next = time + FILING_SCENE.tap;
      place();
      return true;
    },
    report: () => ({ filings: number, taps: filed.taps, aligned: alignment(filed), layout: MAGNET_LAYOUTS.indexOf(layout), time }),
  };
}

export function createExperiment(name: PhenomenonName, setting: string, count: number): Experiment {
  if (!(count > 0)) throw new Error("invalid-target");
  switch (name) {
    case "orbital": return orbitalExperiment(setting, count);
    case "slits": return slitExperiment(setting, count);
    case "filings": return filingExperiment(setting, count);
    default: throw new Error("invalid-target");
  }
}
