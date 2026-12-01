import { test } from "node:test";
import assert from "node:assert/strict";
import { presentationSchema } from "../src/host/hub/protocol";
import { ModelLibrary } from "../src/host/models/library";
import { ModelService } from "../src/host/models/service";
import { applyLife, IDLE_HOP, LIFE_BLEND_SECONDS, lifeBounds, lifePose, ModelLife, type LifePose } from "../src/render/modelLife";
import { ORBIT, OrbitController } from "../src/render/interaction/orbit";
import { ModelPlayback } from "../src/render/modelPlayback";
import { CLIP_STATES } from "../src/visual/models/states";
import type { MorphTarget } from "../src/visual/types";
import { ASSETS_DIR, connectAion, tempHome } from "./helpers";

/**
 * v0.24: life for a formed model — the motion of its whole body for Aion's state, for any model (a still mesh too).
 * Never a limb: the body is stretched, tilted, leaned and lifted about the point it stands on.
 */
const STILL: LifePose = { stretch: 0, lift: 0, tilt: 0, lean: 0, shake: 0, turn: 0 };
/** A box of points standing on y = 0: 1 wide, 2 tall, 1 deep, centred on x = 3, z = -1. */
const box = () => { const p: number[] = []; for (const x of [2.5, 3, 3.5]) for (const y of [0, 1, 2]) for (const z of [-1.5, -1, -0.5]) p.push(x, y, z); return Float32Array.from(p); };
const extent = (p: Float32Array, k: number) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return { lo, hi, size: hi - lo }; };

test("v0.24 life: every state has a bounded pose; hops, jumps and shivers happen when they should", () => {
  for (const state of CLIP_STATES) {
    for (let t = 0; t < 30; t += 0.05) {
      const pose = lifePose(state, t, t);
      assert.ok(Math.abs(pose.stretch) <= 0.1 && pose.lift >= -1e-9 && pose.lift <= 0.17 && Math.abs(pose.tilt) <= 0.13 && Math.abs(pose.lean) <= 0.12 && Math.abs(pose.shake) <= 0.021, `${state} at ${t.toFixed(2)} s: ${JSON.stringify(pose)}`);
    }
    assert.deepEqual(lifePose(state, 12.34, 5), lifePose(state, 12.34, 5), "a function of time and state only");
  }
  // Idle: on the ground, except for a little hop every seven seconds.
  assert.ok(lifePose("idle", IDLE_HOP.lasts / 2, 0).lift > 0.06 && lifePose("idle", IDLE_HOP.every + IDLE_HOP.lasts / 2, 0).lift > 0.06);
  assert.equal(lifePose("idle", 3, 0).lift, 0);
  // Listening leans towards you; thinking sways the most; working never rests.
  assert.ok(lifePose("listening", 4, 4).lean > 0.1);
  const sway = (state: (typeof CLIP_STATES)[number]) => Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(lifePose(state, i * 0.05, 9).tilt)));
  assert.ok(sway("thinking") > 3 * sway("idle") && sway("thinking") > 3 * sway("listening"));
  assert.ok(Array.from({ length: 40 }, (_, i) => lifePose("working", i * 0.05, 9).lift).some(lift => lift > 0.03));
  // Complete: two jumps of joy, then at ease. Error: a shiver that dies away, and a droop that stays.
  assert.ok(lifePose("complete", 0, 0.35).lift > 0.15 && lifePose("complete", 0, 1.05).lift > 0.15);
  assert.equal(lifePose("complete", 3, 3).lift, 0);
  assert.ok(Math.abs(lifePose("error", 0, 0.03).shake) > 0.01 && Math.abs(lifePose("error", 0, 2.5).shake) < 1e-4);
  assert.ok(lifePose("error", 5, 5).stretch < -0.04, "drooping");
});

test("v0.24 life: the body keeps its volume, stands where it stood, and turns about the point it stands on", () => {
  const rest = box(), bounds = lifeBounds(rest, rest.length / 3), out = new Float32Array(rest.length);
  assert.deepEqual(bounds, { cx: 3, cz: -1, floor: 0, height: 2, width: 1 });
  applyLife(rest, out, rest.length / 3, bounds, STILL, STILL);
  assert.deepEqual(Array.from(out), Array.from(rest), "no pose: the body as its file has it");
  // Stretched 10 %: taller, narrower, the same volume; its base still on the floor.
  applyLife(rest, out, rest.length / 3, bounds, { ...STILL, stretch: 0.1 }, STILL);
  const x = extent(out, 0), y = extent(out, 1), z = extent(out, 2);
  assert.ok(Math.abs(y.size - 2.2) < 1e-6 && Math.abs(y.lo) < 1e-9);
  assert.ok(Math.abs(x.size * y.size * z.size - 2) < 1e-5, `volume ${x.size * y.size * z.size}`);
  assert.ok(Math.abs((x.lo + x.hi) / 2 - 3) < 1e-6 && Math.abs((z.lo + z.hi) / 2 + 1) < 1e-6, "about its own middle");
  // Lifted: the whole body, by a fraction of its height.
  applyLife(rest, out, rest.length / 3, bounds, { ...STILL, lift: 0.1 }, STILL);
  assert.ok(Math.abs(extent(out, 1).lo - 0.2) < 1e-6 && Math.abs(extent(out, 1).size - 2) < 1e-6);
  // Tilted: the point it stands on does not move; the top goes sideways.
  applyLife(rest, out, rest.length / 3, bounds, { ...STILL, tilt: 0.1 }, { ...STILL, tilt: 0.1 });
  const foot = 3 * (1 * 9 + 0 * 3 + 1), top = 3 * (1 * 9 + 2 * 3 + 1);    // the points at (3, 0, -1) and (3, 2, -1)
  assert.deepEqual([out[foot], out[foot + 1], out[foot + 2]].map(v => +v.toFixed(9)), [3, 0, -1]);
  assert.ok(Math.abs(out[top] - (3 - 2 * Math.sin(0.1))) < 1e-6 && Math.abs(out[top + 1] - 2 * Math.cos(0.1)) < 1e-6);
  // Its top follows a tilt a little late (ears, a tail): displaced further than a rigid turn while the tilt grows.
  applyLife(rest, out, rest.length / 3, bounds, { ...STILL, tilt: 0.1 }, { ...STILL, tilt: 0.05 });
  assert.ok(out[top] > 3 - 2 * Math.sin(0.1) + 0.02, "the top lags behind");
});

test("v0.24 life: a change of state is handed over smoothly, and the playback returns to the file's pose when life ends", () => {
  const life = new ModelLife();
  let previous = life.step("idle", 0).pose, worst = 0;
  const walk = (state: (typeof CLIP_STATES)[number], seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) { const now = life.step(state, 1 / 60).pose; worst = Math.max(worst, Math.abs(now.stretch - previous.stretch), Math.abs(now.lift - previous.lift), Math.abs(now.tilt - previous.tilt), Math.abs(now.lean - previous.lean)); previous = now; } };
  walk("idle", 2.3); walk("working", 1.1); walk("thinking", 0.2); walk("error", 1); walk("complete", 2); walk("listening", LIFE_BLEND_SECONDS + 0.5);
  assert.ok(worst < 0.02, `no step between two frames is larger than a fiftieth (${worst.toFixed(4)})`);
  assert.ok(previous.lean > 0.1, "and it arrives");

  const rest = box(), count = rest.length / 3;
  const particles = { count, extent: 1, fps: 0, positions: rest, colors: new Uint8Array(count * 4), shade: new Uint8Array(count), frames: [] as Float32Array[] };
  const target = { visual: { kind: "model", id: "m", particles, colors: "original" }, hold: Infinity, label: "m" } as unknown as MorphTarget;
  const visual = target.visual as unknown as { life?: string };
  const playback = new ModelPlayback();
  playback.reset(target);
  assert.equal(playback.sample(target, 0.016), null, "a still model without life is left to the renderer");
  visual.life = "thinking";
  const moved = playback.sample(target, 0.5)!;
  assert.ok(moved && moved.count === count && Array.from(moved.positions).some((v, i) => Math.abs(v - rest[i]) > 1e-3), "alive: placed every frame");
  assert.ok(Array.from(moved.positions).every(Number.isFinite));
  delete visual.life;
  assert.deepEqual(Array.from(playback.sample(target, 0.016)!.positions), Array.from(rest), "life ended: its own pose, once");
  assert.equal(playback.sample(target, 0.016), null);
});

test("v0.24 show_model alive: any model — a still one moves as a whole, one with state clips keeps them too", async () => {
  const service = new ModelService(new ModelLibrary({ home: tempHome(), assetsDir: ASSETS_DIR }));
  const lumen = await service.handle({ model: "lumen", animation: "alive", detail: "low" }, null);
  assert.ok(lumen.kind === "show" && lumen.life === true && !lumen.states && lumen.playing === false, lumen.message);
  assert.match(lumen.message, /alive: it breathes, leans, hops and droops with your states — the motion of its whole body, not an animation of its own/);
  const fox = await service.handle({ model: "fox", animation: "alive", detail: "low" }, null);
  assert.ok(fox.kind === "show" && fox.life === true && fox.states && Object.keys(fox.states).length === 3 && fox.playing === true, fox.message);
  assert.match(fox.message, /alive, and its clips following your states — idle: Survey/);

  const aion = await connectAion();
  try {
    const shown = await aion.call("show_model", { model: "lumen", animation: "alive" }) as { isError?: boolean; content: { text: string }[] };
    assert.ok(!shown.isError, shown.content[0].text);
    const presentation = (await aion.link.run(backend => backend.state())).presentation as { kind: string; life?: boolean; animation?: string; media: unknown };
    assert.deepEqual([presentation.kind, presentation.life, presentation.animation], ["model", true, "alive"]);
    // "In silver" keeps it alive (what is on show is continued); "stop" ends it.
    await aion.call("show_model", { colors: "silver" });
    assert.equal(((await aion.link.run(backend => backend.state())).presentation as { life?: boolean }).life, true);
    await aion.call("show_model", { animation: "stop" });
    assert.equal(((await aion.link.run(backend => backend.state())).presentation as { life?: boolean }).life, undefined);
    const plain = { kind: "model", media: presentation.media, model: "lumen", label: "Lumen", colors: "original" };
    assert.equal(presentationSchema.safeParse({ ...plain, life: true }).success, true);
    assert.equal(presentationSchema.safeParse({ ...plain, life: "always" }).success, false);
  } finally { await aion.close(); }
});

test("v0.24 view: a living body faces you — also when it takes the place of a model that was turning", () => {
  const orbit = new OrbitController();
  orbit.active = true;
  orbit.reset({ orbit: 0, tilt: 0.09, yaw: 0 });
  assert.equal(orbit.yaw, 0);
  for (let i = 0; i < 600; i++) orbit.sample(1 / 60);
  assert.ok(Math.abs(orbit.yaw) < 1e-9, "and stays facing you: it does not turn by itself");
  // A turning model, some way round; then a living one morphs out of it: the view eases to the front the short way.
  orbit.reset({ orbit: ORBIT.spin });
  for (let i = 0; i < 60 * 14; i++) orbit.sample(1 / 60);
  const turned = orbit.yaw;
  assert.ok(turned > ORBIT.yaw + 2, `it has turned (${turned.toFixed(2)} rad)`);
  orbit.turnTo({ orbit: 0, tilt: 0.09, yaw: 0 });
  for (let i = 0; i < 60 * 4; i++) orbit.sample(1 / 60);
  const turn = Math.PI * 2, facing = ((orbit.yaw % turn) + turn) % turn;
  assert.ok(Math.min(facing, turn - facing) < 0.01, `facing front (${orbit.yaw.toFixed(3)} rad)`);
  assert.ok(Math.abs(orbit.yaw - turned) <= Math.PI + 0.01, "the short way round");
  for (let i = 0; i < 60 * 6; i++) orbit.sample(1 / 60);
  assert.ok(Math.min(((orbit.yaw % turn) + turn) % turn, turn - ((orbit.yaw % turn) + turn) % turn) < 0.01, "and it stays there");
  // A model without a view of its own, after it: the turning carries on from where the view is.
  orbit.turnTo({ orbit: ORBIT.spin });
  const from = orbit.yaw;
  for (let i = 0; i < 60 * 8; i++) orbit.sample(1 / 60);
  assert.ok(orbit.yaw > from + 0.5, "turning again");
});
