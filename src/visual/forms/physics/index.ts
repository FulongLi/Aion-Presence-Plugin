import { plateOf, type PlateShape } from "../../../audio/chladni/plate";
import { BOHR_PM, energy, meanRadius, ORBITALS, orbitalNamed } from "../../../physics/hydrogen";
import { ELECTRON_SLITS, fringeAngle } from "../../../physics/slits";
import type { FormVariant, VisualFormEntry, VisualFormPack } from "../types";

/**
 * The physics pack (v0.31): experiments Aion's particles perform, shown by name like any other form. Each is computed
 * from the physics it shows (see src/physics and docs/PHENOMENA.md) and says, in its note, what the user is looking at
 * and how true it is — so the host can explain it without inventing anything.
 */
const COMPUTED = "Computed from the physics of an ideal case, not measured or filmed.";

const ORBITAL_DEFAULT = "3dz2";
const SHELLS = "spdf";
const orbitalVariants: FormVariant[] = [orbitalNamed(ORBITAL_DEFAULT)!, ...ORBITALS.filter(orbital => orbital.id !== ORBITAL_DEFAULT)].map(orbital => {
  const shell = `${orbital.n}${SHELLS[orbital.l]}`, shape = orbital.id.slice(shell.length);
  return {
    id: orbital.id, label: `${orbital.label} orbital`,
    // "2p", "3d" name the one along the axis; "ground state" the 1s.
    names: [...(orbital.m === 0 ? [shell] : []), ...(shape ? [`${shell} ${shape}`, `${SHELLS[orbital.l]}${shape}`] : []), ...(orbital.id === "1s" ? ["ground state", "ground", "基态"] : [])],
    aliases: [`${orbital.id} orbital`, `hydrogen ${orbital.id}`, `${orbital.id} 轨道`, ...(orbital.m === 0 && shape ? [`${shell} orbital`, `${shell} 轨道`] : []), ...(orbital.id === "1s" ? ["hydrogen ground state", "氢原子基态"] : [])],
  };
});

function orbitalNote(variant: string | undefined): string {
  const orbital = orbitalNamed(variant ?? ORBITAL_DEFAULT) ?? orbitalNamed(ORBITAL_DEFAULT)!, mean = meanRadius(orbital.n, orbital.l), radialNodes = orbital.n - orbital.l - 1;
  return `The hydrogen atom's electron in the ${orbital.label} state (n ${orbital.n}, l ${orbital.l}): every particle is one place the electron might be found, drawn from |ψ|² of the `
    + `exact solution, so the cloud is dense where the electron is likely; a point is drawn afresh now and then, as a new measurement would find it elsewhere. Bright and dim are the two signs of the wave. `
    + `Mean distance from the nucleus ${mean} Bohr radii (${Math.round(mean * BOHR_PM)} pm), energy ${energy(orbital.n).toFixed(2)} eV, `
    + `${radialNodes} spherical and ${orbital.l} angular node${orbital.l === 1 ? "" : "s"} (surfaces where it is never found). The cloud turns; the user can drag it and zoom. `
    + `Other states: variant 1s, 2s, 2pz, 3s, 3pz, 3dz2, 3dxy, 4s, 4pz, 4dz2, 4fz3 … (30 up to n = 4). An ideal atom (no spin, no relativity). ${COMPUTED}`;
}

const SLIT_NOTES: Record<string, string> = {
  "two-slits": "Both slits are open and nothing records which one an electron takes: each electron is found at one point of the screen — at first they look scattered at random — and as "
    + "hundreds arrive they gather into bright and dark fringes, the interference of a wave. No path is drawn between the gun and the screen because, unwatched, the electron has none.",
  "one-slit": "One slit is closed: every electron passes the open one (so its path is drawn), and the screen fills as one broad band without fringes — with a quarter of the two-slit pattern's peak.",
  watched: "Both slits are open, but a detector at each records which one every electron takes: now each has a path (drawn through its slit), and the fringes are gone — the screen shows "
    + "one broad band, the two slits' own patterns added. As many electrons arrive as unwatched; only where they land has changed.",
};
function slitNote(variant: string | undefined): string {
  const setup = ELECTRON_SLITS;
  return `The double-slit experiment with single electrons, seen from above (gun below, the barrier, the screen face-on above). ${SLIT_NOTES[variant ?? "two-slits"] ?? SLIT_NOTES["two-slits"]} `
    + `Electrons at ${setup.volts / 1000} kV have a wavelength of ${(setup.wavelength * 1e12).toFixed(2)} pm; slits ${setup.width * 1e6} µm wide and ${setup.separation * 1e6} µm apart give fringes `
    + `${(fringeAngle(setup) * 1e6).toFixed(2)} µrad apart (${(fringeAngle(setup) * 1e6).toFixed(1)} µm on a screen 1 m away). It takes about half a minute. `
    + `Variants: two-slits, one-slit, watched. Where each electron lands is drawn from the far-field (Fraunhofer) intensity. ${COMPUTED}`;
}

const MAGNET_NOTES: Record<string, string> = {
  bar: "One bar magnet under a sheet of paper",
  attract: "Two bar magnets in line with unlike poles facing (they attract): the field runs straight across the gap",
  repel: "Two bar magnets in line with like poles facing (they repel): the fields turn aside, and midway between them there is no field at all",
  horseshoe: "A horseshoe magnet: its two poles side by side, the field arching from one to the other",
};
function magnetNote(variant: string | undefined): string {
  return `${MAGNET_NOTES[variant ?? "bar"] ?? MAGNET_NOTES.bar}. The particles are iron filings sprinkled on the paper: when it is tapped each turns to lie along the magnetic field and `
    + "creeps towards where the field is stronger, so they trace the field lines and crowd at the poles (where they stand on end). "
    + "Variants: bar, attract, repel, horseshoe. The field is that of ideal uniformly magnetised magnets; the filings do not attract one another here. " + COMPUTED;
}

/** The plate figures shown by name: the plate, and the frequency its figure is near (the form is driven at the plate's own resonance nearest to it). */
const FIGURES: [PlateShape, number][] = [["square", 523], ["square", 104], ["square", 268], ["square", 716], ["square", 1192], ["square", 1987], ["drum", 302], ["drum", 405], ["drum", 554], ["drum", 664]];
const figureId = (shape: PlateShape, hertz: number) => `${shape === "drum" ? "drum-" : ""}${hertz}-hz`;
const figureOf = (variant: string | undefined) => FIGURES.find(([shape, hertz]) => figureId(shape, hertz) === variant) ?? FIGURES[0];
const resonance = (shape: PlateShape, hertz: number) => plateOf(shape).modes.reduce((best, mode) => Math.abs(mode.frequency - hertz) < Math.abs(best - hertz) ? mode.frequency : best, hertz);

const FORMS: VisualFormEntry[] = [
  {
    id: "physics.orbital", category: "physics", renderer: "experiment", label: "Hydrogen atom · electron cloud (氢原子电子云)", hold: 90,
    aliases: ["hydrogen", "hydrogen atom", "hydrogen orbital", "hydrogen orbitals", "atomic orbital", "atomic orbitals", "orbital", "orbitals", "electron cloud", "electron orbital",
      "氢原子", "电子云", "原子轨道", "氢原子电子云", "氢原子轨道"],
    variants: orbitalVariants,
    render: variant => ({ visual: { kind: "phenomenon", name: "orbital", setting: variant ?? ORBITAL_DEFAULT, solid: true }, orbit: 0.3, tilt: 14 * Math.PI / 180 }),
    note: orbitalNote,
  },
  {
    id: "physics.double-slit", category: "physics", renderer: "experiment", label: "Double-slit experiment · single electrons (双缝干涉)", hold: 75,
    aliases: ["double slit", "double slit experiment", "two slit experiment", "double slit interference", "young double slit", "electron interference", "electron double slit",
      "双缝", "双缝干涉", "双缝实验", "双缝干涉实验", "电子双缝干涉"],
    variants: [
      { id: "two-slits", label: "both slits open, unwatched", names: ["two", "both", "unwatched", "interference"] },
      { id: "one-slit", label: "one slit closed", names: ["one", "single", "single slit", "单缝"], aliases: ["single slit", "single slit diffraction", "单缝衍射"] },
      { id: "watched", label: "both open, watched by a detector", names: ["observed", "observer", "which path", "which way", "detector", "measured", "观测", "观察"],
        aliases: ["watched double slit", "observed double slit", "which path experiment", "被观测的双缝"] },
    ],
    render: variant => ({ visual: { kind: "phenomenon", name: "slits", setting: variant === "one-slit" ? "one" : variant === "watched" ? "watched" : "two" } }),
    note: slitNote,
  },
  {
    id: "physics.iron-filings", category: "physics", renderer: "experiment", label: "Iron filings round a magnet (磁场铁屑)", hold: 75,
    aliases: ["iron filings", "magnetic field", "magnetic field lines", "field lines", "magnet", "bar magnet", "magnets", "磁场", "磁铁", "磁力线", "磁感线", "铁屑", "磁场铁屑", "条形磁铁"],
    variants: [
      { id: "bar", label: "one bar magnet", names: ["one", "single"] },
      { id: "attract", label: "two magnets, unlike poles facing", names: ["attracting", "attraction", "opposite poles", "unlike poles", "异极", "相吸", "异极相吸"], aliases: ["attracting magnets", "两块磁铁相吸"] },
      { id: "repel", label: "two magnets, like poles facing", names: ["repelling", "repulsion", "like poles", "same poles", "同极", "相斥", "同极相斥"], aliases: ["repelling magnets", "两块磁铁相斥"] },
      { id: "horseshoe", label: "a horseshoe magnet", names: ["u", "u magnet", "u shaped", "马蹄形", "蹄形"], aliases: ["horseshoe magnet", "马蹄形磁铁", "蹄形磁铁"] },
    ],
    render: variant => ({ visual: { kind: "phenomenon", name: "filings", setting: variant ?? "bar" } }),
    note: magnetNote,
  },
  {
    id: "physics.chladni", category: "physics", renderer: "sand", label: "Chladni figure · sand on a vibrating plate (克拉尼图形)", hold: 60,
    aliases: ["chladni", "chladni figure", "chladni figures", "chladni plate", "chladni pattern", "sand plate", "sand on a plate", "cymatics", "克拉尼", "克拉尼图形", "沙盘图形", "沙盘"],
    variants: FIGURES.map(([shape, hertz]) => ({ id: figureId(shape, hertz), label: `${shape === "drum" ? "drum head" : "square plate"}, ${hertz} Hz`, names: [`${shape === "drum" ? "drum " : ""}${hertz}`, ...(shape === "drum" && hertz === 302 ? ["drum"] : [])] })),
    render: variant => { const [shape, hertz] = figureOf(variant); return { visual: { kind: "plate", shape, frequency: resonance(shape, hertz), drive: 1, forced: true, own: true } }; },
    note: variant => {
      const [shape, hertz] = figureOf(variant), plate = plateOf(shape);
      return `Sand on ${plate.description}, driven silently at its resonance near ${hertz} Hz: the particles are the sand and gather where the plate stands still. `
        + `Variants (figures): ${FIGURES.map(([s, h]) => figureId(s, h)).join(", ")}. For any other frequency, or to let music or a voice drive the plate, use set_audio_visualizer (mode plate). ${COMPUTED}`;
    },
  },
];

export const physicsPack: VisualFormPack = {
  id: "physics",
  categories: [{ id: "physics", family: "science", label: "Physics · experiments", hints: ["experiment", "experiments", "physics"], transition: { form: 2.2, return: 1.6 } }],
  forms: FORMS,
};
