import type { PlateShape } from "../audio/chladni/plate";
import type { PhenomenonName } from "../physics/experiments";
import type { ClipState } from "./models/states";
import type { Scene3D } from "./scene3d/types";
import type { GeoMap } from "./geo/map";
import type { Frame } from "./geo/projection";

/**
 * The visual vocabulary the particle body understands (from SCF Presence's Visual Resolver). The body only
 * ever sees a VisualTarget; whether it came from a procedural visual form, a glyph, an image or real elevation
 * data stays outside the renderer.
 */

/** An RGBA image, row-major, 4 bytes per pixel. */
export interface Raster { width: number; height: number; data: Uint8ClampedArray }

/** What kind of picture an image request is after. It steers provider order, ranking and cropping (SCF). */
export const IMAGE_INTENTS = ["portrait", "celebrity", "object", "vehicle", "product", "reference", "map", "general"] as const;
export type ImageIntent = typeof IMAGE_INTENTS[number];
export const PORTRAIT_INTENTS: readonly ImageIntent[] = ["portrait", "celebrity"];

/**
 * How a decoded picture is framed for the body: a portrait (head-and-shoulders band), an object (plain
 * background trimmed), a map (kept whole) or a logo (a crisp mark on nothing).
 */
export const IMAGE_FITS = ["portrait", "object", "map", "logo"] as const;
export type ImageFit = typeof IMAGE_FITS[number];
export const fitForIntent = (intent: ImageIntent): ImageFit =>
  PORTRAIT_INTENTS.includes(intent) ? "portrait" : intent === "map" ? "map" : "object";

/**
 * How a portrait is composed: heritage (the default since v0.4.1: a 3:4 oval with a soft edge and a silver particle
 * outline, like an antique oval portrait or a locket; see oval.ts) or classic (SCF's head-and-shoulders band). Only
 * portraits have a style.
 */
export const PORTRAIT_STYLES = ["heritage", "classic"] as const;
export type PortraitStyle = typeof PORTRAIT_STYLES[number];
export const DEFAULT_PORTRAIT_STYLE: PortraitStyle = "heritage";

/**
 * The style a picture is composed in: every portrait has one (heritage unless classic was asked for), anything else
 * (a vehicle, a building, a landscape, a local file) has none, whatever was asked.
 */
export function portraitStyleFor(fit: ImageFit | undefined, style?: PortraitStyle): PortraitStyle | undefined {
  if (fit !== "portrait") return undefined;
  return style !== undefined && (PORTRAIT_STYLES as readonly string[]).includes(style) ? style : DEFAULT_PORTRAIT_STYLE;
}

/** How a height field is lit and toned. The geometry is the same real elevation for every style. */
export const TERRAIN_STYLES = ["terrain", "topography", "relief", "heightmap"] as const;
export type TerrainStyle = typeof TERRAIN_STYLES[number];

/** SCF's simple symbols (drawn by the symbol form pack). */
export const SYMBOL_NAMES = [
  "check", "cross", "heart", "star", "question", "exclamation",
  "arrow-up", "arrow-down", "arrow-left", "arrow-right", "plus", "minus",
] as const;
export type SymbolName = typeof SYMBOL_NAMES[number];

/**
 * A flat picture sampled into particle rest positions.
 * - portrait: luminance-weighted density with a vignette and shallow relief (faces, people).
 * - object: density follows what differs from the image's background (vehicles, products, screenshots).
 * - glyph: alpha-weighted crisp shapes with even light (text, numbers, clocks).
 * - logo: a mark on transparency: alpha-shaped silhouette, strong edges, even density.
 * - emoji: one system-font emoji on transparency: density follows alpha, with extra weight on the silhouette
 *   and on colour boundaries inside it (eyes, mouth). Still particles, never a flat sticker.
 * - ink: a procedural monochrome form (a visual form such as the yin-yang): alpha is density, RGB is tone.
 *
 * `frame` "oval" (portraits only): the picture is kept inside the heritage oval, fading at its edge, and a
 * share of the particles draws the oval's silver outline.
 */
export interface Raster2DTarget {
  kind: "raster2d";
  raster: Raster;
  style: "portrait" | "object" | "glyph" | "logo" | "emoji" | "ink";
  frame?: "oval";
}

/** A grid of normalized heights (0 = lowest shown, 1 = highest), row 0 is the far (north) edge. */
export interface HeightField {
  width: number;
  height: number;
  values: Float32Array;
  /** 1 where the surface exists (e.g. land inside the region), 0 elsewhere. Omitted: everywhere. */
  mask?: Uint8Array;
  /** Ground width / ground height of the grid (the map's aspect, not the grid's). */
  aspect: number;
  /** Visual relief, 0..1: how tall the tallest point stands relative to the layout. */
  relief: number;
  /** Real elevation range in metres when the source had it, for diagnostics. */
  elevation?: { min: number; max: number };
  /**
   * Where the grid lies on Earth: its projection and the projected window its outer edges cover (row 0 is the north
   * edge, y1), so a marker's latitude and longitude land on the right cell. Absent for terrain without geography.
   */
  geo?: Frame;
}

/** 2.5D: X/Y keep the source layout, Z rises with height. */
export interface HeightFieldTarget {
  kind: "heightfield";
  field: HeightField;
  style: TerrainStyle;
}

/**
 * A procedural arrangement of weighted points and strokes, sampled into particles directly with no raster
 * in between: star maps and star-drawn glyphs. Coordinates are normalized (x right, y up) within [-1, 1].
 */
export interface PointLayout {
  /** Particles gather around each point in proportion to `weight`, spread over `radius`, lit by `tone` (0..1). */
  points: { x: number; y: number; weight: number; radius: number; tone: number }[];
  /** Particles are strewn along each polyline (flat [x0, y0, x1, y1, …]) in proportion to `weight` × length. */
  strokes: { points: number[]; width: number; weight: number; tone: number }[];
  /** Fraction (0..0.8) of the body spread thinly and dimly over the frame, as a quiet background. */
  dust: number;
}

/** celestial: sparse and deep. Points are luminous cores; strokes are fine lines; the dust is a faint field. */
export interface PointLayoutTarget {
  kind: "points";
  layout: PointLayout;
  style: "celestial";
}

/**
 * A genuine 3D object: a validated scene of procedural primitives (see scene3d/), built and sampled into particles
 * with depth. While formed it can be turned and zoomed (the runtime's view rotation), never edited as code.
 */
export interface Mesh3DTarget {
  kind: "mesh3d";
  scene: Scene3D;
}

/** A geographic map (see geo/map.ts): outlines, borders, land and neighbours, already projected. */
export interface MapTarget {
  kind: "map";
  map: GeoMap;
}

/**
 * Ordered writing strokes (v0.4.3, see animation/stroke): each stroke's centre line in writing order (flat [x, y, …],
 * normalized −1…1, y up) with its pen width at start and end, and faint guides (a practice grid, a staff). The sampler
 * gives every grain a reveal key — the stroke's index plus how far along it the grain lies — so the renderer can write
 * the symbol stroke by stroke without sampling it again.
 */
export interface StrokesTarget {
  kind: "strokes";
  /**
   * v0.4.4: `outline` — the stroke's true filled shape (rings), which the grains fill exactly (`path` is then its median
   * and only orders the reveal); without it, a pen line of `width` with round ends. `emphasis` < 1 dims a stroke (a
   * highlighted radical keeps 1, the rest less).
   */
  strokes: { path: number[]; width: [number, number]; outline?: number[][]; emphasis?: number }[];
  guides: number[][];
}

/**
 * A model from the model library (v0.9, see visual/models): the host converted its surface into particles (area-sampled,
 * coloured from its materials and textures, in correspondence with Aion's sphere) and the body forms them in depth. The
 * same particles show in Aion's silver (their baked light and the model's own light and dark) or in the model's original
 * colours; `colors` may change while the model is formed, without forming it again. `frames`: a clip baked from the
 * model's own skeleton (positions only), played as a loop at `fps` when `playing`.
 */
export interface ModelTarget {
  kind: "model";
  id: string;
  particles: { count: number; positions: Float32Array; colors: Uint8Array; shade: Uint8Array; frames: Float32Array[]; fps: number };
  colors: "original" | "silver";
  playing?: boolean;
  /** v0.9.1: the clip's rate (1: as authored) and a counter that restarts it when it changes. */
  speed?: number;
  restart?: number;
  /** v0.24: the body moves as a living thing for this state of Aion (render/modelLife.ts); absent: it is as its file has it. */
  life?: ClipState;
  /** v0.28: a gesture for the living body (render/modelLife.ts LIFE_GESTURES); a new id plays it. */
  gesture?: { name: string; id: number };
}

/**
 * v0.30: a plate with sand on it (audio/chladni). The grains are Aion's particles; where they lie is simulated every
 * frame (render/sandPlayback.ts) from the frequency the plate is driven at — which the surface writes here as the
 * sound changes. `drive` is how loud (0: the plate is silent and the sand lies where it is).
 */
export interface PlateTarget {
  kind: "plate";
  shape: PlateShape;
  frequency: number;
  drive: number;
  /**
   * The plate is driven as hard as it takes (a frequency that was asked for: the amplifier is turned up until the
   * sand moves). Otherwise — driven by sound — it moves as much as it answers that frequency: near its resonances.
   */
  forced?: boolean;
  /** Raised to strew the sand afresh. */
  strewn?: number;
  /** v0.31: the frequency is this target's own (a figure shown by name) — it is driven at it, whatever sounds. */
  own?: boolean;
}

/**
 * v0.31: an experiment the particles perform (physics/experiments.ts) — an electron cloud, electrons arriving at a
 * screen, iron filings. The grains' places are the experiment's, moved every frame by render/experimentPlayback.ts.
 * `solid`: it has depth, and is turned and zoomed like a 3D object.
 */
export interface PhenomenonTarget {
  kind: "phenomenon";
  name: PhenomenonName;
  setting: string;
  solid?: boolean;
}

export type VisualTarget = Raster2DTarget | HeightFieldTarget | PointLayoutTarget | Mesh3DTarget | MapTarget | StrokesTarget | ModelTarget | PlateTarget | PhenomenonTarget;

/** Targets the body shows in depth (orbit, depth light): 3D scenes and models. */
export const isSolidTarget = (target: VisualTarget | undefined | null) => target?.kind === "mesh3d" || target?.kind === "model" || (target?.kind === "phenomenon" && target.solid === true);

/** A particle arrangement ready for the runtime: a visual target plus how long to hold it. */
export interface MorphTarget {
  visual: VisualTarget;
  /** Seconds to hold the formed state; Infinity holds it until released. */
  hold: number;
  label: string;
  /** Optional morph durations in seconds for this target (default `transitionSeconds`). */
  transition?: { form?: number; return?: number };
  /**
   * Optional movement while formed. `spin`: radians per second about the view axis (anticlockwise positive).
   * `orbit`: a 3D object — it turns about its vertical axis at this many radians per second (0: still) and can be
   * turned and zoomed by the user; `tilt` is its viewing elevation (radians).
   */
  motion?: { spin?: number; orbit?: number; tilt?: number; yaw?: number };
}
