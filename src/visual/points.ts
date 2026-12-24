import { subjectMap } from "./image";
import { HERITAGE_OVAL, ovalMask } from "./oval";
import { sceneParticles } from "./scene3d/sample";
import { validScene } from "./scene3d/validate";
import type { HeightFieldTarget, MapTarget, ModelTarget, PlateTarget, PointLayoutTarget, Raster, Raster2DTarget, StrokesTarget, VisualTarget } from "./types";
import { Sand } from "../audio/chladni/sand";
import { createExperiment } from "../physics/experiments";
import { frameBounds, mapWorldPoint } from "./geo/map";
import { rasterizePolygon } from "./heightfield";

/**
 * VisualTarget → particle rest positions and tones. This is the only place the body learns a shape,
 * and it does not care where the target came from. Every sampler draws from a stable random sequence,
 * so every quality-tier prefix still shows the whole visual.
 */
export interface TargetPoints {
  positions: Float32Array;
  tones: Float32Array;
  /**
   * Writing targets only (v0.4.3): each grain's reveal key — stroke index + its fraction along the stroke (≥ 0), −1 for
   * a grain that is always shown (a guide), −2 for the pen's own cluster (its position is an offset from the pen tip).
   */
  keys?: Float32Array;
  /**
   * Model targets only (v0.9): each grain's own colour, linear RGB (3 floats), already lit by its baked light — shown when
   * the model is in its original colours; in Aion's silver the grain's tone is used as for every other visual.
   */
  colors?: Float32Array;
}

export function createTargetPoints(target: VisualTarget, count: number): TargetPoints {
  switch (target.kind) {
    case "raster2d": return rasterPoints(target, count);
    case "points": return layoutPoints(target, count);
    case "heightfield": return heightFieldPoints(target, count);
    // A 3D scene is validated again here: the renderer never builds geometry it has not checked.
    case "mesh3d": return sceneParticles(validScene(target.scene), count);
    case "map": return mapPoints(target, count);
    case "strokes": return strokePoints(target, count);
    case "model": return modelPoints(target, count);
    case "plate": return platePoints(target, count);
    // v0.31: an experiment as it begins; the playback then runs it.
    case "phenomenon": { const experiment = createExperiment(target.name, target.setting, count); return { positions: experiment.positions, tones: experiment.tones }; }
    default: throw new Error("invalid-target");
  }
}

/**
 * v0.30: sand strewn evenly on a plate, as before any sound (the playback then moves it). The same grains, in the same
 * order, as render/sandPlayback.ts starts from, so nothing jumps when the plate begins to sound.
 */
export const PLATE_SCALE = 1.12;
export function sandPlaces(sand: Sand, out: Float32Array): Float32Array {
  for (let i = 0; i < sand.count; i++) {
    out[i * 3] = sand.at[i * 2] * PLATE_SCALE; out[i * 3 + 1] = sand.at[i * 2 + 1] * PLATE_SCALE;
    // A thin layer: each grain at its own small height, so the plate has a little depth when the body breathes.
    out[i * 3 + 2] = ((i * 2654435761 >>> 0) / 4294967296 - 0.5) * 0.02;
  }
  return out;
}
function platePoints(target: PlateTarget, count: number): TargetPoints {
  if (target.shape !== "square" && target.shape !== "drum") throw new Error("invalid-target");
  const sand = new Sand(count, target.shape), positions = sandPlaces(sand, new Float32Array(count * 3)), tones = new Float32Array(count);
  // The edge of the plate is a quiet line; the sand is bright.
  for (let i = 0; i < count; i++) tones[i] = sand.isEdge(i) ? 0.5 : 0.78 + ((i * 40503 >>> 0) % 1000) / 1000 * 0.2;
  return { positions, tones };
}

function validateRaster(image: Raster) {
  const { width, height, data } = image;
  if (!(width >= 2 && height >= 2) || width * height > 512 * 512 || !(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
    throw new Error("invalid-raster");
  }
}
const luminance = (data: Uint8ClampedArray, i: number) => (data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722) / 255;
const random = (initial: number) => { let seed = initial; return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; };
/** Index of the first cumulative weight above `pick` (binary search). */
function pickCell(distribution: Float64Array, pick: number) {
  let lo = 0, hi = distribution.length - 1;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (distribution[mid] <= pick) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * - portrait: luminance-weighted density, vignette, shallow luminance relief and photographic tones.
 * - object: density follows what differs from the background (with a little luminance and edge), so a
 *   dark car on a white floor is drawn as the car, not as the floor; photographic tones.
 * - glyph: alpha-weighted density with edge emphasis, a thin volumetric slab and even tones.
 * - logo: like glyph (alpha silhouette, no vignette, thin slab), with even density, strong outline and
 *   colour-boundary edges so inner details of a mark survive, and tones from the mark's own contrast.
 * - emoji: see emojiPoints().
 * - ink: see inkPoints().
 */
function rasterPoints(target: Raster2DTarget, count: number): TargetPoints {
  const image = target.raster;
  validateRaster(image);
  if (target.style === "emoji") return emojiPoints(image, count);
  if (target.style === "ink") return inkPoints(image, count);
  if (target.style === "portrait" && target.frame === "oval") return heritagePoints(image, count);
  const { width, height, data } = image;
  const { style } = target;
  const glyph = style === "glyph", logo = style === "logo";
  const length = width * height;
  const tone = new Float32Array(length), distribution = new Float64Array(length);
  const subject = style === "object" ? subjectMap(image) : null;
  let total = 0;
  for (let i = 0; i < length; i++) tone[i] = glyph || logo ? data[i * 4 + 3] / 255 : luminance(data, i);
  // Logo tones come from the mark's own luminance range; a one-colour mark gets even light like a glyph.
  let lumLow = 1, lumHigh = 0;
  if (logo) for (let i = 0; i < length; i++) if (tone[i] > 0.35) { const l = luminance(data, i); lumLow = Math.min(lumLow, l); lumHigh = Math.max(lumHigh, l); }
  const lumSpread = lumHigh - lumLow;
  for (let i = 0; i < length; i++) {
    const edge = Math.abs(tone[i] - tone[Math.max(0, i - 1)]) + Math.abs(tone[i] - tone[Math.max(0, i - width)]);
    if (logo) {
      const l = luminance(data, i);
      const inner = Math.abs(l - luminance(data, Math.max(0, i - 1))) + Math.abs(l - luminance(data, Math.max(0, i - width)));
      total += tone[i] > 0.35 ? 1 + edge * 1.5 + inner * 1.2 : 0;
    } else if (glyph) {
      total += tone[i] > 0.35 ? Math.pow(tone[i], 1.5) + edge * 0.6 : 0;
    } else {
      const x = ((i % width) / (width - 1) - 0.5) * 2;
      const y = (Math.floor(i / width) / (height - 1) - 0.5) * 2;
      const alpha = data[i * 4 + 3] / 255;
      if (subject) {
        // A soft superelliptic edge: busy photo backgrounds dissolve into the body instead of ending in a box.
        const r = Math.pow(Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(y), 4), 0.25);
        const vignette = Math.max(0, Math.min(1, (1.08 - r) / 0.4));
        total += (0.01 + Math.pow(subject[i], 1.3) * 0.9 + Math.pow(tone[i], 1.6) * 0.25 + edge * 0.5) * vignette * alpha;
      } else {
        const vignette = Math.max(0, Math.min(1, (1.22 - Math.hypot(x * 0.85, y * 0.85)) / 0.24));
        total += (0.015 + Math.pow(tone[i], 1.6) + edge * 0.4) * vignette * alpha;
      }
    }
    distribution[i] = total;
  }
  if (total < 0.01) throw new Error("empty-raster");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const aspect = width / height;
  // Portraits are sized by height; glyph rows and objects by width so wide things stay large.
  const h = glyph ? Math.min(2, 3.2 / aspect) : logo ? Math.min(2.6, 3.4 / aspect) : style === "object" ? Math.min(3.3, 3.5 / aspect) : 3.6 / Math.max(1, aspect);
  const w = h * aspect;
  const next = random(glyph ? 0x61f7 : logo ? 0x10a0 : 0x7e51a);
  for (let i = 0; i < count; i++) {
    const cell = pickCell(distribution, next() * total);
    const x = ((cell % width + next()) / width - 0.5) * w;
    const y = (0.5 - (Math.floor(cell / width) + next()) / height) * h;
    const value = tone[cell];
    if (glyph) {
      // A shallow slab gives letters body without blurring their outline from the front.
      positions.set([x, y, (next() - 0.5) * 0.16], i * 3);
      tones[i] = 0.62 + next() * 0.3;
    } else if (logo) {
      positions.set([x, y, (next() - 0.5) * 0.12], i * 3);
      tones[i] = lumSpread < 0.15 ? 0.66 + next() * 0.26 : 0.34 + 0.6 * (luminance(data, cell) - lumLow) / lumSpread;
    } else {
      // Shallow relief only: luminance is not reconstructed depth.
      positions.set([x, y, (value - 0.5) * 0.17 + (next() - 0.5) * 0.07], i * 3);
      tones[i] = subject ? 0.14 + Math.pow(value, 1.1) * 0.78 : 0.08 + Math.pow(value, 1.15) * 0.82;
    }
  }
  return { positions, tones };
}

/**
 * A heritage portrait: the photograph inside the oval of HERITAGE_OVAL (the raster is already 3:4, so the oval is
 * inscribed in it and nothing is stretched), drawn with portrait sampling — luminance and edges, a gentle weight
 * toward the face — fading over the oval's last few percent, and a fine silver outline of particles with a faint
 * second ring just outside it, lit a little from the upper left like polished metal. Nothing outside the oval.
 * Every particle chooses photograph or outline from the same stable sequence, so every quality tier shows both.
 */
function heritagePoints(image: Raster, count: number): TargetPoints {
  const { width, height, data } = image;
  const length = width * height;
  const tone = new Float32Array(length), distribution = new Float64Array(length);
  for (let i = 0; i < length; i++) tone[i] = luminance(data, i);
  const inside: number[] = [];
  for (let i = 0; i < length; i += 3) {
    if (ovalMask(((i % width + 0.5) / width - 0.5) * 2, (0.5 - (Math.floor(i / width) + 0.5) / height) * 2) > 0.5) inside.push(i);
  }
  const sorted = inside.map(i => tone[i]).sort((a, b) => a - b);
  const quantile = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  let drawing = false;
  if (quantile(0.25) > 0.4) {
    // A light ground covers most of the oval: a drawing or engraving on paper (Leonardo's red-chalk self-portrait).
    // Its likeness is the ink, so particles follow how far each pixel is from the paper's colour (darker only),
    // and the lines become light on Aion's dark stage.
    const channel = (k: number) => { const values = inside.map(i => data[i * 4 + k]).sort((a, b) => a - b); return values[values.length >> 1] ?? 255; };
    const paper = [channel(0), channel(1), channel(2)], paperLight = luminance(new Uint8ClampedArray([...paper, 255]), 0);
    for (let i = 0; i < length; i++) {
      const distance = Math.hypot(data[i * 4] - paper[0], data[i * 4 + 1] - paper[1], data[i * 4 + 2] - paper[2]) / 255;
      tone[i] = Math.pow(Math.min(1, distance / 0.3), 0.85) * (luminance(data, i) < paperLight + 0.03 ? 1 : 0.25);
    }
    drawing = true;
  } else {
    // Old photographs are often faded: their tones inside the oval are stretched between the 3rd and 97th
    // percentiles, so the likeness carries the particles rather than the paper's tint.
    const low = quantile(0.03), high = quantile(0.97);
    if (high - low > 0.05) for (let i = 0; i < length; i++) tone[i] = Math.max(0, Math.min(1, (tone[i] - low) / (high - low)));
  }
  let total = 0;
  for (let i = 0; i < length; i++) {
    const col = i % width, row = Math.floor(i / width);
    const x = ((col + 0.5) / width - 0.5) * 2, y = (0.5 - (row + 0.5) / height) * 2;
    const mask = ovalMask(x, y);
    if (mask > 0) {
      const edge = Math.abs(tone[i] - tone[Math.max(0, i - 1)]) + Math.abs(tone[i] - tone[Math.max(0, i - width)]);
      // Faces sit in the upper middle of a portrait: a soft preference there keeps them crisp against the background.
      const face = Math.exp(-(x * x) / 0.5 - ((y - 0.22) * (y - 0.22)) / 0.7);
      total += (0.02 + Math.pow(tone[i], 1.5) + edge * (drawing ? 1.4 : 0.55)) * mask * (0.6 + 0.4 * face) * (data[i * 4 + 3] / 255);
    }
    distribution[i] = total;
  }
  if (total < 0.01) throw new Error("empty-raster");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const aspect = width / height;
  const h = 3.6 / Math.max(1, aspect), w = h * aspect;
  const next = random(0x0a1e);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  // Arc-length weighting: an ellipse's angle parameter crowds its flatter sides, so angles are drawn by speed.
  const speed = (t: number) => Math.hypot(Math.sin(t) * w, Math.cos(t) * h);
  const fastest = Math.max(w, h);
  for (let i = 0; i < count; i++) {
    if (next() < HERITAGE_OVAL.outline) {
      let t = next() * Math.PI * 2;
      while (next() * fastest > speed(t)) t = next() * Math.PI * 2;
      const bevel = next() < HERITAGE_OVAL.bevel;
      const r = (bevel ? HERITAGE_OVAL.bevelRadius : 1) + gaussian() * (bevel ? 0.0016 : 0.0022);
      const sheen = 0.84 + 0.16 * Math.cos(t - 2.2);
      positions.set([Math.cos(t) * r * w / 2, Math.sin(t) * r * h / 2, gaussian() * 0.01], i * 3);
      tones[i] = Math.min(1, (bevel ? 0.26 + next() * 0.1 : 0.6 + next() * 0.2) * sheen);
      continue;
    }
    const cell = pickCell(distribution, next() * total);
    const x = ((cell % width + next()) / width - 0.5) * w;
    const y = (0.5 - (Math.floor(cell / width) + next()) / height) * h;
    const value = tone[cell];
    const fade = Math.sqrt(ovalMask(x / w * 2, y / h * 2));
    positions.set([x, y, (value - 0.5) * 0.15 + (next() - 0.5) * 0.05], i * 3);
    tones[i] = (0.08 + Math.pow(value, 1.15) * 0.82) * (0.55 + 0.45 * fade);
  }
  return { positions, tones };
}

/** Neighbour offsets for emoji edges: one and two pixels in each direction, so thin features get a visible band. */
const EMOJI_NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const;

/**
 * An emoji (a system-font glyph on transparency) is a source shape, not a sticker: the body keeps its
 * own particles and light. Density follows alpha, so transparent pixels get nothing and there is no
 * background box or vignette. On top of an even fill (so flat areas stay readable), the silhouette and
 * the colour/luminance boundaries inside it get extra weight, so 😊 keeps its eyes and mouth and ❤️ its
 * outline. Tones come from the emoji's own luminance range, lifted a little on edges; Z is a thin slab
 * with a hint of luminance relief. Sized so one emoji reads clearly on the stage.
 */
function emojiPoints(image: Raster, count: number): TargetPoints {
  const { width, height, data } = image;
  const length = width * height;
  const alpha = new Float32Array(length), lum = new Float32Array(length), edge = new Float32Array(length);
  let lumLow = 1, lumHigh = 0;
  for (let i = 0; i < length; i++) {
    alpha[i] = data[i * 4 + 3] / 255;
    lum[i] = luminance(data, i);
    if (alpha[i] > 0.5) { lumLow = Math.min(lumLow, lum[i]); lumHigh = Math.max(lumHigh, lum[i]); }
  }
  const colour = (a: number, b: number) =>
    (Math.abs(data[a * 4] - data[b * 4]) + Math.abs(data[a * 4 + 1] - data[b * 4 + 1]) + Math.abs(data[a * 4 + 2] - data[b * 4 + 2])) / 765;
  const distribution = new Float64Array(length);
  let total = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (alpha[i] > 0.3) {
      let silhouette = 0, inner = 0;
      for (const [dx, dy] of EMOJI_NEIGHBOURS) {
        const nx = x + dx, ny = y + dy;
        const j = ny * width + nx;
        const outside = nx < 0 || ny < 0 || nx >= width || ny >= height;
        silhouette = Math.max(silhouette, alpha[i] - (outside ? 0 : alpha[j]));
        if (!outside && alpha[j] > 0.3) inner = Math.max(inner, Math.abs(lum[i] - lum[j]) + colour(i, j) * 0.8);
      }
      silhouette = Math.min(1, Math.max(0, silhouette) * 1.4);
      inner = Math.min(1, inner * 2.5);
      edge[i] = Math.max(silhouette, inner);
      total += alpha[i] * (0.55 + silhouette * 2.2 + inner * 3);
    }
    distribution[i] = total;
  }
  if (total < 0.01) throw new Error("empty-raster");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const aspect = width / height;
  const h = Math.min(2.5, 3.2 / aspect), w = h * aspect;
  const spread = lumHigh - lumLow;
  const next = random(0xe3017);
  for (let i = 0; i < count; i++) {
    const cell = pickCell(distribution, next() * total);
    const x = ((cell % width + next()) / width - 0.5) * w;
    const y = (0.5 - (Math.floor(cell / width) + next()) / height) * h;
    const level = spread < 0.12 ? 0.7 : Math.max(0, Math.min(1, (lum[cell] - lumLow) / spread));
    positions.set([x, y, (next() - 0.5) * 0.12 + (level - 0.5) * 0.05], i * 3);
    tones[i] = Math.min(1, (spread < 0.12 ? 0.66 : 0.3 + 0.6 * level) + edge[cell] * 0.12 + (next() - 0.5) * 0.06);
  }
  return { positions, tones };
}

/**
 * A procedural ink form (painted by visual-forms/geometry/ink.ts): alpha is how much of the body
 * belongs there, read continuously, so a pale wash is a sparse veil of particles and a full stroke is dense;
 * RGB is the tone. Boundaries between different densities (the S-curve of a yin-yang, the edge of a brush
 * stroke) get extra weight so shapes stay crisp even where one side is sparse. A thin, calm slab in which
 * brighter ink sits very slightly forward.
 */
function inkPoints(image: Raster, count: number): TargetPoints {
  const { width, height, data } = image;
  const length = width * height;
  const density = new Float32Array(length), edge = new Float32Array(length), distribution = new Float64Array(length);
  for (let i = 0; i < length; i++) density[i] = data[i * 4 + 3] / 255;
  let total = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, d = density[i];
    if (d > 0.01) {
      const around = [x > 0 ? density[i - 1] : 0, x < width - 1 ? density[i + 1] : 0, y > 0 ? density[i - width] : 0, y < height - 1 ? density[i + width] : 0];
      edge[i] = Math.min(1, Math.max(...around.map(value => Math.abs(d - value))) * 1.6);
      total += Math.pow(d, 1.15) + edge[i] * d * 1.2;
    }
    distribution[i] = total;
  }
  if (total < 0.01) throw new Error("empty-raster");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const aspect = width / height;
  const h = Math.min(2.9, 3.3 / aspect), w = h * aspect;
  const next = random(0x1a4c);
  for (let i = 0; i < count; i++) {
    const cell = pickCell(distribution, next() * total);
    const x = ((cell % width + next()) / width - 0.5) * w;
    const y = (0.5 - (Math.floor(cell / width) + next()) / height) * h;
    const light = data[cell * 4] / 255;
    positions.set([x, y, (next() - 0.5) * 0.1 + (light - 0.5) * 0.06], i * 3);
    tones[i] = Math.max(0, Math.min(1, 0.1 + light * 0.84 + edge[cell] * 0.05 + (next() - 0.5) * 0.06));
  }
  return { positions, tones };
}

/** How far normalized layout coordinates (-1..1) reach on the stage, and the bounds a layout must respect. */
export const pointLayoutLimits = { scale: 1.6, points: 4096, strokes: 1024, vertices: 16384 };

function validateLayout(target: PointLayoutTarget) {
  const layout = target.layout;
  const finite = (...values: number[]) => values.every(Number.isFinite);
  const within = (value: number) => Math.abs(value) <= 1.05;
  const unit = (value: number) => value >= 0 && value <= 1;
  if (!layout || !Array.isArray(layout.points) || !Array.isArray(layout.strokes) || !(layout.dust >= 0 && layout.dust <= 0.8)
    || layout.points.length > pointLayoutLimits.points || layout.strokes.length > pointLayoutLimits.strokes) throw new Error("invalid-layout");
  let vertices = 0;
  for (const p of layout.points) {
    if (!finite(p.x, p.y, p.weight, p.radius, p.tone) || !within(p.x) || !within(p.y) || !(p.weight >= 0)
      || !(p.radius > 0 && p.radius <= 0.5) || !unit(p.tone)) throw new Error("invalid-layout");
  }
  for (const s of layout.strokes) {
    if (!Array.isArray(s.points) || s.points.length < 4 || s.points.length % 2 || !finite(...s.points, s.width, s.weight, s.tone)
      || !s.points.every(within) || !(s.width > 0 && s.width <= 0.3) || !(s.weight >= 0) || !unit(s.tone)) throw new Error("invalid-layout");
    vertices += s.points.length / 2;
  }
  if (vertices > pointLayoutLimits.vertices) throw new Error("invalid-layout");
}

/**
 * A point layout drawn directly in particles. Each particle picks a component in proportion to its weight
 * (a point, a stroke segment by its length, or the background dust), always from the same random sequence,
 * so every quality tier is a prefix of the same picture.
 * - celestial: a point is a luminous core (a 2D Gaussian over its radius) that dims outward and sits at its
 *   own depth, so stars read as separate lights in space; strokes are fine Gaussian lines at medium light;
 *   the dust is a deep field of faint grains behind the figure, fading out from the centre with no edge,
 *   with a few slightly brighter ones, like distant stars.
 */
function layoutPoints(target: PointLayoutTarget, count: number): TargetPoints {
  validateLayout(target);
  const { points, strokes, dust } = target.layout;
  const segments: { ax: number; ay: number; bx: number; by: number; width: number; tone: number }[] = [];
  const weights: number[] = [];
  for (const p of points) weights.push(p.weight);
  for (const s of strokes) {
    for (let k = 2; k < s.points.length; k += 2) {
      const [ax, ay, bx, by] = [s.points[k - 2], s.points[k - 1], s.points[k], s.points[k + 1]];
      segments.push({ ax, ay, bx, by, width: s.width, tone: s.tone });
      weights.push(s.weight * Math.hypot(bx - ax, by - ay));
    }
  }
  const content = weights.reduce((sum, value) => sum + value, 0);
  if (!(content > 1e-6)) throw new Error("empty-layout");
  weights.push(content * dust / (1 - dust));
  const distribution = new Float64Array(weights.length);
  let total = 0;
  weights.forEach((value, i) => { total += value; distribution[i] = total; });
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const next = random(0x5ca1e);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  // Each point's own depth, fixed by its index: stars at different distances sway apart as the body breathes.
  const depth = (index: number) => (Math.abs(Math.sin(index * 12.9898 + 4.1414) * 43758.5453) % 1 - 0.5) * 0.5;
  const { scale } = pointLayoutLimits;
  for (let i = 0; i < count; i++) {
    const pick = pickCell(distribution, next() * total);
    let x: number, y: number, z: number, tone: number;
    if (pick < points.length) {
      const p = points[pick];
      const dx = gaussian() * p.radius * 0.5, dy = gaussian() * p.radius * 0.5;
      const falloff = Math.min(1, Math.hypot(dx, dy) / p.radius);
      x = p.x + dx; y = p.y + dy;
      z = depth(pick) + gaussian() * p.radius * 0.25;
      tone = p.tone * (1 - 0.5 * falloff) + (next() - 0.5) * 0.06;
    } else if (pick < points.length + segments.length) {
      const s = segments[pick - points.length];
      const t = next(), length = Math.hypot(s.bx - s.ax, s.by - s.ay) || 1;
      const offset = gaussian() * s.width * 0.5;
      x = s.ax + (s.bx - s.ax) * t - (s.by - s.ay) / length * offset;
      y = s.ay + (s.by - s.ay) * t + (s.bx - s.ax) / length * offset;
      z = (next() - 0.5) * 0.05;
      tone = s.tone * (0.82 + next() * 0.3);
    } else {
      // Behind the figure, thinning out with no edge: tones are linear light, so these stay near black.
      const r = Math.min(1.25, Math.abs(gaussian()) * 0.55), angle = next() * Math.PI * 2;
      x = Math.cos(angle) * r; y = Math.sin(angle) * r * 0.8;
      z = -0.2 - next() * 0.9;
      tone = 0.006 + 0.07 * Math.pow(next(), 6);
    }
    positions.set([x * scale, y * scale, z], i * 3);
    tones[i] = Math.max(0, Math.min(1, tone));
  }
  return { positions, tones };
}

/** Terrain is laid on a ground plane tilted back from the viewer, so height reads as upward relief. */
export const terrainLayout = { width: 3.6, depth: 4, tilt: 0.9, height: 0.8 };

/** A point of the ground plane: `u` across (0 west … 1 east), `v` down the grid (0 north … 1 south), `h` its height (0…1). */
function terrainPlace(u: number, v: number, h: number, groundW: number, groundD: number, lift: number): [number, number, number] {
  const cos = Math.cos(terrainLayout.tilt), sin = Math.sin(terrainLayout.tilt);
  const px = (u - 0.5) * groundW, pv = (0.5 - v) * groundD, pz = h * lift;
  return [px, pv * cos + pz * sin - lift * sin * 0.3, -pv * sin + pz * cos];
}

/**
 * Where a place on the grid stands on the stage — the same ground plane, tilt and height the sampler gives the
 * particles there (heights bilinear between cells), raised by `above` (world units) for a marker standing on it.
 */
export function terrainWorldPoint(field: HeightFieldTarget["field"], u: number, v: number, above = 0): [number, number, number] {
  const { width: W, height: H, values, aspect, relief } = field;
  const ground = Math.min(terrainLayout.width, terrainLayout.depth * aspect);
  const lift = terrainLayout.height * relief;
  const gx = Math.max(0, Math.min(W - 1, u * W - 0.5)), gy = Math.max(0, Math.min(H - 1, v * H - 0.5));
  const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = gx - x0, fy = gy - y0;
  const value = (x: number, y: number) => values[y * W + x] ?? 0;
  const h = (value(x0, y0) * (1 - fx) + value(x1, y0) * fx) * (1 - fy) + (value(x0, y1) * (1 - fx) + value(x1, y1) * fx) * fy;
  return terrainPlace(u, v, h + above / Math.max(1e-6, lift), ground, ground / aspect, lift);
}

function validateField(target: HeightFieldTarget) {
  const f = target.field;
  if (!f || !(f.width >= 2 && f.height >= 2) || f.width * f.height > 256 * 256 || !(f.values instanceof Float32Array)
    || f.values.length !== f.width * f.height || (f.mask && f.mask.length !== f.values.length)
    || !(f.aspect > 0.05 && f.aspect < 20) || !(f.relief >= 0 && f.relief <= 1)) throw new Error("invalid-heightfield");
  for (let i = 0; i < f.values.length; i++) if (!(f.values[i] >= 0 && f.values[i] <= 1)) throw new Error("invalid-heightfield");
}

/**
 * 2.5D sampling. X/Y keep the grid's geographic layout on a ground plane; Z is the normalized height
 * times the relief. Particles are spread evenly over the surface (a little denser on steep ground so
 * ridges read) with bilinear height between cells, so there is no terracing. Tones are hillshading
 * lit from the north-west, varied by style: terrain, relief (stronger shading), topography (contour
 * bands) or heightmap (plain height).
 */
function heightFieldPoints(target: HeightFieldTarget, count: number): TargetPoints {
  validateField(target);
  const { width: W, height: H, values, mask, aspect, relief } = target.field;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && (!mask || mask[y * W + x] === 1);
  const at = (x: number, y: number, fallback: number) => inside(x, y) ? values[y * W + x] : fallback;
  const ground = Math.min(terrainLayout.width, terrainLayout.depth * aspect);
  const groundW = ground, groundD = ground / aspect;
  const lift = terrainLayout.height * relief;
  const slope = new Float32Array(W * H);
  const distribution = new Float64Array(W * H);
  let total = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (inside(x, y)) {
      const v = values[i];
      const dx = (at(x + 1, y, v) - at(x - 1, y, v)) * lift / (2 * groundW / W);
      const dy = (at(x, y + 1, v) - at(x, y - 1, v)) * lift / (2 * groundD / H);
      slope[i] = Math.min(1, Math.hypot(dx, dy));
      total += 1 + slope[i] * 1.2;
    }
    distribution[i] = total;
  }
  if (total < 1) throw new Error("empty-heightfield");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  const next = random(0x3e1f);
  // Light from the north-west, above: the classic cartographic hillshade direction.
  const light = [-0.55, 0.55, 0.63];
  const style = target.style;
  for (let i = 0; i < count; i++) {
    const cell = pickCell(distribution, next() * total);
    const cx = cell % W, cy = Math.floor(cell / W);
    const fx = next(), fy = next();
    const v = values[cell];
    // Bilinear height towards the neighbours in the jitter direction (outside cells hold this one's height).
    const nx = fx < 0.5 ? cx - 1 : cx + 1, ny = fy < 0.5 ? cy - 1 : cy + 1;
    const tx = Math.abs(fx - 0.5), ty = Math.abs(fy - 0.5);
    const top = v + (at(nx, cy, v) - v) * tx, bottom = at(cx, ny, v) + (at(nx, ny, v) - at(cx, ny, v)) * tx;
    const h = top + (bottom - top) * ty;
    positions.set(terrainPlace((cx + fx) / W, (cy + fy) / H, h, groundW, groundD, lift), i * 3);
    // Surface normal from the height gradient in ground units (x east, y north, z up).
    const gx = (at(cx + 1, cy, v) - at(cx - 1, cy, v)) * lift / (2 * groundW / W);
    const gy = -(at(cx, cy + 1, v) - at(cx, cy - 1, v)) * lift / (2 * groundD / H);
    const norm = Math.hypot(gx, gy, 1);
    const shade = Math.max(0, (-gx * light[0] - gy * light[1] + light[2]) / norm);
    let tone: number;
    switch (style) {
      case "relief": tone = 0.1 + shade * 0.8 + h * 0.1; break;
      case "heightmap": tone = 0.12 + h * 0.85; break;
      case "topography": {
        const band = Math.abs((h * 10) % 1 - 0.5) > 0.42 ? 0.22 : 0;
        tone = 0.14 + shade * 0.42 + h * 0.24 + band;
        break;
      }
      default: tone = 0.16 + shade * 0.5 + h * 0.3;
    }
    tones[i] = Math.max(0, Math.min(1, tone));
  }
  return { positions, tones };
}

/** A map's layers and their share of the particles, light and depth (redistributed when a layer is empty). */
export const MAP_LAYERS = {
  focus: { share: 0.32, tone: 0.9, width: 0.006, z: 0.03 },
  fill: { share: 0.3, tone: 0.25, z: 0 },
  borders: { share: 0.16, tone: 0.62, width: 0.004, z: 0.02 },
  context: { share: 0.12, tone: 0.3, width: 0.004, z: -0.03 },
  contextFill: { share: 0.1, tone: 0.07, z: -0.04 },
} as const;

/** A map drawn in particles: bright outlines, the borders between members, a veil of land, faint neighbours. */
function mapPoints(target: MapTarget, count: number): TargetPoints {
  const map = target.map;
  if (!map || !Array.isArray(map.focus) || !Array.isArray(map.fill)) throw new Error("invalid-map");
  const bounds = frameBounds(map.frame);
  const next = random(0x6e0a9);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  /** Strokes: segments weighted by length. */
  const strokes = (lines: number[][]) => {
    const segments: number[] = [], weights: number[] = [];
    let total = 0;
    for (const line of lines) for (let k = 2; k < line.length; k += 2) {
      total += Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
      segments.push(line[k - 2], line[k - 1], line[k], line[k + 1]); weights.push(total);
    }
    const cumulative = Float64Array.from(weights);
    return { total, pick: () => {
      const i = pickCell(cumulative, next() * total);
      const t = next();
      return [segments[i * 4] + (segments[i * 4 + 2] - segments[i * 4]) * t, segments[i * 4 + 1] + (segments[i * 4 + 3] - segments[i * 4 + 1]) * t, segments[i * 4 + 2] - segments[i * 4], segments[i * 4 + 3] - segments[i * 4 + 1]];
    } };
  };
  /** Areas: an even-odd raster of the rings over the frame, sampled cell by cell. */
  const areas = (rings: number[][]) => {
    const side = 220, w = Math.max(8, Math.round(side * Math.min(1, bounds.x / bounds.y))), h = Math.max(8, Math.round(side * Math.min(1, bounds.y / bounds.x)));
    const toGrid = (x: number, y: number): [number, number] => [(x + bounds.x) / (2 * bounds.x) * w, (bounds.y - y) / (2 * bounds.y) * h];
    const mask = rasterizePolygon(rings.map(ring => { const out: [number, number][] = []; for (let k = 0; k < ring.length; k += 2) out.push(toGrid(ring[k], ring[k + 1])); return out; }), w, h);
    const cells: number[] = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) cells.push(i);
    return { total: cells.length, pick: () => {
      const cell = cells[Math.floor(next() * cells.length)];
      return [((cell % w + next()) / w) * 2 * bounds.x - bounds.x, bounds.y - ((Math.floor(cell / w) + next()) / h) * 2 * bounds.y];
    } };
  };
  const layers = {
    focus: strokes(map.focus), borders: strokes(map.borders), context: strokes(map.context),
    fill: areas(map.fill), contextFill: areas(map.contextFill),
  };
  const names = Object.keys(MAP_LAYERS) as (keyof typeof MAP_LAYERS)[];
  const shares: number[] = names.map(name => layers[name].total > 0 ? MAP_LAYERS[name].share : 0);
  const sum = shares.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error("empty-map");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let r = next() * sum, layer = names[0];
    for (let k = 0; k < names.length; k++) { r -= shares[k]; if (r <= 0 && shares[k] > 0) { layer = names[k]; break; } }
    const spec = MAP_LAYERS[layer];
    let x: number, y: number;
    if ("width" in spec) {
      const [px, py, dx, dy] = layers[layer as "focus" | "borders" | "context"].pick();
      const length = Math.hypot(dx, dy) || 1, offset = gaussian() * spec.width;
      x = px - dy / length * offset; y = py + dx / length * offset;
    } else {
      [x, y] = layers[layer as "fill" | "contextFill"].pick();
    }
    const [wx, wy, wz] = mapWorldPoint(x, y, spec.z + (next() - 0.5) * 0.02);
    positions.set([wx, wy, wz], i * 3);
    tones[i] = Math.max(0, Math.min(1, spec.tone * (0.85 + next() * 0.3)));
  }
  return { positions, tones };
}

/** Writing targets (v0.4.3): their scale on the stage (as point layouts), the pen's and the guides' shares of grains. */
export const strokeLayout = { scale: 1.6, pen: 0.03, guides: 0.05, penSpread: 0.022, strokes: 160, guideLines: 160, vertices: 60_000, extent: 1.75 };

/** Reveal keys of grains that are not part of a stroke. */
export const WRITING_KEYS = { guide: -1, pen: -2 } as const;

function validateStrokes(target: StrokesTarget) {
  const finite = (values: readonly number[]) => values.every(value => Number.isFinite(value) && Math.abs(value) <= strokeLayout.extent);
  const { strokes, guides } = target;
  if (!Array.isArray(strokes) || !strokes.length || strokes.length > strokeLayout.strokes || !Array.isArray(guides) || guides.length > strokeLayout.guideLines) {
    throw new Error("invalid-strokes");
  }
  let vertices = 0;
  for (const stroke of strokes) {
    if (!Array.isArray(stroke.path) || stroke.path.length < 4 || stroke.path.length % 2 || !finite(stroke.path)
      || !stroke.width.every(w => w > 0 && w <= 0.3)) throw new Error("invalid-strokes");
    vertices += stroke.path.length / 2;
    if (stroke.outline) for (const ring of stroke.outline) {
      if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 || !finite(ring)) throw new Error("invalid-strokes");
      vertices += ring.length / 2;
    }
  }
  for (const guide of guides) {
    if (!Array.isArray(guide) || guide.length < 4 || guide.length % 2 || !finite(guide)) throw new Error("invalid-strokes");
    vertices += guide.length / 2;
  }
  if (vertices > strokeLayout.vertices) throw new Error("invalid-strokes");
}

/** Radical inverse in a base (Halton sequences). */
const radicalInverse = (index: number, base: number) => {
  let result = 0, fraction = 1 / base;
  for (let i = index; i > 0; i = Math.floor(i / base)) { result += (i % base) * fraction; fraction /= base; }
  return result;
};

/**
 * One stroke's region for sampling (v0.4.4): a true outline as scanline spans (exact horizontally, rows of ≈ 0.003),
 * or a pen line with round ends. `inside` tests a point; `key` is how far along the median its nearest point lies.
 */
interface StrokeRegion {
  box: [number, number, number, number];
  area: number;
  inside(x: number, y: number): boolean;
  /** Fraction (0…1) along the stroke's median of the point nearest (x, y). */
  key(x: number, y: number): number;
}

function medianIndex(path: readonly number[]) {
  const n = path.length / 2, cumulative = new Float64Array(n);
  for (let i = 1; i < n; i++) cumulative[i] = cumulative[i - 1] + Math.hypot(path[i * 2] - path[i * 2 - 2], path[i * 2 + 1] - path[i * 2 - 1]);
  const total = cumulative[n - 1] || 1;
  /** The nearest point on the median: its fraction along it and its distance. */
  return (x: number, y: number): { u: number; distance: number; segment: number; t: number } => {
    let best = Infinity, u = 0, segment = 0, at = 0;
    for (let i = 1; i < n; i++) {
      const ax = path[i * 2 - 2], ay = path[i * 2 - 1], dx = path[i * 2] - ax, dy = path[i * 2 + 1] - ay, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < best) { best = d; u = (cumulative[i - 1] + (cumulative[i] - cumulative[i - 1]) * t) / total; segment = i; at = t; }
    }
    return { u, distance: best, segment, t: at };
  };
}

function outlineRegion(rings: readonly number[][], path: readonly number[]): StrokeRegion {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, signed = 0;
  for (const ring of rings) for (let i = 0, n = ring.length / 2; i < n; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1], j = (i + 1) % n;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    signed += x * ring[j * 2 + 1] - ring[j * 2] * y;
  }
  const rows = Math.max(16, Math.min(480, Math.ceil((y1 - y0) / 0.003)));
  const rowHeight = (y1 - y0) / rows || 1;
  // For each row, where its centre line crosses the outline (even-odd spans).
  const spans: Float64Array[] = [];
  for (let r = 0; r < rows; r++) {
    const y = y0 + (r + 0.5) * rowHeight, xs: number[] = [];
    for (const ring of rings) for (let i = 0, n = ring.length / 2, j = n - 1; i < n; j = i++) {
      const yi = ring[i * 2 + 1], yj = ring[j * 2 + 1];
      if ((yi > y) !== (yj > y)) xs.push(ring[i * 2] + (y - yi) * (ring[j * 2] - ring[i * 2]) / (yj - yi));
    }
    spans.push(Float64Array.from(xs.sort((a, b) => a - b)));
  }
  const near = medianIndex(path);
  return {
    box: [x0, y0, x1, y1], area: Math.abs(signed) / 2,
    inside(x, y) {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      const row = spans[Math.min(rows - 1, Math.floor((y - y0) / rowHeight))];
      let crossings = 0;
      for (let i = 0; i < row.length && row[i] <= x; i++) crossings++;
      return crossings % 2 === 1;
    },
    key: (x, y) => near(x, y).u,
  };
}

function penRegion(path: readonly number[], width: readonly [number, number]): StrokeRegion {
  const half = Math.max(width[0], width[1]) / 2;
  const [x0, y0, x1, y1] = path.reduce((b, v, i) => i % 2 ? [b[0], Math.min(b[1], v), b[2], Math.max(b[3], v)] : [Math.min(b[0], v), b[1], Math.max(b[2], v), b[3]],
    [Infinity, Infinity, -Infinity, -Infinity]);
  const near = medianIndex(path);
  let length = 0;
  for (let i = 2; i < path.length; i += 2) length += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
  return {
    box: [x0 - half, y0 - half, x1 + half, y1 + half], area: length * (width[0] + width[1]) / 2 + Math.PI * half * half,
    // A round pen: within half its (tapering) width of the centre line, round at both ends.
    inside(x, y) { const n = near(x, y); return n.distance <= (width[0] + (width[1] - width[0]) * n.u) / 2; },
    key: (x, y) => near(x, y).u,
  };
}

/**
 * Writing strokes drawn in particles (v0.4.4). Each stroke's grains fill its region evenly — a Chinese stroke's true
 * outline, or a round pen line — in proportion to its area, so ink density is the same everywhere and the finished
 * symbol has the source's exact shape (no centre line with a constant width). Each grain carries its reveal key: the
 * stroke's index plus how far along the stroke's median its nearest point lies, so the reveal follows the pen through
 * curves, turns and hooks. Where a stroke crosses an earlier one its grains are dimmer, so crossings do not glare. A few
 * grains form the pen's small cluster of light and a few the faint guides.
 *
 * Deterministic and progressive: a golden-ratio sequence chooses the stroke and a per-stroke Halton sequence the place,
 * so every quality tier is an even prefix of the same writing. Sampled once per target; nothing is resampled per frame.
 */
function strokePoints(target: StrokesTarget, count: number): TargetPoints {
  validateStrokes(target);
  const { strokes, guides } = target;
  const regions = strokes.map(stroke => stroke.outline?.length ? outlineRegion(stroke.outline, stroke.path) : penRegion(stroke.path, stroke.width));
  const guideSegments: number[][] = [];
  const guideWeights: number[] = [];
  for (const guide of guides) for (let k = 2; k < guide.length; k += 2) {
    const segment = [guide[k - 2], guide[k - 1], guide[k], guide[k + 1]];
    guideSegments.push(segment); guideWeights.push(Math.hypot(segment[2] - segment[0], segment[3] - segment[1]));
  }
  const cumulative = (values: number[]) => { const out = new Float64Array(values.length); let sum = 0; values.forEach((v, i) => { sum += v; out[i] = sum; }); return out; };
  const strokeDistribution = cumulative(regions.map(region => Math.max(1e-6, region.area))), guideDistribution = cumulative(guideWeights);
  const strokeTotal = strokeDistribution[strokeDistribution.length - 1] ?? 0, guideTotal = guideDistribution[guideDistribution.length - 1] ?? 0;
  if (!(strokeTotal > 0)) throw new Error("invalid-strokes");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count), keys = new Float32Array(count);
  const next = random(0x57a0e);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const { scale, pen, penSpread } = strokeLayout;
  const guideShare = guideTotal > 0 ? strokeLayout.guides : 0;
  const drawn = new Uint32Array(regions.length);
  let ink = 0;
  for (let i = 0; i < count; i++) {
    const role = next();
    if (role < pen) {
      // The pen: a small, dense cluster around the tip (the renderer adds the tip).
      positions.set([gaussian() * penSpread, gaussian() * penSpread, 0.04 + gaussian() * penSpread * 0.5], i * 3);
      tones[i] = 0.9 + next() * 0.1;
      keys[i] = WRITING_KEYS.pen;
    } else if (role < pen + guideShare) {
      const g = guideSegments[pickCell(guideDistribution, next() * guideTotal)];
      const t = next();
      positions.set([(g[0] + (g[2] - g[0]) * t) * scale, (g[1] + (g[3] - g[1]) * t) * scale, -0.06 + (next() - 0.5) * 0.02], i * 3);
      tones[i] = 0.1 + next() * 0.06;
      keys[i] = WRITING_KEYS.guide;
    } else {
      // Which stroke: a golden-ratio sequence through the strokes' areas. Where: the stroke's own Halton sequence, kept inside it.
      const s = pickCell(strokeDistribution, ((0.5 + ink++ * 0.6180339887498949) % 1) * strokeTotal);
      const region = regions[s], [bx0, by0, bx1, by1] = region.box;
      let x = 0, y = 0, found = false;
      for (let tries = 0; tries < 96 && !found; tries++) {
        const h = ++drawn[s] + 409 * s;
        x = bx0 + (bx1 - bx0) * radicalInverse(h, 2);
        y = by0 + (by1 - by0) * radicalInverse(h, 3);
        found = region.inside(x, y);
      }
      if (!found) { const p = strokes[s].path; x = p[0]; y = p[1]; }
      let tone = 0.82 + next() * 0.16;
      // Crossings: already lit by an earlier stroke, so this stroke's grains there are dimmer.
      for (let e = 0; e < s; e++) {
        const b = regions[e].box;
        if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && regions[e].inside(x, y)) { tone *= 0.55; break; }
      }
      tone *= strokes[s].emphasis ?? 1;
      positions.set([x * scale, y * scale, (next() - 0.5) * 0.03], i * 3);
      tones[i] = tone;
      keys[i] = s + Math.min(0.999, Math.max(0, region.key(x, y)));
    }
  }
  return { positions, tones, keys };
}

const srgbLinear = (value: number) => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };

/**
 * A converted model (v0.9): its particles as they are (already area-sampled and ordered to match the sphere's grains, so
 * grain i forms point i). Silver tone: the baked light, darkened where the model itself is dark (eyes, markings, a
 * mouth), so the character reads without colour. Original colour: the model's own colour under the same light. A body
 * with more grains than the model has particles doubles them up with a little jitter rather than inventing shape.
 */
export function modelPoints(target: ModelTarget, count: number, frame?: Float32Array): TargetPoints {
  const source = target.particles, n = source.count, from = frame ?? source.positions;
  if (!(n > 0) || from.length < n * 3 || source.colors.length < n * 3 || source.shade.length < n) throw new Error("invalid-model");
  const positions = new Float32Array(count * 3), tones = new Float32Array(count), colors = new Float32Array(count * 3);
  const next = random(0x6d0de1);
  for (let i = 0; i < count; i++) {
    const j = i < n ? i : Math.floor(next() * n), jitter = i < n ? 0 : 0.008;
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = from[j * 3 + k] + (jitter ? (next() - 0.5) * jitter : 0);
    const r = source.colors[j * 3], g = source.colors[j * 3 + 1], b = source.colors[j * 3 + 2];
    const light = source.shade[j] / 255;
    const value = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
    tones[i] = Math.min(1, light * (0.3 + 0.7 * Math.pow(value, 0.75)) * 1.05);
    // A little more saturation (the renderer's tone mapping and bloom wash bright colours out) and a little lift, so
    // dark-but-not-black colours stay visible on Aion's dark stage.
    const lr = srgbLinear(r), lg = srgbLinear(g), lb = srgbLinear(b), luma = lr * 0.2126 + lg * 0.7152 + lb * 0.0722;
    colors[i * 3] = Math.max(0, luma + (lr - luma) * 1.3) * light + 0.01;
    colors[i * 3 + 1] = Math.max(0, luma + (lg - luma) * 1.3) * light + 0.01;
    colors[i * 3 + 2] = Math.max(0, luma + (lb - luma) * 1.3) * light + 0.01;
  }
  return { positions, tones, colors };
}
