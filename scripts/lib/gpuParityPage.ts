import type { Vector4 } from "three";
import { StorageInstancedBufferAttribute, WebGPURenderer } from "three/webgpu";
import { Fn, instanceIndex, storage, vec4 } from "three/tsl";
import { EXPRESSIONS, EyesAnimator, type EyeExpression } from "../../src/core/eyes/expression";
import { FACE, FACE_SHAPES, type FaceShape } from "../../src/core/eyes/face";
import { createEyesLayout, eyesPoint } from "../../src/core/eyes/layout";
import type { AionState } from "../../src/core/state";
import { particleDefaults } from "../../src/render/particleDefaults";
import { eyesRest } from "../../src/render/physics/eyes";
import { createUniforms } from "../../src/render/physics/uniforms";

/**
 * The page of `npm run gpu:parity`: runs the eyes' rest position (render/physics/eyes.ts, the TSL the particle
 * compute stage and the material both evaluate) as a WebGPU compute shader over real bindings and compares every
 * grain with the CPU reference (`eyesPoint`). Nothing is drawn, so a software adapter is enough.
 */
export interface ParityCase { name: string; position: number; tone: number; grain: number }

async function run(count: number): Promise<{ adapter: string; cases: ParityCase[] }> {
  const layout = createEyesLayout(count);
  const bind = storage(new StorageInstancedBufferAttribute(layout.bind, 4), "vec4", count).toReadOnly();
  const local = storage(new StorageInstancedBufferAttribute(layout.local, 4), "vec4", count).toReadOnly();
  const placed = new StorageInstancedBufferAttribute(count, 4), looked = new StorageInstancedBufferAttribute(count, 4);
  const place = storage(placed, "vec4", count), look = storage(looked, "vec4", count);
  const u = createUniforms(structuredClone(particleDefaults));
  const compute = Fn(() => {
    const eye = eyesRest(bind.element(instanceIndex), local.element(instanceIndex), u);
    place.element(instanceIndex).assign(vec4(eye.position, eye.tone));
    look.element(instanceIndex).assign(vec4(eye.grain, 0, 0, 0));
  })().compute(count);
  const renderer = new WebGPURenderer({ antialias: false });
  (renderer as unknown as { _getFallback: null })._getFallback = null;
  await renderer.init();
  if (!("isWebGPUBackend" in renderer.backend)) throw new Error("webgpu-unavailable");
  const info = (renderer.backend as unknown as { device?: { adapterInfo?: { vendor?: string; architecture?: string; description?: string } } }).device?.adapterInfo;

  const cases: ParityCase[] = [];
  const check = async (name: string, params: Float32Array, clock: number) => {
    u.clock.value = clock;
    const eyes = u.eyes.array as Vector4[];
    for (let i = 0; i < eyes.length; i++) eyes[i].fromArray(params, i * 4);
    await renderer.computeAsync(compute);
    const at = new Float32Array(await renderer.getArrayBufferAsync(placed)), as = new Float32Array(await renderer.getArrayBufferAsync(looked));
    const worst = { name, position: 0, tone: 0, grain: 0 };
    for (let i = 0; i < count; i++) {
      const cpu = eyesPoint(layout, i, params, clock);
      for (let k = 0; k < 3; k++) worst.position = Math.max(worst.position, Math.abs(at[i * 4 + k] - cpu.position[k]));
      worst.tone = Math.max(worst.tone, Math.abs(at[i * 4 + 3] - cpu.tone));
      worst.grain = Math.max(worst.grain, Math.abs(as[i * 4] - cpu.grain));
    }
    cases.push(worst);
  };
  /** An animator stepped at 60 fps: `seconds` in a state, wearing an expression, with or without a face. */
  const live = (face: FaceShape | null, expression: EyeExpression | null, state: AionState, seconds: number, mouth = false) => {
    const animator = new EyesAnimator();
    animator.face.hasMouth = mouth;
    animator.face.set(face);
    if (expression) animator.express(expression, 60);
    let params: Float32Array = animator.params;
    for (let k = 0; k < Math.round(seconds * 60); k++) params = animator.sample(1 / 60, state, k / 60);
    return params.slice();
  };
  // The eyes alone: every expression, settled and mid-way (lids, arcs, tilts, a blink somewhere in between).
  for (const name of Object.keys(EXPRESSIONS) as EyeExpression[]) {
    await check(`eyes ${name}`, live(null, name, "idle", 3), 3);
    await check(`eyes ${name}, entering`, live(null, name, "idle", 0.12), 0.12);
  }
  // A face: every head shape, expressions, speaking, and the face growing out of the eyes.
  for (const shape of FACE_SHAPES) await check(`face ${shape}`, live(shape, null, "idle", 3), 1.7);
  for (const name of ["happy", "surprised", "confused", "sleepy", "concerned"] as const) await check(`face round ${name}`, live("round", name, "idle", name === "sleepy" ? 6 : 2.5), 2.5);
  // (v0.28: a face has no mouth unless asked for; the mouth of v0.25 is still checked, speaking.)
  for (const seconds of [2.1, 2.3, 2.5]) await check(`face egg with a mouth, speaking at ${seconds} s`, live("egg", null, "responding", seconds, true), seconds);
  // v0.28: body language — a hop and a shake of the head, part-way through.
  for (const move of ["hop", "shake", "wiggle"] as const) {
    const moving = new EyesAnimator();
    moving.face.set("round");
    for (let k = 0; k < 120; k++) moving.sample(1 / 60, "listening", k / 60);
    moving.face.move(move);
    for (let k = 0; k < 18; k++) moving.sample(1 / 60, "listening", 2 + k / 60);
    await check(`face round, ${move}`, moving.params.slice(), 2.3);
  }
  for (const share of [0.25, 0.5, 0.75]) await check(`face pill growing, ${share * 100} %`, live("pill", null, "idle", FACE.seconds * share), 0.4);
  // v0.26: a wavy head turning — a star a third of the way through a spin.
  const spinning = new EyesAnimator();
  spinning.face.set("star");
  for (let k = 0; k < 120; k++) spinning.sample(1 / 60, "listening", k / 60);
  spinning.face.spin(1);
  for (let k = 0; k < Math.round(FACE.spin * 20); k++) spinning.sample(1 / 60, "listening", 2 + k / 60);
  await check("face star spinning", spinning.params.slice(), 2.3);
  renderer.dispose();
  return { adapter: [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(" ") || "unknown", cases };
}

(window as unknown as { aionGpuParity: typeof run }).aionGpuParity = run;
