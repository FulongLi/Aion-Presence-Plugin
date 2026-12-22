import { besselJ, besselZeros, gaussLegendre, legendre, symmetricEigen } from "./linalg";

/**
 * Chladni figures (v0.30): what a vibrating plate does to the sand on it. Strew sand on a plate, make the plate sound
 * at one frequency, and the grains leave the places that move and gather where the plate stands still — its nodal
 * lines — in a figure that belongs to that frequency and that plate. This file is the plate: the physics that says
 * where it stands still.
 *
 * Two plates, each as physics has it:
 *
 *   square  A thin square plate with free edges, driven at its centre — Chladni's own. Kirchhoff plate theory; its
 *           modes are found by the Rayleigh–Ritz method (Ritz, 1909, for exactly this problem) in a basis of Legendre
 *           polynomials. Only modes symmetric about both axes can be moved from the centre, so only those are kept.
 *   drum    A circular membrane (a drum head) held at its rim, driven at a point off its centre. The wave equation's
 *           exact modes: Bessel functions J_m(α_mn r / a) cos mθ, at frequencies α_mn c / (2π a).
 *
 * What is computed for a frequency is the **forced response**: every mode answers, the more the nearer its own
 * frequency is, limited by a little damping — so at a resonance the figure is that mode's, and between two it is the
 * blend that a real plate shows. The idealisations are named in docs/CHLADNI.md (a thin, flat, uniform plate; small
 * motion; no air; the shaker as a point force).
 */
export type PlateShape = "square" | "drum";

/**
 * The plate's motion at one frequency: its amplitude on a square grid over [−1, 1]² (row-major, y up), as a share of
 * its largest (0…1; outside a drum: −1) — the figure — and `strength`: how hard the plate moves at all (its largest
 * acceleration for the same driving force), as a share of what it does at a typical resonance of its own (capped at
 * 1). Away from a resonance a plate hardly moves, and its sand lies where the last resonance left it.
 */
export interface PlateField { size: number; amplitude: Float32Array; strength: number }

export interface PlateMode {
  /** Its own frequency (Hz). */
  frequency: number;
  /** How strongly the driver moves it, relative to the strongest (0…1). */
  coupling: number;
  /** For the drum: nodal diameters and circles (m, n). */
  order?: [number, number];
}

export interface Plate {
  shape: PlateShape;
  /** What it is, in words (material and size), for the user. */
  description: string;
  /** The modes the driver can move, by frequency. */
  modes: PlateMode[];
  /** The amplitude of the steady motion when it is driven at `frequency` (Hz). */
  respond(frequency: number, size?: number): PlateField;
}

/**
 * How hard a plate moves at a typical resonance: the median of its motion (`raw`, any unit) at its most strongly
 * driven modes below 4 kHz. A plate's `strength` at a frequency is its motion there over this.
 */
function typical(modes: PlateMode[], raw: (frequency: number) => number): number {
  const strong = modes.filter(mode => mode.frequency < 4000).sort((a, b) => b.coupling - a.coupling).slice(0, 7).map(mode => raw(mode.frequency)).sort((a, b) => a - b);
  return strong[strong.length >> 1] || 1;
}

/** Damping ratio of every mode: a metal plate rings (a fraction of a percent); a little more keeps figures apart. */
export const PLATE_DAMPING = 0.008;
export const FIELD_SIZE = 97;

// ── The square plate ────────────────────────────────────────────────────────────────────────────────────────

export interface SquarePlateSpec { side: number; thickness: number; young: number; density: number; poisson: number; material: string }
/** A demonstration plate: aluminium, 240 mm square, 1 mm thick. */
export const ALUMINIUM_PLATE: SquarePlateSpec = { side: 0.24, thickness: 0.001, young: 69e9, density: 2700, poisson: 0.33, material: "aluminium" };

/**
 * The free square plate's modes of one symmetry, by Rayleigh–Ritz: `parity` says whether a mode is even or odd in x
 * and in y. Returns Leissa's frequency parameters λ = ω a² √(ρh / D), ascending, and for each the coefficients of the
 * mode in the basis φ_i(ξ) φ_j(η), φ_n = √((2n + 1) / 2) P_n (orthonormal on [−1, 1]), ξ = 2x / a.
 */
export function squarePlateModes(poisson: number, parity: ["even" | "odd", "even" | "odd"] = ["even", "even"], terms = 10): { lambda: Float64Array; vectors: Float64Array; degrees: [number[], number[]]; terms: number } {
  const degrees = parity.map(p => Array.from({ length: terms }, (_, k) => 2 * k + (p === "odd" ? 1 : 0))) as [number[], number[]];
  const max = Math.max(...degrees[0], ...degrees[1]);
  const { x, w } = gaussLegendre(max + 2);
  const values = Array.from(x, at => legendre(max, at));
  // One-dimensional integrals for each axis: A = ∫φ″φ″, B = ∫φ″φ, G = ∫φ′φ′ (the mass matrix is the identity).
  const build = (degs: number[]) => {
    const A = new Float64Array(terms * terms), B = new Float64Array(terms * terms), G = new Float64Array(terms * terms);
    const norm = degs.map(n => Math.sqrt((2 * n + 1) / 2));
    for (let i = 0; i < terms; i++) for (let j = 0; j < terms; j++) {
      let a = 0, b = 0, g = 0;
      for (let q = 0; q < x.length; q++) {
        const v = values[q];
        a += w[q] * v.d2[degs[i]] * v.d2[degs[j]]; b += w[q] * v.d2[degs[i]] * v.p[degs[j]]; g += w[q] * v.d1[degs[i]] * v.d1[degs[j]];
      }
      A[i * terms + j] = a * norm[i] * norm[j]; B[i * terms + j] = b * norm[i] * norm[j]; G[i * terms + j] = g * norm[i] * norm[j];
    }
    return { A, B, G };
  };
  const X = build(degrees[0]), Y = build(degrees[1]);
  const n = terms * terms, K = new Float64Array(n * n), id = (i: number, j: number) => i === j ? 1 : 0;
  // The strain energy of w = Σ c_ij φ_i(ξ) φ_j(η): ∫∫ w_ξξ² + w_ηη² + 2ν w_ξξ w_ηη + 2(1 − ν) w_ξη².
  for (let i = 0; i < terms; i++) for (let j = 0; j < terms; j++) for (let k = 0; k < terms; k++) for (let l = 0; l < terms; l++) {
    K[(i * terms + j) * n + (k * terms + l)] = X.A[i * terms + k] * id(j, l) + id(i, k) * Y.A[j * terms + l]
      + poisson * (X.B[i * terms + k] * Y.B[l * terms + j] + X.B[k * terms + i] * Y.B[j * terms + l])
      + 2 * (1 - poisson) * X.G[i * terms + k] * Y.G[j * terms + l];
  }
  const { values: mu, vectors } = symmetricEigen(K, n);
  // μ = ρh ω² a⁴ / (16 D), so λ = 4 √μ (a rigid-body motion is μ = 0).
  return { lambda: Float64Array.from(mu, value => 4 * Math.sqrt(Math.max(0, value))), vectors, degrees, terms };
}

/** A thin square plate with free edges, driven at its centre. */
export function squarePlate(spec: SquarePlateSpec = ALUMINIUM_PLATE, terms = 10): Plate {
  const { lambda, vectors, degrees } = squarePlateModes(spec.poisson, ["even", "even"], terms);
  const n = terms * terms, norm = degrees[0].map(d => Math.sqrt((2 * d + 1) / 2));
  const rigidity = spec.young * spec.thickness ** 3 / (12 * (1 - spec.poisson ** 2));
  /** λ → Hz for this plate. */
  const hertz = Math.sqrt(rigidity / (spec.density * spec.thickness)) / (2 * Math.PI * spec.side ** 2);
  // How strongly a force at the centre moves each mode: the mode's value there.
  const centre = legendre(Math.max(...degrees[0]), 0).p;
  const drive = new Float64Array(n);
  for (let k = 0; k < n; k++) { let at = 0; for (let i = 0; i < terms; i++) for (let j = 0; j < terms; j++) at += vectors[(i * terms + j) * n + k] * norm[i] * centre[degrees[0][i]] * norm[j] * centre[degrees[1][j]]; drive[k] = at; }
  // The highest modes of a Ritz basis are not the plate's: keep the lower two thirds.
  const kept = Math.floor(n * 0.6);
  const strongest = Math.max(...Array.from({ length: kept }, (_, k) => k > 0 ? Math.abs(drive[k]) : 0));
  const modes: PlateMode[] = [];
  for (let k = 1; k < kept; k++) if (Math.abs(drive[k]) > strongest * 0.02) modes.push({ frequency: lambda[k] * hertz, coupling: Math.abs(drive[k]) / strongest });
  const basis = new Map<number, Float64Array>();
  const table = (size: number) => {
    let t = basis.get(size);
    if (!t) { t = new Float64Array(size * terms); for (let g = 0; g < size; g++) { const p = legendre(Math.max(...degrees[0]), -1 + 2 * g / (size - 1)).p; for (let i = 0; i < terms; i++) t[g * terms + i] = norm[i] * p[degrees[0][i]]; } basis.set(size, t); }
    return t;
  };
  let reference = 0;
  const plate: Plate = {
    shape: "square", modes,
    description: `a ${spec.material} plate ${Math.round(spec.side * 1000)} mm square and ${Math.round(spec.thickness * 1e4) / 10} mm thick, free at its edges, driven at its centre`,
    respond(frequency, size = FIELD_SIZE) {
      const mu = (Math.max(1, frequency) / hertz / 4) ** 2;
      // Each mode's share of the motion: 1 / (μ_k − μ + 2iζ√(μ_k μ)) times how the centre moves it.
      const re = new Float64Array(n), im = new Float64Array(n);
      for (let k = 0; k < kept; k++) {
        const own = (lambda[k] / 4) ** 2, a = own - mu, b = 2 * PLATE_DAMPING * Math.sqrt(own * mu) + 1e-9, d = a * a + b * b;
        const cr = drive[k] * a / d, ci = -drive[k] * b / d;
        for (let p = 0; p < n; p++) { re[p] += cr * vectors[p * n + k]; im[p] += ci * vectors[p * n + k]; }
      }
      const t = table(size), amplitude = new Float32Array(size * size), rowRe = new Float64Array(terms), rowIm = new Float64Array(terms);
      let peak = 0;
      for (let gy = 0; gy < size; gy++) {
        // Σ_j c_ij φ_j(η) for this row, then Σ_i φ_i(ξ) of that along it.
        for (let i = 0; i < terms; i++) { let r = 0, m = 0; for (let j = 0; j < terms; j++) { r += re[i * terms + j] * t[gy * terms + j]; m += im[i * terms + j] * t[gy * terms + j]; } rowRe[i] = r; rowIm[i] = m; }
        for (let gx = 0; gx < size; gx++) {
          let r = 0, m = 0;
          for (let i = 0; i < terms; i++) { r += rowRe[i] * t[gx * terms + i]; m += rowIm[i] * t[gx * terms + i]; }
          const value = Math.hypot(r, m);
          amplitude[gy * size + gx] = value; if (value > peak) peak = value;
        }
      }
      if (peak > 0) for (let i = 0; i < amplitude.length; i++) amplitude[i] /= peak;
      // Acceleration is what lifts a grain: ω² times the displacement (μ, in these units).
      const raw = mu * peak;
      return { size, amplitude, strength: reference > 0 ? Math.min(1, raw / reference) : raw };
    },
  };
  reference = typical(modes, frequency => plate.respond(frequency, 33).strength);
  return plate;
}

// ── The drum ───────────────────────────────────────────────────────────────────────────────────────────────

export interface DrumSpec { radius: number; tension: number; density: number; driveAt: number; material: string }
/** A 12-inch drum head: Mylar 0.25 mm thick (0.35 kg/m²) at 2 kN/m, driven at 0.4 of its radius. */
export const DRUM_HEAD: DrumSpec = { radius: 0.1524, tension: 2000, density: 0.35, driveAt: 0.4, material: "Mylar" };

/** A circular membrane held at its rim, driven at a point off its centre. */
export function drum(spec: DrumSpec = DRUM_HEAD, limit = 4000): Plate {
  const speed = Math.sqrt(spec.tension / spec.density), hertz = speed / (2 * Math.PI * spec.radius);
  // Every mode (m, n) below the limit: its zero α, its frequency, and how the driving point moves it.
  const list: { m: number; alpha: number; weight: number }[] = [];
  for (let m = 0; m <= 24; m++) {
    const first = besselZeros(m, 1)[0];
    if (first * hertz > limit) break;
    for (const alpha of besselZeros(m, 12)) {
      if (alpha * hertz > limit) break;
      // Normalised over the disc: ∫ J_m(αr)² cos² mθ dA = π a² (1 + δ_m0) / 2 · J_{m+1}(α)².
      const norm = (m === 0 ? 1 : 0.5) * besselJ(m + 1, alpha) ** 2;
      list.push({ m, alpha, weight: besselJ(m, alpha * spec.driveAt) / norm });
    }
  }
  const strongest = Math.max(...list.map(mode => Math.abs(mode.weight) / mode.alpha ** 2));
  const modes: PlateMode[] = list.map(mode => ({ frequency: mode.alpha * hertz, coupling: Math.abs(mode.weight) / mode.alpha ** 2 / strongest, order: [mode.m, list.filter(o => o.m === mode.m && o.alpha <= mode.alpha).length] as [number, number] }))
    .sort((a, b) => a.frequency - b.frequency);
  // Radial tables: J_m(α r) at 256 radii for every mode.
  const RADII = 192, tables = list.map(mode => Float64Array.from({ length: RADII }, (_, k) => besselJ(mode.m, mode.alpha * k / (RADII - 1))));
  const orders = Math.max(...list.map(mode => mode.m)) + 1;
  let reference = 0;
  const plate: Plate = {
    shape: "drum", modes,
    description: `a ${spec.material} drum head ${Math.round(spec.radius * 2000)} mm across at ${spec.tension / 1000} kN/m, held at its rim, driven ${Math.round(spec.driveAt * 100)} % of the way out from its centre`,
    respond(frequency, size = FIELD_SIZE) {
      const x = Math.max(1, frequency) / hertz;
      // For each number of nodal diameters m, the radial shape Σ_n c_mn J_m(α_mn r), complex.
      const re = new Float64Array(orders * RADII), im = new Float64Array(orders * RADII);
      list.forEach((mode, index) => {
        const a = mode.alpha ** 2 - x * x, b = 2 * PLATE_DAMPING * mode.alpha * x, d = a * a + b * b, cr = mode.weight * a / d, ci = -mode.weight * b / d, t = tables[index];
        for (let k = 0; k < RADII; k++) { re[mode.m * RADII + k] += cr * t[k]; im[mode.m * RADII + k] += ci * t[k]; }
      });
      const amplitude = new Float32Array(size * size);
      let peak = 0;
      for (let gy = 0; gy < size; gy++) for (let gx = 0; gx < size; gx++) {
        const px = -1 + 2 * gx / (size - 1), py = -1 + 2 * gy / (size - 1), r = Math.hypot(px, py);
        if (r > 1) { amplitude[gy * size + gx] = -1; continue; }
        // (The driving point is on the +x axis: θ is measured from it.)
        const theta = Math.atan2(py, px), at = r * (RADII - 1), k = Math.min(RADII - 2, Math.floor(at)), f = at - k;
        let sumRe = 0, sumIm = 0;
        for (let m = 0; m < orders; m++) { const c = Math.cos(m * theta), o = m * RADII + k; sumRe += c * (re[o] + (re[o + 1] - re[o]) * f); sumIm += c * (im[o] + (im[o + 1] - im[o]) * f); }
        const value = Math.hypot(sumRe, sumIm);
        amplitude[gy * size + gx] = value; if (value > peak) peak = value;
      }
      if (peak > 0) for (let i = 0; i < amplitude.length; i++) if (amplitude[i] > 0) amplitude[i] /= peak;
      const raw = x * x * peak;
      return { size, amplitude, strength: reference > 0 ? Math.min(1, raw / reference) : raw };
    },
  };
  reference = typical(modes, frequency => plate.respond(frequency, 33).strength);
  return plate;
}

const made = new Map<PlateShape, Plate>();
/** The plate of a shape (computed once). */
export function plateOf(shape: PlateShape): Plate {
  let plate = made.get(shape);
  if (!plate) { plate = shape === "drum" ? drum() : squarePlate(); made.set(shape, plate); }
  return plate;
}
