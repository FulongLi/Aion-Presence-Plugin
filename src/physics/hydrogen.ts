import { seeded, tabulated } from "./random";

/**
 * The hydrogen atom's electron (v0.31): its stationary states, exactly as the Schrödinger equation gives them for a
 * point nucleus (no spin, no relativity, an infinitely heavy nucleus) — ψ(r, θ, φ) = R_nl(r) · Y_lm(θ, φ) — and a cloud
 * of points drawn from |ψ|²: every point is one place the electron might be found, so where the cloud is dense the
 * electron is likely to be. Lengths are in Bohr radii (a₀ = 52.9177 pm).
 */
export const BOHR_PM = 52.917721;
/** The ground state's binding energy, eV. */
export const RYDBERG_EV = 13.605693;

/** n = 1, 2, …; l = 0 … n − 1; m = −l … l: the real orbital (m > 0: ∝ cos mφ, m < 0: ∝ sin |m|φ, 0: about the axis). */
export interface Orbital { n: number; l: number; m: number }

const factorial = (n: number) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; };

/** The associated Laguerre polynomial L_k^α(x). */
export function laguerre(k: number, alpha: number, x: number): number {
  if (k <= 0) return 1;
  let before = 1, value = 1 + alpha - x;
  for (let i = 1; i < k; i++) { const next = ((2 * i + 1 + alpha - x) * value - (i + alpha) * before) / (i + 1); before = value; value = next; }
  return value;
}

/** R_nl(r), r in Bohr radii; normalised: ∫ R² r² dr = 1. */
export function radial(n: number, l: number, r: number): number {
  const rho = 2 * r / n, norm = Math.sqrt((2 / n) ** 3 * factorial(n - l - 1) / (2 * n * factorial(n + l)));
  return norm * Math.exp(-rho / 2) * rho ** l * laguerre(n - l - 1, 2 * l + 1, rho);
}

/** The associated Legendre function P_l^m(x), m ≥ 0, without the Condon–Shortley sign (so p_x is positive along +x). */
export function legendreP(l: number, m: number, x: number): number {
  let pmm = 1;
  const root = Math.sqrt(Math.max(0, 1 - x * x));
  for (let i = 1; i <= m; i++) pmm *= (2 * i - 1) * root;
  if (l === m) return pmm;
  let before = pmm, value = x * (2 * m + 1) * pmm;
  for (let k = m + 2; k <= l; k++) { const next = (x * (2 * k - 1) * value - (k + m - 1) * before) / (k - m); before = value; value = next; }
  return value;
}

/** The real spherical harmonic Y_lm; cosTheta is measured from the orbital's axis, phi about it. Normalised over the sphere. */
export function harmonic(l: number, m: number, cosTheta: number, phi: number): number {
  const a = Math.abs(m), norm = Math.sqrt((2 * l + 1) / (4 * Math.PI) * factorial(l - a) / factorial(l + a));
  const polar = norm * legendreP(l, a, cosTheta);
  return m === 0 ? polar : Math.SQRT2 * polar * (m > 0 ? Math.cos(a * phi) : Math.sin(a * phi));
}

/** ψ at a point (x, y, z in Bohr radii; z is the orbital's axis). */
export function psi(orbital: Orbital, x: number, y: number, z: number): number {
  const r = Math.sqrt(x * x + y * y + z * z);
  return radial(orbital.n, orbital.l, r) * harmonic(orbital.l, orbital.m, r > 0 ? z / r : 1, Math.atan2(y, x));
}

/** ⟨r⟩ = [3n² − l(l + 1)] / 2 and ⟨r²⟩ = n² [5n² + 1 − 3l(l + 1)] / 2, in Bohr radii: the textbook closed forms. */
export const meanRadius = (n: number, l: number) => (3 * n * n - l * (l + 1)) / 2;
export const meanSquareRadius = (n: number, l: number) => n * n * (5 * n * n + 1 - 3 * l * (l + 1)) / 2;
/** E_n = −13.6 eV / n². */
export const energy = (n: number) => -RYDBERG_EV / (n * n);

/** Where the radial density r²R² is tabulated: out to where less than a millionth of the electron remains. */
const RADIAL_POINTS = 4096;
export const radialReach = (n: number) => n * (3 * n + 14);

export interface Cloud {
  orbital: Orbital;
  count: number;
  /** x, y, z per point, in Bohr radii; z is the orbital's axis. */
  at: Float32Array;
  /** The sign of ψ at each point (+1 or −1): the two phases of the wave. */
  sign: Int8Array;
  /** The radius that holds 95 % of the electron, Bohr radii. */
  extent: number;
  /** Draws one more point with the given sign of ψ (0: either) into `out` at `index`; false when none was found in a few tries. */
  redraw(index: number, sign: number): boolean;
}

/** `count` points drawn from |ψ|² (the radius by its exact distribution, the direction by rejection). */
export function cloud(orbital: Orbital, count: number, seed = 1): Cloud {
  const { n, l, m } = orbital;
  if (!(Number.isInteger(n) && n >= 1 && n <= 7 && Number.isInteger(l) && l >= 0 && l < n && Number.isInteger(m) && Math.abs(m) <= l)) throw new Error("orbital-invalid");
  const reach = radialReach(n), density = new Float64Array(RADIAL_POINTS);
  for (let i = 0; i < RADIAL_POINTS; i++) { const r = reach * i / (RADIAL_POINTS - 1), value = radial(n, l, r); density[i] = r * r * value * value; }
  const radius = tabulated(density, 0, reach);
  // The largest |Y|², for the rejection: scanned on a fine grid (the functions are smooth).
  let most = 0;
  for (let i = 0; i <= 180; i++) for (let j = 0; j < (m === 0 ? 1 : 72); j++) most = Math.max(most, harmonic(l, m, Math.cos(i * Math.PI / 180), j * Math.PI / 36) ** 2);
  most *= 1.02;
  const random = seeded(seed * 7919 + n * 100 + l * 10 + m + 3), at = new Float32Array(count * 3), sign = new Int8Array(count);
  const one = (index: number, wanted: number): boolean => {
    for (let attempt = 0; attempt < (wanted ? 12 : 1); attempt++) {
      const r = radius.draw(random());
      let cosTheta = 1, phi = 0, y = 0;
      do { cosTheta = 2 * random() - 1; phi = 2 * Math.PI * random(); y = harmonic(l, m, cosTheta, phi); } while (random() * most > y * y);
      const s = radial(n, l, r) * y < 0 ? -1 : 1;
      if (wanted && s !== wanted) continue;
      const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
      at[index * 3] = r * sinTheta * Math.cos(phi); at[index * 3 + 1] = r * sinTheta * Math.sin(phi); at[index * 3 + 2] = r * cosTheta;
      sign[index] = s;
      return true;
    }
    return false;
  };
  for (let i = 0; i < count; i++) one(i, 0);
  return { orbital, count, at, sign, extent: radius.quantile(0.95), redraw: one };
}

const LETTERS = "spdf";
/** The real orbitals' usual names for each m, by l: p_z, d_z², d_x²−y², … (ids: lower-case letters, digits and dashes). */
const SHAPES: Record<number, [number, string, string][]> = {
  0: [[0, "", ""]],
  1: [[0, "z", "z"], [1, "x", "x"], [-1, "y", "y"]],
  2: [[0, "z2", "z²"], [1, "xz", "xz"], [-1, "yz", "yz"], [2, "x2-y2", "x²−y²"], [-2, "xy", "xy"]],
  3: [[0, "z3", "z³"], [1, "xz2", "xz²"], [-1, "yz2", "yz²"], [2, "zx2-zy2", "z(x²−y²)"], [-2, "xyz", "xyz"], [3, "x3-3xy2", "x(x²−3y²)"], [-3, "3x2y-y3", "y(3x²−y²)"]],
};

export interface NamedOrbital extends Orbital { id: string; label: string }

/** Every orbital up to n = 4, by its usual name: 1s, 2s, 2pz, … 3dz2, … 4fz3 (30 of them). */
export const ORBITALS: readonly NamedOrbital[] = [1, 2, 3, 4].flatMap(n => Array.from({ length: n }, (_, l) => l).flatMap(l =>
  SHAPES[l].map(([m, id, label]) => ({ n, l, m, id: `${n}${LETTERS[l]}${id}`, label: `${n}${LETTERS[l]}${label ? ` ${label}` : ""}` }))));

export const orbitalNamed = (id: string) => ORBITALS.find(orbital => orbital.id === id);
