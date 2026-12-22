import { test } from "node:test";
import assert from "node:assert/strict";
import { AudioAnalyzer } from "../src/audio/analyzer";
import { besselJ, besselZeros, gaussLegendre, legendre, symmetricEigen } from "../src/audio/chladni/linalg";
import { ALUMINIUM_PLATE, drum, DRUM_HEAD, plateOf, squarePlate, squarePlateModes, type PlateField } from "../src/audio/chladni/plate";
import { amplitudeAt, Sand, SAND } from "../src/audio/chladni/sand";
import { DEFAULT_AUDIO_SETTINGS } from "../src/audio/settings";
import { decodeFeatures, encodeFeatures } from "../src/audio/wire";
import { hubCommandSchema } from "../src/host/hub/protocol";
import { loadAudioSettings, saveAudioSettings } from "../src/host/hub/hub";
import { FIELD_INTERVAL, SandPlayback } from "../src/render/sandPlayback";
import { createTargetPoints, PLATE_SCALE } from "../src/visual/points";
import type { MorphTarget, PlateTarget } from "../src/visual/types";
import { connectAion, tempHome } from "./helpers";

/**
 * v0.30: Chladni figures — sand on a vibrating plate. The plate is physics (a free square plate by Rayleigh–Ritz, a
 * drum head by Bessel functions), checked here against what is known in closed form or from the literature; the sand
 * is a walk that stops where the plate stands still.
 */
const RATE = 48_000;

test("v0.30 the tools of the plate: quadrature, Legendre polynomials, a symmetric eigenproblem, Bessel functions", () => {
  const { x, w } = gaussLegendre(8);
  // Exact for polynomials up to degree 15: ∫x^14 = 2/15, ∫x^15 = 0; the weights sum to 2.
  const integral = (f: (at: number) => number) => Array.from(x).reduce((sum, at, i) => sum + w[i] * f(at), 0);
  assert.ok(Math.abs(integral(() => 1) - 2) < 1e-13 && Math.abs(integral(at => at ** 14) - 2 / 15) < 1e-13 && Math.abs(integral(at => at ** 15)) < 1e-13);
  // P_4(x) = (35x⁴ − 30x² + 3)/8 and its derivatives.
  const at = 0.37, { p, d1, d2 } = legendre(4, at);
  assert.ok(Math.abs(p[4] - (35 * at ** 4 - 30 * at ** 2 + 3) / 8) < 1e-14 && Math.abs(d1[4] - (140 * at ** 3 - 60 * at) / 8) < 1e-13 && Math.abs(d2[4] - (420 * at ** 2 - 60) / 8) < 1e-12);
  // [[2, 1], [1, 2]]: eigenvalues 1 and 3, eigenvectors (1, −1) and (1, 1).
  const eigen = symmetricEigen(Float64Array.from([2, 1, 1, 2]), 2);
  assert.ok(Math.abs(eigen.values[0] - 1) < 1e-12 && Math.abs(eigen.values[1] - 3) < 1e-12 && Math.abs(eigen.vectors[0] + eigen.vectors[2]) < 1e-9 && Math.abs(eigen.vectors[1] - eigen.vectors[3]) < 1e-9);
  // Bessel functions: tabulated values and zeros.
  for (const [m, at2, value] of [[0, 1, 0.7651976866], [1, 1, 0.4400505857], [2, 5, 0.0465651163], [0, 10, -0.2459357645], [5, 12, -0.0734709631]] as const) assert.ok(Math.abs(besselJ(m, at2) - value) < 1e-9, `J_${m}(${at2}) = ${besselJ(m, at2)}`);
  const close = (got: number[], want: number[]) => got.every((v, i) => Math.abs(v - want[i]) < 1e-6);
  assert.ok(close(besselZeros(0, 3), [2.404826, 5.520078, 8.653728]) && close(besselZeros(1, 2), [3.831706, 7.015587]) && close(besselZeros(2, 1), [5.135622]) && close(besselZeros(3, 1), [6.380162]));
});

test("v0.30 the free square plate: Ritz's frequencies are Leissa's, and they have converged", () => {
  // Leissa, Vibration of Plates (NASA SP-160), completely free square plate, ν = 0.3: λ = ω a² √(ρh/D).
  const published = { oddOdd: 13.468, evenEven: [19.596, 24.270], evenOdd: [34.801, 61.093] };
  const of = (px: "even" | "odd", py: "even" | "odd", terms = 10) => Array.from(squarePlateModes(0.3, [px, py], terms).lambda);
  const ee = of("even", "even"), oo = of("odd", "odd"), eo = of("even", "odd");
  assert.ok(ee[0] < 1e-3, "an even-even motion without bending: the plate moving as a whole");
  assert.ok(eo[0] < 1e-3, "an even-odd one: the plate rocking");
  const near = (got: number, want: number) => Math.abs(got / want - 1) < 3e-4;
  assert.ok(near(oo[0], published.oddOdd), `the lowest mode of all, the twist: ${oo[0].toFixed(3)}`);
  assert.ok(near(ee[1], published.evenEven[0]) && near(ee[2], published.evenEven[1]), `${ee[1].toFixed(3)}, ${ee[2].toFixed(3)}`);
  assert.ok(near(eo[1], published.evenOdd[0]) && near(eo[2], published.evenOdd[1]), `${eo[1].toFixed(3)}, ${eo[2].toFixed(3)}`);
  // Converged: two more terms a direction change the first dozen even-even frequencies by less than a part in ten thousand.
  const fewer = of("even", "even", 8);
  for (let k = 1; k <= 12; k++) assert.ok(Math.abs(fewer[k] / ee[k] - 1) < 1e-4, `mode ${k}: ${fewer[k].toFixed(3)} vs ${ee[k].toFixed(3)}`);
  // The frequencies rise with Poisson's ratio for the ring mode and fall for the saddle (a known sign): both are found.
  const stiff = Array.from(squarePlateModes(0.33, ["even", "even"], 10).lambda);
  assert.ok(stiff[1] < ee[1] && stiff[2] > ee[2]);
});

test("v0.30 a real plate: its frequencies in hertz, only the modes its centre can move, and a figure with its symmetry", () => {
  const plate = squarePlate();
  assert.match(plate.description, /aluminium plate 240 mm square and 1 mm thick, free at its edges, driven at its centre/);
  // f = λ / (2π a²) · √(D / ρh), D = E h³ / 12(1 − ν²).
  const s = ALUMINIUM_PLATE, rigidity = s.young * s.thickness ** 3 / (12 * (1 - s.poisson ** 2)), hertz = Math.sqrt(rigidity / (s.density * s.thickness)) / (2 * Math.PI * s.side ** 2);
  const lambda = Array.from(squarePlateModes(s.poisson, ["even", "even"], 10).lambda);
  assert.ok(Math.abs(plate.modes[0].frequency - lambda[2] * hertz) < 0.01 && Math.abs(plate.modes[0].frequency - 104) < 1.5, `its first figure: ${plate.modes[0].frequency.toFixed(1)} Hz`);
  // The saddle mode (x² − y²) is zero at the centre: a driver there cannot move it, and it is not among the figures.
  assert.ok(!plate.modes.some(mode => Math.abs(mode.frequency - lambda[1] * hertz) < 0.5), "the saddle is not driven");
  assert.ok(plate.modes.length >= 20 && plate.modes.every((mode, i) => i === 0 || mode.frequency > plate.modes[i - 1].frequency) && plate.modes.every(mode => mode.coupling > 0.02 && mode.coupling <= 1));
  // At a resonance: a figure with every symmetry of the square, 0…1, moving at its centre; and the plate answers
  // strongly — far more than between two resonances.
  for (const mode of plate.modes.slice(0, 6)) {
    const field = plate.respond(mode.frequency, 65), n = field.size, at = (x: number, y: number) => field.amplitude[y * n + x];
    let worst = 0, most = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = at(x, y);
      assert.ok(v >= 0 && v <= 1.0000001);
      most = Math.max(most, v);
      worst = Math.max(worst, Math.abs(v - at(n - 1 - x, y)), Math.abs(v - at(x, n - 1 - y)), Math.abs(v - at(y, x)));
    }
    assert.ok(worst < 1e-5 && Math.abs(most - 1) < 1e-6, `${mode.frequency.toFixed(0)} Hz: symmetric (${worst.toExponential(1)})`);
    assert.ok(at((n - 1) / 2, (n - 1) / 2) > 0.2, "the centre, where it is driven, moves");
    assert.ok(field.strength > 0.3, `it answers (${field.strength.toFixed(2)})`);
  }
  const between = plate.respond(Math.sqrt(plate.modes[0].frequency * plate.modes[1].frequency), 33).strength;
  assert.ok(between < plate.respond(plate.modes[0].frequency, 33).strength / 10, `between two resonances it hardly moves (${between.toFixed(3)})`);
  // Each figure has lines where the plate stands still, a minor part of it.
  const first = plate.respond(plate.modes[0].frequency);
  const still = Array.from(first.amplitude).filter(v => v < SAND.rest * 2).length / first.amplitude.length;
  assert.ok(still > 0.05 && still < 0.3, `${(still * 100).toFixed(0)} % of the plate is nearly still`);
  assert.equal(plateOf("square"), plateOf("square"), "computed once");
});

test("v0.30 the drum head: exact modes of a membrane, the fundamental without a line, a diameter across the driving axis", () => {
  const head = drum();
  assert.match(head.description, /Mylar drum head 305 mm across at 2 kN\/m, held at its rim, driven 40 % of the way out/);
  const speed = Math.sqrt(DRUM_HEAD.tension / DRUM_HEAD.density), f01 = 2.404826 * speed / (2 * Math.PI * DRUM_HEAD.radius);
  assert.ok(Math.abs(head.modes[0].frequency - f01) < 0.01 && Math.abs(f01 - 189.9) < 0.5, `its fundamental: ${f01.toFixed(1)} Hz`);
  // The membrane's overtones are not harmonic: 1 : 1.594 : 2.136 : 2.296 : 2.653 : 2.918.
  const ratios = head.modes.slice(0, 6).map(mode => mode.frequency / f01), orders = head.modes.slice(0, 6).map(mode => mode.order!.join(","));
  [1, 1.5933, 2.1355, 2.2954, 2.6531, 2.9173].forEach((want, i) => assert.ok(Math.abs(ratios[i] - want) < 2e-4, `${ratios[i].toFixed(4)} (${orders[i]})`));
  assert.deepEqual(orders, ["0,1", "1,1", "2,1", "0,2", "3,1", "1,2"]);
  const at = (field: PlateField, x: number, y: number) => amplitudeAt(field, x, y);
  // The fundamental: no line inside — still only at the rim.
  const whole = head.respond(head.modes[0].frequency);
  assert.ok(at(whole, 0, 0) > 0.8 && at(whole, 0.5, 0.3) > 0.4 && at(whole, 0.99, 0) < 0.06 && whole.amplitude[0] === -1, "it moves everywhere but at its rim; outside it there is no plate");
  // (1, 1): one nodal diameter, across the axis the driver is on.
  const one = head.respond(head.modes[1].frequency);
  for (const y of [-0.7, -0.3, 0.2, 0.6]) assert.ok(at(one, 0, y) < 0.05, `still along the diameter (${at(one, 0, y).toFixed(3)} at y = ${y})`);
  assert.ok(at(one, 0.5, 0) > 0.7 && at(one, -0.5, 0) > 0.7 && Math.abs(at(one, 0.4, 0.3) - at(one, 0.4, -0.3)) < 1e-4, "moving on either side, alike above and below the axis");
});

test("v0.30 the sand: thrown where the plate moves, at rest where it stands still — and nowhere else", () => {
  const plate = squarePlate(), field = plate.respond(523), other = plate.respond(1987);
  const sand = new Sand(12000, "square"), again = new Sand(12000, "square");
  // Strewn evenly, with every fourteenth grain marking the edge.
  const edges = Array.from({ length: sand.count }, (_, i) => i).filter(i => sand.isEdge(i));
  assert.ok(Math.abs(edges.length / sand.count - SAND.edge) < 0.01 && edges.every(i => Math.max(Math.abs(sand.at[i * 2]), Math.abs(sand.at[i * 2 + 1])) > 0.999));
  const stillShare = Array.from(field.amplitude).filter(v => v < SAND.rest * 2).length / field.amplitude.length;
  assert.ok(Math.abs(sand.settled(field) - stillShare) < 0.04, `before any sound the sand lies anywhere (${(sand.settled(field) * 100).toFixed(0)} % on the lines, which are ${(stillShare * 100).toFixed(0)} % of the plate)`);
  // Silence: nothing moves. A whisper: nothing moves either (what lifts a grain is an acceleration).
  const before = sand.at.slice();
  assert.equal(sand.step(field, 0, 1 / 60), 0); assert.equal(sand.step(null, 1, 1 / 60), 0); assert.equal(sand.step(field, 0.01, 1 / 60), 0);
  assert.deepEqual(Array.from(sand.at), Array.from(before));
  // Four seconds of the tone: the sand is on the figure.
  const moved: number[] = [];
  for (let k = 0; k < 240; k++) { moved.push(sand.step(field, 1, 1 / 60)); again.step(field, 1, 1 / 60); }
  assert.ok(sand.settled(field) > 0.95, `${(sand.settled(field) * 100).toFixed(0)} % of the sand lies on the lines`);
  assert.ok(moved[0] > 0.8 && moved[239] < 0.03, `at first nearly every grain is thrown (${(moved[0] * 100).toFixed(0)} %), at the end hardly any (${(moved[239] * 100).toFixed(1)} %)`);
  assert.deepEqual(Array.from(sand.at), Array.from(again.at), "the same sand, the same figure");
  for (const i of edges) assert.ok(sand.at[i * 2] === before[i * 2] && sand.at[i * 2 + 1] === before[i * 2 + 1], "the edge never moves");
  for (let i = 0; i < sand.count; i++) assert.ok(Math.abs(sand.at[i * 2]) <= 1 && Math.abs(sand.at[i * 2 + 1]) <= 1, "no grain leaves the plate");
  // A weaker motion throws grains only where the plate moves most.
  const weak = new Sand(12000, "square");
  assert.ok(weak.step(field, 0.15, 1 / 60) < moved[0] * 0.6);
  // Another frequency: the figure is no longer the plate's — the sand leaves it for the new one.
  assert.ok(sand.settled(other) < 0.6, `on the new figure at first: ${(sand.settled(other) * 100).toFixed(0)} %`);
  for (let k = 0; k < 240; k++) sand.step(other, 1, 1 / 60);
  assert.ok(sand.settled(other) > 0.95 && sand.settled(field) < 0.7, "and four seconds later it has drawn the new one");
  // On a drum: within its hoop, and on its lines.
  const head = drum(), cross = head.respond(head.modes[2].frequency), grains = new Sand(12000, "drum");
  for (let k = 0; k < 360; k++) grains.step(cross, 1, 1 / 60);
  for (let i = 0; i < grains.count; i++) assert.ok(Math.hypot(grains.at[i * 2], grains.at[i * 2 + 1]) <= 1.0001);
  assert.ok(grains.settled(cross) > 0.85, `${(grains.settled(cross) * 100).toFixed(0)} % on the drum's two diameters`);
  sand.strew();
  assert.deepEqual(Array.from(sand.at), Array.from(before), "strewn afresh");
});

test("v0.30 what a plate is driven by: the strongest partial of a sound, found to a hertz, and carried to the surface", () => {
  const sine = (hz: number, seconds: number, amplitude = 0.4) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => amplitude * Math.sin(2 * Math.PI * hz * i / RATE));
  const feed = (analyzer: AudioAnalyzer, samples: Float32Array) => { const hop = RATE / 60; for (let at = 0; at + hop <= samples.length; at += hop) { analyzer.push(samples.subarray(at, at + hop)); analyzer.analyze(1 / 60); } return analyzer.features; };
  for (const hz of [104, 261.63, 440, 523.25, 1987, 5000]) {
    const f = feed(new AudioAnalyzer(RATE), sine(hz, 1));
    assert.ok(Math.abs(f.pitch - hz) < Math.max(1, hz * 0.002) && f.tonal > 0.9, `${hz} Hz heard as ${f.pitch.toFixed(2)} Hz (tonal ${f.tonal.toFixed(2)})`);
  }
  // Two partials: the stronger one. Noise: no partial stands out. Silence afterwards: none at all.
  const two = sine(440, 1, 0.15); sine(660, 1, 0.4).forEach((v, i) => { two[i] += v; });
  assert.ok(Math.abs(feed(new AudioAnalyzer(RATE), two).pitch - 660) < 2);
  let seed = 7; const noise = Float32Array.from({ length: RATE }, () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 4294967296 - 0.5) * 0.6; });
  assert.ok(feed(new AudioAnalyzer(RATE), noise).tonal < 0.1);
  const quiet = new AudioAnalyzer(RATE); feed(quiet, sine(440, 0.6)); feed(quiet, new Float32Array(RATE * 2));
  assert.ok(quiet.features.silent && quiet.features.pitch === 0 && quiet.features.tonal === 0);
  // The wire carries it (a tenth of a hertz); a frame from before it existed still decodes, without one.
  const heard = feed(new AudioAnalyzer(RATE), sine(523.25, 1)), wire = encodeFeatures("system", heard), back = decodeFeatures(JSON.parse(JSON.stringify(wire)))!;
  assert.ok(Math.abs(back.features.pitch - heard.pitch) <= 0.05 && Math.abs(back.features.tonal - heard.tonal) < 0.001);
  const old = { ...wire } as Record<string, unknown>; delete old.p;
  assert.equal(decodeFeatures(old)!.features.pitch, 0);
  assert.equal(decodeFeatures({ ...wire, p: ["x", 1] })!.features.pitch, 0, "a malformed partial is no partial");
});

test("v0.30 the plate as Aion's body: sand strewn as the target, moved by the playback — at once when asked for, only near a resonance when driven by sound", () => {
  const count = 6000, visual: PlateTarget = { kind: "plate", shape: "square", frequency: 0, drive: 0 };
  const target = { visual, hold: Infinity, label: "plate" } as MorphTarget;
  const strewn = createTargetPoints(visual, count);
  assert.ok(strewn.positions.length === count * 3 && strewn.tones.every(tone => tone >= 0.5 && tone <= 1));
  for (let i = 0; i < count; i++) assert.ok(Math.abs(strewn.positions[i * 3]) <= PLATE_SCALE + 1e-6 && Math.abs(strewn.positions[i * 3 + 1]) <= PLATE_SCALE + 1e-6 && Math.abs(strewn.positions[i * 3 + 2]) <= 0.011);
  const playback = new SandPlayback();
  playback.reset(target);
  assert.equal(playback.sample({ visual: { kind: "points" } } as never, 1 / 60, count), null, "only a plate");
  // The first frame is the target as it was formed: nothing jumps when the plate begins to sound.
  assert.deepEqual(Array.from(playback.sample(target, 1 / 60, count)!.positions), Array.from(strewn.positions));
  assert.equal(Number(playback.frequency), 0);
  // A frequency asked for: driven as hard as it takes, whatever the plate thinks of it.
  visual.frequency = 440; visual.drive = 1; visual.forced = true;
  for (let k = 0; k < 240; k++) playback.sample(target, 1 / 60, count);
  assert.ok(Number(playback.frequency) === 440 && playback.level === 1 && playback.settled > 0.9, `440 Hz, asked for: ${(playback.settled * 100).toFixed(0)} % settled`);
  // Driven by sound at the same loudness: 440 Hz is no resonance of this plate — it hardly moves; 523 Hz is one.
  visual.forced = false; visual.strewn = 1;
  playback.sample(target, 1 / 60, count);
  assert.ok(playback.level < 0.1 && playback.moving < 0.05, `off resonance the plate is nearly still (level ${playback.level.toFixed(3)})`);
  visual.frequency = plateOf("square").modes[2].frequency;
  for (let k = 0; k < 30; k++) playback.sample(target, 1 / 60, count);
  assert.ok(playback.level > 0.5 && Math.abs(playback.frequency - visual.frequency) < 0.01, `at a resonance it moves (level ${playback.level.toFixed(2)})`);
  // A gliding frequency is not recomputed every frame.
  let recomputed = 0, last = playback.frequency;
  for (let k = 0; k < 60; k++) { visual.frequency *= 1.01; playback.sample(target, 1 / 60, count); if (playback.frequency !== last) { recomputed++; last = playback.frequency; } }
  assert.ok(recomputed >= 8 && recomputed <= Math.ceil(1 / FIELD_INTERVAL) + 1, `${recomputed} fields in a second of gliding`);
  // Another shape: another plate, strewn afresh.
  visual.shape = "drum"; visual.frequency = 302; visual.forced = true;
  const places = playback.sample(target, 1 / 60, count)!.positions;
  assert.equal(playback.shape, "drum");
  for (let i = 0; i < count; i++) assert.ok(Math.hypot(places[i * 3], places[i * 3 + 1]) <= PLATE_SCALE + 1e-4);
});

test("v0.30 set_audio_visualizer: the plate by name, by frequency and by shape; remembered as a plate, never as a tone", async () => {
  assert.deepEqual([DEFAULT_AUDIO_SETTINGS.plate, DEFAULT_AUDIO_SETTINGS.frequency], ["square", null]);
  assert.ok(hubCommandSchema.safeParse({ type: "audio", settings: { mode: "plate", plate: "drum", frequency: 440 } }).success);
  assert.ok(hubCommandSchema.safeParse({ type: "audio", settings: { frequency: null } }).success);
  assert.ok(!hubCommandSchema.safeParse({ type: "audio", settings: { frequency: 5 } }).success && !hubCommandSchema.safeParse({ type: "audio", settings: { plate: "bell" } }).success);
  const home = tempHome();
  saveAudioSettings(home, { ...DEFAULT_AUDIO_SETTINGS, mode: "plate", plate: "drum", frequency: 440 });
  const loaded = loadAudioSettings(home);
  assert.deepEqual([loaded.mode, loaded.plate, loaded.frequency], ["plate", "drum", null], "a plate left sounding is not sounded again at the next start");

  const aion = await connectAion();
  try {
    const call = async (args: Record<string, unknown>) => { const r = await aion.call("set_audio_visualizer", args) as { isError?: boolean; content: { text: string }[] }; assert.ok(!r.isError, r.content[0].text); return r.content[0].text; };
    const settings = async () => { const s = (await aion.link.run(backend => backend.state())).audio.settings; return [s.mode, s.plate, s.frequency]; };
    const asked = await call({ mode: "plate", frequency: 523 });
    assert.deepEqual(await settings(), ["plate", "square", 523]);
    assert.match(asked, /Sand on a aluminium plate 240 mm square[^.]*: your particles are the sand, and gather where the plate stands still — its Chladni figure/);
    assert.match(asked, /driven at 523 Hz \(silently: no tone is played\); the nearest figure of its own is at 523 Hz/);
    assert.match(asked, /clearest figures are near 104, 268, 523, 716, /);
    assert.match(asked, /computed from the physics of an ideal plate, not measured/);
    // A frequency alone means the plate; so does a shape; 0 hands it back to the sound.
    await call({ mode: "sphere" });
    assert.deepEqual(await settings(), ["sphere", "square", null], "leaving the plate ends the tone");
    await call({ frequency: 880 });
    assert.deepEqual(await settings(), ["plate", "square", 880]);
    const drummed = await call({ plate: "drum" });
    assert.deepEqual(await settings(), ["plate", "drum", 880]);
    assert.match(drummed, /Mylar drum head/);
    const bySound = await call({ frequency: 0 });
    assert.deepEqual(await settings(), ["plate", "drum", null]);
    assert.match(bySound, /driven by the strongest tone of whatever sounds[^.]*; in silence the sand lies as it was left/);
    await call({ mode: "auto" });
    assert.deepEqual(await settings(), ["auto", "drum", null]);
  } finally { await aion.close(); }
});
