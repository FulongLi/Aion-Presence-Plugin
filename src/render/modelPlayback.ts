import type { MorphTarget } from "../visual/types";
import { applyLife, lifeBounds, ModelLife, type LifeBounds, type LifeGesture } from "./modelLife";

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
  /** v0.24: the life of the body (its motion as a whole for Aion's state), on top of the clip or the rest pose. */
  private readonly life = new ModelLife();
  private living = false;
  private alive = new Float32Array(0);
  private bounds: { of: Float32Array; value: LifeBounds } | null = null;
  private gestureId: number | undefined;

  reset(target: MorphTarget | null) {
    this.time = 0;
    this.frames = null; this.from = null; this.blend = 0;
    this.life.reset(); this.living = false;
    this.gestureId = target?.visual.kind === "model" ? target.visual.gesture?.id : undefined;
    this.wasPlaying = target?.visual.kind === "model" && target.visual.playing === true;
    this.restart = target?.visual.kind === "model" ? target.visual.restart : undefined;
  }

  sample(target: MorphTarget | null, dt: number): { positions: Float32Array; count: number } | null {
    const visual = target?.visual;
    if (visual?.kind !== "model") { this.wasPlaying = false; this.living = false; return null; }
    const placed = this.clip(target, dt);
    if (!visual.life) {
      // Life ended: the body as its file has it, once more.
      if (!this.living) return placed;
      this.living = false; this.life.reset();
      return placed ?? { positions: visual.particles.positions, count: visual.particles.count };
    }
    this.living = true;
    const { positions, count } = visual.particles, from = placed?.positions ?? positions;
    if (this.bounds?.of !== positions) this.bounds = { of: positions, value: lifeBounds(positions, count) };
    if (this.alive.length !== count * 3) this.alive = new Float32Array(count * 3);
    // v0.28: a gesture asked for since the last frame.
    if (visual.gesture && visual.gesture.id !== this.gestureId) { this.gestureId = visual.gesture.id; this.life.gesture(visual.gesture.name as LifeGesture); }
    const { pose, follow } = this.life.step(visual.life, dt);
    applyLife(from, this.alive, count, this.bounds.value, pose, follow);
    return { positions: this.alive, count };
  }

  /** The model's own clip (or null while none is playing, after one last return of the rest pose when it stops). */
  private clip(target: MorphTarget | null, dt: number): { positions: Float32Array; count: number } | null {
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
