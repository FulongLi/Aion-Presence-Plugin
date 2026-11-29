import type { MorphTarget } from "../visual/types";

/**
 * Plays a formed model's own animation clip (v0.9, see visual/models/animation.ts): the baked frames as a loop, each
 * moment interpolated between its two frames, so the particles follow the character's genuine motion at any frame rate.
 * Returns new places only while a clip is playing (and once more, the rest pose, when it stops). Shared by the WebGPU and
 * canvas renderers.
 */
/** Seconds over which one clip gives way to another on the same particles (v0.20: clips that follow Aion's states). */
export const CLIP_BLEND_SECONDS = 0.45;

export class ModelPlayback {
  private time = 0;
  /** The clip being played (its frames), the pose it took over from, and how much of the hand-over is left. */
  private frames: Float32Array[] | null = null;
  private from: Float32Array | null = null;
  private blend = 0;
  private wasPlaying = false;
  private buffer = new Float32Array(0);
  private restart: number | undefined;

  reset(target: MorphTarget | null) {
    this.time = 0;
    this.frames = null; this.from = null; this.blend = 0;
    this.wasPlaying = target?.visual.kind === "model" && target.visual.playing === true;
    this.restart = target?.visual.kind === "model" ? target.visual.restart : undefined;
  }

  sample(target: MorphTarget | null, dt: number): { positions: Float32Array; count: number } | null {
    const visual = target?.visual;
    if (visual?.kind !== "model") { this.wasPlaying = false; return null; }
    const { frames, fps, count, positions } = visual.particles;
    const playing = visual.playing === true && frames.length >= 2 && fps > 0;
    if (!playing) {
      if (!this.wasPlaying) return null;
      this.wasPlaying = false;
      return { positions, count };
    }
    this.wasPlaying = true;
    if (visual.restart !== this.restart) { this.restart = visual.restart; this.time = 0; }
    // Another clip on the same particles (v0.20): it starts from its beginning and takes over from the pose on show.
    if (this.frames && this.frames !== frames && this.buffer.length === frames[0].length) {
      this.from = Float32Array.from(this.buffer);
      this.blend = CLIP_BLEND_SECONDS;
      this.time = 0;
    }
    this.frames = frames;
    const rate = Number.isFinite(visual.speed) ? Math.max(0.25, Math.min(2.5, visual.speed!)) : 1;
    this.time = (this.time + Math.max(0, dt) * rate) % (frames.length / fps);
    const at = this.time * fps, k = Math.floor(at) % frames.length, s = at - Math.floor(at);
    const a = frames[k], b = frames[(k + 1) % frames.length];
    if (this.buffer.length !== a.length) { this.buffer = new Float32Array(a.length); this.from = null; this.blend = 0; }
    for (let i = 0; i < a.length; i++) this.buffer[i] = a[i] + (b[i] - a[i]) * s;
    if (this.from && this.blend > 0) {
      const t = 1 - this.blend / CLIP_BLEND_SECONDS, w = 1 - t * t * (3 - 2 * t);
      for (let i = 0; i < a.length; i++) this.buffer[i] += (this.from[i] - this.buffer[i]) * w;
      this.blend -= Math.max(0, dt);
      if (this.blend <= 0) this.from = null;
    }
    return { positions: this.buffer, count };
  }
}
