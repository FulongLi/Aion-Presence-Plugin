import assert from "node:assert/strict";
import { test } from "node:test";
import { findNgspice } from "../src/host/circuit/ngspice";
import { CircuitService } from "../src/host/circuit/service";
import { tempHome } from "./helpers";

/**
 * v0.13: the real solver. These run only where ngspice is installed (CI installs it); elsewhere they are skipped, which
 * is not evidence either way. Each compares ngspice's numbers, through Aion's netlist and measurements, with the closed
 * form an engineer would check by hand.
 */
const ngspice = await findNgspice();
const skip = ngspice ? false : "ngspice is not installed here: the real-solver tests are skipped (not evidence either way)";
if (ngspice) console.log(`# v0.13 real circuits: ngspice ${ngspice.version} (${ngspice.path})`);
const service = () => new CircuitService({ root: tempHome() });
const reading = (reply: { data: Record<string, unknown> }, probe: string) => (reply.data.measurements as ({ probe: string } & Record<string, number>)[]).find(m => m.probe === probe)!;
const close = (actual: number, expected: number, relative: number, what: string) => assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * relative, `${what}: ${actual} (expected ${expected} ± ${relative * 100}%)`);
const RC = [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: 5, ac: 1 }, { id: "R1", type: "resistor", nodes: ["in", "out"], value: "1k" }, { id: "C1", type: "capacitor", nodes: ["out", "0"], value: "1 uF", ic: 0 }];

test("v0.13 real A: a divider's operating point — V·R2/(R1+R2), the current, the power", { skip }, async () => {
  const reply = await service().handle({ circuit: { name: "Divider", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: "12 V" }, { id: "R1", type: "resistor", nodes: ["in", "mid"], value: "10k" }, { id: "R2", type: "resistor", nodes: ["mid", "0"], value: "4.7 kΩ" }], analysis: { type: "op" }, probes: ["v(mid)", "i(R1)", "p(R2)", "p(V1)"] } });
  assert.equal(reply.ok, true, reply.message);
  close(reading(reply, "v(mid)").value, 12 * 4700 / 14700, 1e-5, "v(mid)");
  close(reading(reply, "i(R1)").value, 12 / 14700, 1e-5, "i(R1)");
  close(reading(reply, "p(R2)").value, (12 / 14700) ** 2 * 4700, 1e-5, "p(R2)");
  close(reading(reply, "p(V1)").value, -(12 * 12 / 14700), 1e-5, "p(V1): a source delivering power is negative");
});

test("v0.13 real B: an RC low-pass — the step follows V(1 − e^(−t/RC)); the corner is 1/(2πRC); the slope is −20 dB a decade", { skip }, async () => {
  const bench = service();
  const step = await bench.handle({ circuit: { name: "RC step", components: RC, analysis: { type: "tran", stop: "5 ms", step: "5 us", uic: true }, probes: ["v(out)", "i(R1)"] } });
  assert.equal(step.ok, true, step.message);
  close(reading(step, "v(out)").final, 5 * (1 - Math.exp(-5)), 1e-3, "v(out) after five time constants");
  close(reading(step, "i(R1)").max, 5e-3, 1e-2, "the first current is V/R");
  // The plot Aion would show: the trace at one time constant is 63.2 % of the step.
  const trace = step.plot!.panels[0].traces[0];
  const at = (t: number) => { const i = trace.x.findIndex(x => x >= t); return trace.y[i - 1] + (trace.y[i] - trace.y[i - 1]) * (t - trace.x[i - 1]) / (trace.x[i] - trace.x[i - 1]); };
  close(at(1e-3), 5 * (1 - Math.exp(-1)), 2e-3, "v(out) at t = RC, read from the plot's own points");
  const response = await bench.handle({ analysis: { type: "ac", from: 1, to: "100k", points_per_decade: 40 } });
  assert.equal(response.ok, true, response.message);
  const m = reading(response, "v(out)");
  close(m.corner_frequency, 1 / (2 * Math.PI * 1e3 * 1e-6), 2e-3, "the −3 dB corner");
  close(m.high_db, -20 * Math.log10(100_000 / 159.155), 2e-3, "−20 dB a decade above it");
  assert.deepEqual(response.plot!.panels.map(panel => panel.label), ["Gain", "Phase"]);
});

test("v0.13 real C: a series RLC — resonance at 1/(2π√(LC)), a peak of Q = (1/R)√(L/C)", { skip }, async () => {
  const L = 1e-3, C = 1e-7, R = 10;
  const reply = await service().handle({ circuit: { name: "RLC", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: 0, ac: 1 }, { id: "R1", type: "resistor", nodes: ["in", "a"], value: R }, { id: "L1", type: "inductor", nodes: ["a", "out"], value: L }, { id: "C1", type: "capacitor", nodes: ["out", "0"], value: C }], analysis: { type: "ac", from: "1k", to: "100k", points_per_decade: 100 }, probes: ["v(out)"] } });
  assert.equal(reply.ok, true, reply.message);
  const m = reading(reply, "v(out)");
  close(m.peak_frequency, 1 / (2 * Math.PI * Math.sqrt(L * C)), 2e-2, "the resonant frequency (to the sweep's resolution)");
  close(m.peak_db, 20 * Math.log10(Math.sqrt(L / C) / R), 5e-3, "the peak, Q in decibels");
});

test("v0.13 real D: a buck converter with an ideal switch — Vout = D·Vin, ripple (Vin − Vout)·D/(L·f), power in = power out", { skip }, async () => {
  const bench = service();
  const buck = (duty: number, inductance: string) => ({ name: "Buck", components: [
    { id: "Vin", type: "vsource", nodes: ["in", "0"], dc: 24 },
    { id: "Vg", type: "vsource", nodes: ["g", "0"], wave: { kind: "pulse", low: 0, high: 1, period: "10 us", duty, rise: "20 ns", fall: "20 ns" } },
    { id: "S1", type: "switch", nodes: ["in", "sw"], control: ["g", "0"], on_resistance: "10m" },
    { id: "D1", type: "diode", nodes: ["0", "sw"], model: "ideal" },
    { id: "L1", type: "inductor", nodes: ["sw", "out"], value: inductance, ic: 0 },
    { id: "C1", type: "capacitor", nodes: ["out", "0"], value: "100 uF", ic: 0 },
    { id: "RL", type: "resistor", nodes: ["out", "0"], value: 5 },
  ], analysis: { type: "tran", stop: "10 ms", step: "100 ns", start: "9 ms", uic: true }, probes: ["v(out)", "i(L1)", "p(RL)", "p(Vin)"] });
  const first = await bench.handle({ circuit: buck(0.5, "100 uH") });
  assert.equal(first.ok, true, first.message);
  close(reading(first, "v(out)").mean, 12, 5e-3, "Vout = D·Vin (less the switch and diode drops)");
  close(reading(first, "i(L1)").ripple, 12 * 0.5 / (100e-6 * 1e5), 1e-2, "inductor ripple");
  close(reading(first, "i(L1)").frequency, 1e5, 1e-3, "the switching frequency, found in the waveform");
  close(reading(first, "i(L1)").mean, reading(first, "v(out)").mean / 5, 5e-3, "the inductor carries the load current");
  const efficiency = reading(first, "p(RL)").mean / -reading(first, "p(Vin)").mean;
  assert.ok(efficiency > 0.99 && efficiency <= 1.0005, `power out / power in = ${efficiency.toFixed(4)} with near-ideal parts`);
  // The engineer's next question: a third of the duty. The bench is changed, and says what it was before.
  const second = await bench.handle({ set: { "Vg.wave.duty": 0.25 } });
  assert.equal(second.ok, true, second.message);
  close(reading(second, "v(out)").mean, 6, 1e-2, "Vout at D = 0.25");
  close(reading(second, "i(L1)").ripple, 18 * 0.25 / (100e-6 * 1e5), 2e-2, "ripple at D = 0.25");
  close((second.data.before as Record<string, { mean: number }>)["v(out)"].mean, 12, 5e-3, "the reading before, kept beside the new one");
  assert.ok(first.plot!.panels.length === 3 && first.plot!.panels.every(panel => panel.traces.every(trace => trace.x.length <= 1202)), "three panels (V, A, W), each trace light enough for a card");
});

test("v0.13 real E: semiconductors and an op-amp — a rectifier's drop, a MOSFET's on-resistance, an amplifier's gain and its rails", { skip }, async () => {
  const rectifier = await service().handle({ circuit: { name: "Rectifier", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], wave: { kind: "sine", amplitude: 10, frequency: 50 } }, { id: "D1", type: "diode", nodes: ["in", "out"], model: "silicon" }, { id: "R1", type: "resistor", nodes: ["out", "0"], value: "1k" }], analysis: { type: "tran", stop: "40 ms", step: "20 us" }, probes: ["v(out)", "v(in)"] } });
  assert.equal(rectifier.ok, true, rectifier.message);
  const out = reading(rectifier, "v(out)");
  assert.ok(out.max > 9.1 && out.max < 9.6, `the peak is a diode drop below 10 V: ${out.max}`);
  assert.ok(out.min > -1e-3, `nothing conducts backwards: ${out.min}`);
  assert.ok(out.mean > 2.7 && out.mean < 10 / Math.PI, `a half-wave's mean, a little under Vp/π for the drop: ${out.mean}`);
  const fet = await service().handle({ circuit: { name: "Switch", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: 12 }, { id: "Vg", type: "vsource", nodes: ["g", "0"], dc: 10 }, { id: "RL", type: "resistor", nodes: ["in", "d"], value: 6 }, { id: "M1", type: "mosfet", nodes: ["d", "g", "0"], vto: 3, rds_on: "50m", vgs_on: 10 }], analysis: { type: "op" }, probes: ["v(d)", "i(M1)", "p(M1)"] } });
  assert.equal(fet.ok, true, fet.message);
  close(reading(fet, "v(d)").value / reading(fet, "i(M1)").value, 0.05, 2e-2, "Vds / Id is the on-resistance asked for");
  close(reading(fet, "p(M1)").value, reading(fet, "i(M1)").value ** 2 * 0.05, 3e-2, "its conduction loss is I²·Rds(on)");
  const amp = (input: number) => ({ name: "Non-inverting amplifier", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: input }, { id: "U1", type: "opamp", nodes: ["in", "fb", "out"], rail_high: 12, rail_low: -12 }, { id: "R1", type: "resistor", nodes: ["out", "fb"], value: "9k" }, { id: "R2", type: "resistor", nodes: ["fb", "0"], value: "1k" }], analysis: { type: "op" }, probes: ["v(out)"] });
  const linear = await service().handle({ circuit: amp(0.5) }), clipped = await service().handle({ circuit: amp(3) });
  assert.equal(linear.ok && clipped.ok, true, `${linear.message} ${clipped.message}`);
  close(reading(linear, "v(out)").value, 5, 2e-3, "gain 1 + R1/R2 = 10");
  assert.ok(reading(clipped, "v(out)").value > 11.9 && reading(clipped, "v(out)").value <= 12, `the output stops at its rail: ${reading(clipped, "v(out)").value}`);
});

test("v0.13 real F: what cannot be solved is said — a node with no DC path is warned about, a failure shows nothing", { skip }, async () => {
  const floating = await service().handle({ circuit: { name: "Capacitive divider", components: [{ id: "V1", type: "vsource", nodes: ["a", "0"], dc: 1 }, { id: "C1", type: "capacitor", nodes: ["a", "b"], value: "1u" }, { id: "C2", type: "capacitor", nodes: ["b", "0"], value: "1u" }], analysis: { type: "op" }, probes: ["v(b)"] } });
  assert.equal(floating.ok, true, floating.message);
  assert.match(floating.message, /WARNING: The solver found no DC path to ground at node "b".*do not trust that level/);
  assert.equal((floating.data.warnings as string[]).length, 1);
  const short = await service().handle({ circuit: { name: "Two sources", components: [{ id: "V1", type: "vsource", nodes: ["a", "0"], dc: 1 }, { id: "V2", type: "vsource", nodes: ["a", "0"], dc: 2 }, { id: "R1", type: "resistor", nodes: ["a", "0"], value: 1 }], analysis: { type: "op" }, probes: ["v(a)"] } });
  assert.equal(short.ok, false, "two ideal sources in parallel cannot both be right");
  assert.match(short.message, /^source-loop: the circuit cannot be solved: ideal voltage sources or inductors form a loop.*Nothing is shown/s);
  assert.equal(short.plot, undefined);
});
