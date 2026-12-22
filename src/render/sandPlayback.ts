import { plateOf, type Plate, type PlateField, type PlateShape } from "../audio/chladni/plate";
import { Sand } from "../audio/chladni/sand";
import { sandPlaces } from "../visual/points";
import type { MorphTarget } from "../visual/types";

/**
 * The sand on a plate, played (v0.30): while a plate is the formed visual, every frame the plate's motion at the
 * frequency it is driven at is looked up (computed again only when the frequency has moved, and not more often than
 * FIELD_INTERVAL) and every grain hops as that motion throws it (audio/chladni/sand.ts). The renderer places its
 * particles where the grains are. With no drive the sand lies as it was left.
 */
export const FIELD_INTERVAL = 0.07;
/** The frequency has moved when it differs by more than this share: about a twelfth of a semitone. */
const MOVED = 0.005;

export class SandPlayback {
  private sand: Sand | null = null;
  private plate: Plate | null = null;
  private field: PlateField | null = null;
  private fieldAt = 0;
  private since = Infinity;
  private strewn: number | undefined;
  private places = new Float32Array(0);
  /** For diagnostics and tests: the share of the grains that moved in the last frame, and of those lying on a line. */
  moving = 0;
  /** How hard the plate moves now (0…1): the loudness times how strongly it answers the frequency. */
  level = 0;
  get settled() { return this.sand && this.field ? this.sand.settled(this.field) : 0; }
  get frequency() { return this.fieldAt; }
  get shape(): PlateShape | null { return this.sand?.shape ?? null; }

  reset(target: MorphTarget | null) {
    this.sand = null; this.field = null; this.fieldAt = 0; this.since = Infinity; this.moving = 0;
    this.strewn = target?.visual.kind === "plate" ? target.visual.strewn : undefined;
  }

  /** The body is at rest (nothing is formed): the sand is put away. */
  rest(): null { this.sand = null; this.field = null; this.level = 0; this.moving = 0; return null; }

  sample(target: MorphTarget | null, dt: number, count: number): { positions: Float32Array; count: number } | null {
    const visual = target?.visual;
    if (visual?.kind !== "plate") { this.sand = null; return null; }
    if (!this.sand || this.sand.count !== count || this.sand.shape !== visual.shape) {
      this.sand = new Sand(count, visual.shape); this.plate = plateOf(visual.shape); this.field = null; this.fieldAt = 0;
      this.places = new Float32Array(count * 3);
    }
    if (visual.strewn !== this.strewn) { this.strewn = visual.strewn; this.sand.strew(); }
    this.since += dt;
    const frequency = visual.frequency;
    if (frequency > 0 && visual.drive > 0 && (!this.field || (Math.abs(frequency - this.fieldAt) > this.fieldAt * MOVED && this.since >= FIELD_INTERVAL))) {
      this.field = this.plate!.respond(frequency); this.fieldAt = frequency; this.since = 0;
    }
    // Driven by sound, the plate moves as much as it answers that frequency (a little generously: a resonance two
    // thirds as strong as its typical one still moves the sand fully); a frequency asked for is driven as hard as it takes.
    const answer = visual.forced || !this.field ? 1 : Math.min(1, this.field.strength * 1.5);
    this.level = visual.drive * answer;
    this.moving = this.sand.step(this.field, this.level, dt);
    return { positions: sandPlaces(this.sand, this.places), count };
  }
}
