import { seeded, tabulated } from "./random";

/**
 * The double-slit experiment with single electrons (v0.31): each electron is detected at one point of the screen, and
 * the points gather into the interference fringes of a wave — where the next one lands is drawn from the wave's
 * intensity, which is all quantum mechanics predicts. Far field (Fraunhofer): the screen is far beyond the slits.
 */
const PLANCK = 6.62607015e-34, ELECTRON_MASS = 9.1093837015e-31, CHARGE = 1.602176634e-19, LIGHT = 299792458;

/** The de Broglie wavelength (m) of an electron accelerated through `volts`, relativistically. */
export function electronWavelength(volts: number): number {
  const energy = CHARGE * volts;
  return PLANCK / Math.sqrt(2 * ELECTRON_MASS * energy * (1 + energy / (2 * ELECTRON_MASS * LIGHT * LIGHT)));
}

/** Two slits of `width`, their centres `separation` apart (m), and the wave that meets them. */
export interface SlitSetup { volts: number; wavelength: number; width: number; separation: number }

/**
 * The setup on show: 50 kV electrons (5.36 pm) and slits 0.3 µm wide, 1 µm apart — the scale of the first electron
 * double-slit experiments (Jönsson, 1961, used slits of this size).
 */
export const ELECTRON_SLITS: SlitSetup = { volts: 50_000, wavelength: electronWavelength(50_000), width: 0.3e-6, separation: 1e-6 };

/** two: both slits open, nobody looks. one: one slit closed. watched: both open, and a detector tells which slit each electron took. */
export const SLIT_MODES = ["two", "one", "watched"] as const;
export type SlitMode = typeof SLIT_MODES[number];

const sinc = (x: number) => Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;

/**
 * The share of electrons per unit of sin θ at the screen, as a share of the two-slit pattern's central peak:
 * two — cos²(πd s/λ) · sinc²(πa s/λ); one — a quarter of the envelope (half the amplitude); watched — half of it (the
 * two slits' intensities add, without the cross term: no fringes, and as many electrons in all as with two).
 */
export function slitIntensity(setup: SlitSetup, sine: number, mode: SlitMode = "two"): number {
  const envelope = sinc(Math.PI * setup.width * sine / setup.wavelength) ** 2;
  if (mode === "one") return envelope / 4;
  if (mode === "watched") return envelope / 2;
  return Math.cos(Math.PI * setup.separation * sine / setup.wavelength) ** 2 * envelope;
}

/** The screen on show reaches this far in sin θ: just beyond the envelope's first zero (λ / a) — the whole central band, where 90 % of the electrons land. */
export const slitReach = (setup: SlitSetup) => 1.1 * setup.wavelength / setup.width;
/** Fringes are λ / d apart in angle (rad). */
export const fringeAngle = (setup: SlitSetup) => setup.wavelength / setup.separation;

/** Where `count` electrons land: sin θ for each, drawn from the intensity within the screen. */
export function detections(setup: SlitSetup, mode: SlitMode, count: number, seed = 1): Float32Array {
  const reach = slitReach(setup), points = 4097, density = new Float64Array(points);
  for (let i = 0; i < points; i++) density[i] = slitIntensity(setup, -reach + 2 * reach * i / (points - 1), mode);
  const table = tabulated(density, -reach, reach), random = seeded(seed * 104729 + SLIT_MODES.indexOf(mode)), out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = table.draw(random());
  return out;
}
