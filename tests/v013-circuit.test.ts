import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { discoverSkills } from "../scripts/lib/pluginPackage";
import { checkCircuit, CIRCUIT_LIMITS, describeAnalysis, describeComponent, parseProbe } from "../src/circuit/circuit";
import { buildPlot, checkPlot, decimate, measure, overTime, PLOT_LIMITS, PLOT_MIME, traces, type PlotSpec } from "../src/circuit/measure";
import { currentVector, writeNetlist } from "../src/circuit/netlist";
import { layoutPanel, plotDomain, plotLeft, valueAt } from "../src/circuit/plotLayout";
import { parseRaw } from "../src/circuit/raw";
import { formatEng, parseQuantity, spiceNumber } from "../src/circuit/units";
import { explainLog, ngspiceCandidates, type Ngspice, type SolveResult } from "../src/host/circuit/ngspice";
import { CircuitService } from "../src/host/circuit/service";
import { presentationSchema } from "../src/host/hub/protocol";
import { sniffMedia } from "../src/host/media";
import { connectAion, tempHome } from "./helpers";

const ok = (value: unknown) => { const checked = checkCircuit(value); assert.ok(checked.ok, checked.ok ? "" : JSON.stringify(checked.issues)); return checked; };
const issues = (value: unknown) => { const checked = checkCircuit(value); assert.ok(!checked.ok, "expected a refusal"); return checked.issues.map(issue => `${issue.where}: ${issue.problem}`).join(" | "); };
const RC = [{ id: "V1", type: "vsource", nodes: ["in", "gnd"], dc: 0, ac: 1 }, { id: "R1", type: "resistor", nodes: ["in", "out"], value: "1k" }, { id: "C1", type: "capacitor", nodes: ["out", "0"], value: "1 uF" }];

/** ngspice's raw format, written by the test: a header, then little-endian doubles (pairs when complex). */
function raw(plot: string, names: string[], rows: number[][], complex = false): Uint8Array {
  const header = `Title: t\nDate: d\nPlotname: ${plot}\nFlags: ${complex ? "complex" : "real"}\nNo. Variables: ${names.length}\nNo. Points: ${rows.length}\nVariables:\n${names.map((name, i) => `\t${i}\t${name}\tvoltage`).join("\n")}\nBinary:\n`;
  const data = Buffer.alloc(rows.length * (rows[0]?.length ?? 0) * 8);
  rows.flat().forEach((value, i) => data.writeDoubleLE(value, i * 8));
  return new Uint8Array(Buffer.concat([Buffer.from(header, "latin1"), data]));
}

test("v0.13 quantities: read as an engineer writes them, said back in engineering notation", () => {
  const cases: [unknown, Parameters<typeof parseQuantity>[1], number][] = [
    ["10k", "resistance", 1e4], ["2.2 kΩ", "resistance", 2200], ["4R7".replace("R7", ".7R"), "resistance", 4.7], ["1M", "resistance", 1e6], ["1meg", "resistance", 1e6], ["470 ohm", "resistance", 470],
    ["1u", "capacitance", 1e-6], ["100 nF", "capacitance", 1e-7], ["4.7µF", "capacitance", 4.7e-6], ["10p", "capacitance", 1e-11], ["100 uH", "inductance", 1e-4], ["1 mH", "inductance", 1e-3],
    ["5 V", "voltage", 5], ["3.3", "voltage", 3.3], ["500 mA", "current", 0.5], ["10 us", "time", 1e-5], ["5m", "time", 5e-3], ["50 kHz", "frequency", 5e4], ["1 MHz", "frequency", 1e6], [12, "voltage", 12], ["1e-3", "time", 1e-3], ["-2.5 V", "voltage", -2.5],
  ];
  for (const [text, kind, value] of cases) assert.ok(Math.abs((parseQuantity(text, kind) ?? NaN) - value) <= Math.abs(value) * 1e-12, `${String(text)} as ${kind} → ${parseQuantity(text, kind)}`);
  assert.equal(parseQuantity("1m", "resistance"), 1e-3, "m is milli");
  assert.equal(parseQuantity("1M", "resistance"), 1e6, "M is mega (SPICE would read it as milli: Aion says the value back)");
  for (const bad of ["ten", "", "1 k k", "5 volts", "1e", "0x10", "1;rm -rf", ".include x", null, {}, Number.NaN]) assert.equal(parseQuantity(bad, "resistance"), null, String(bad));
  assert.deepEqual([formatEng(4700, "Ω"), formatEng(1e-6, "F"), formatEng(0.0125, "A"), formatEng(1e6, "Ω"), formatEng(0, "V"), formatEng(-0.5, "V"), formatEng(159.155, "Hz"), formatEng(1e5)],
    ["4.7 kΩ", "1 µF", "12.5 mA", "1 MΩ", "0 V", "−500 mV", "159.2 Hz", "100 k"]);
  assert.equal(spiceNumber(4700), "4.7e3", "netlist numbers carry no suffix a solver could read differently");
  assert.equal(spiceNumber(1e-6), "1e-6");
});

test("v0.13 circuits: a document is checked whole — every problem at once, each saying what to fix", () => {
  const good = ok({ name: "RC", components: RC, analysis: { type: "tran", stop: "5 ms" }, probes: ["v(out)", "i(R1)", "p(R1)", "V(out,in)"] });
  assert.deepEqual(good.circuit.components.map(c => [c.id, c.nodes.join(",")]), [["V1", "in,0"], ["R1", "in,out"], ["C1", "out,0"]], "gnd is ground: node 0");
  assert.equal(good.circuit.components[1].params.value, 1000);
  assert.deepEqual(good.circuit.analysis, { type: "tran", stop: 0.005, step: 0.000005, start: 0, uic: false }, "a step is chosen when none is given");
  assert.deepEqual(good.circuit.probes, ["v(out)", "i(R1)", "p(R1)", "v(out,in)"]);
  assert.match(ok({ components: RC, analysis: { type: "op" } }).notes.join(" "), /No probes were given: showing v\(in\), v\(out\)/);
  const many = issues({ name: "bad", components: [{ id: "R1", type: "resistor", nodes: ["a", "b"], value: "ten" }, { id: "X1", type: "valve", nodes: [] }, { id: "1R", type: "resistor", nodes: ["a", "0"], value: 1 }, { id: "C1", type: "capacitor", nodes: ["a"], value: "1u" }], analysis: { type: "tran" } });
  assert.match(many, /R1: value: "ten" is not a resistance \(e\.g\. "10k"\)/);
  assert.match(many, /X1: type must be one of resistor, capacitor/);
  assert.match(many, /components\[2\]: id must be a letter/);
  assert.match(many, /C1: nodes must be 2 node names in the order \[\+, −\]/);
  assert.match(many, /analysis: stop is required/);
  assert.equal((many.match(/analysis:/g) ?? []).length, 1, "one message for one missing value");
  // Wiring.
  assert.match(issues({ components: [{ id: "V1", type: "vsource", nodes: ["a", "b"], dc: 1 }, { id: "R1", type: "resistor", nodes: ["a", "b"], value: 1 }], analysis: { type: "op" } }), /nothing is connected to ground: name one node "0"/);
  assert.match(issues({ components: [...RC, { id: "R2", type: "resistor", nodes: ["out", "oot"], value: 1 }], analysis: { type: "op" } }), /node "oot" is connected only to R2: connect it, or it is a misspelt node name/);
  assert.match(issues({ components: [...RC, { id: "r1", type: "resistor", nodes: ["out", "0"], value: 1 }], analysis: { type: "op" } }), /r1: the id is used twice/);
  // A node that a switch or controlled source senses is in use.
  ok({ components: [{ id: "Vg", type: "vsource", nodes: ["g", "0"], dc: 1 }, { id: "V1", type: "vsource", nodes: ["in", "0"], dc: 5 }, { id: "S1", type: "switch", nodes: ["in", "out"], control: ["g", "0"] }, { id: "R1", type: "resistor", nodes: ["out", "0"], value: 10 }], analysis: { type: "op" } });
  // Probes and analyses.
  assert.match(issues({ components: RC, analysis: { type: "op" }, probes: ["v(nowhere)"] }), /there is no node "nowhere" \(nodes: in, out\)/);
  assert.match(issues({ components: RC, analysis: { type: "op" }, probes: ["i(R9)"] }), /there is no component R9/);
  assert.match(issues({ components: RC, analysis: { type: "op" }, probes: ["out"] }), /"out" is not a probe: use v\(node\), v\(a,b\), i\(ID\) or p\(ID\)/);
  assert.match(issues({ components: RC, analysis: { type: "ac", from: 1, to: "100k" }, probes: ["p(R1)"] }), /power is not a small-signal quantity/);
  assert.match(issues({ components: RC.map(c => ({ ...c, ac: undefined })), analysis: { type: "ac", from: 1, to: 1000 } }), /an ac analysis needs a source with ac/);
  assert.match(issues({ components: RC, analysis: { type: "tran", stop: 1, step: "100n" } }), /10,000,000 points would be kept; at most 200,000/);
  assert.match(issues({ components: RC, analysis: { type: "tran", stop: 1, step: "100n", start: 0.99 } }), /stop \/ step is 10,000,000 steps; at most 2,000,000/);
  ok({ components: RC, analysis: { type: "tran", stop: "10 ms", step: "100 ns", start: "9 ms" } });
  assert.match(issues({ components: RC, analysis: { type: "dc", source: "R1", from: 0, to: 1 } }), /dc\.source must name a voltage or current source/);
  assert.match(issues({ components: RC, analysis: { type: "noise" } }), /analysis\.type must be one of op, dc, ac, tran/);
  assert.match(issues({ components: Array.from({ length: CIRCUIT_LIMITS.components + 1 }, (_, i) => ({ id: `R${i}`, type: "resistor", nodes: ["a", "0"], value: 1 })), analysis: { type: "op" } }), /at most 200 components/);
  assert.deepEqual(parseProbe(" V( OUT , in ) "), { kind: "v", a: "out", b: "in", text: "v(out,in)" });
  assert.equal(parseProbe("v(out);quit"), null);
});

test("v0.13 circuits: device parameters — presets, a MOSFET from its on-resistance, a pulse from its duty", () => {
  const { circuit } = ok({ components: [
    { id: "V1", type: "vsource", nodes: ["in", "0"], dc: 24 },
    { id: "Vg", type: "vsource", nodes: ["g", "0"], wave: { kind: "pulse", low: 0, high: 10, period: "10 us", duty: 0.4, rise: "20n", fall: "20n" } },
    { id: "M1", type: "mosfet", nodes: ["in", "g", "sw"], vto: 3, rds_on: "50m", vgs_on: 10 },
    { id: "D1", type: "diode", nodes: ["0", "sw"], model: "schottky" },
    { id: "L1", type: "inductor", nodes: ["sw", "out"], value: "47u" }, { id: "L2", type: "inductor", nodes: ["s2", "0"], value: "47u" }, { id: "K1", type: "coupling", inductors: ["L1", "L2"], k: 0.98 },
    { id: "R2", type: "resistor", nodes: ["s2", "0"], value: 100 }, { id: "R1", type: "resistor", nodes: ["out", "0"], value: 5 },
    { id: "U1", type: "opamp", nodes: ["out", "fb", "fb"], rail_high: 5, rail_low: 0 }, { id: "R3", type: "resistor", nodes: ["fb", "0"], value: "10k" },
  ], analysis: { type: "tran", stop: "1 ms", step: "100n" }, probes: ["i(M1)", "p(M1)", "v(fb)"] });
  const by = (id: string) => circuit.components.find(c => c.id === id)!;
  assert.ok(Math.abs(by("M1").params.kp - 1 / (0.05 * 7)) < 1e-12, "Kp = 1 / (Rds(on) · (Vgs − Vto))");
  assert.deepEqual(by("D1").params, { is: 1e-7, n: 1.05, rs: 0.03 });
  const wave = by("Vg").wave as { kind: "pulse"; width: number; rise: number; fall: number; period: number };
  assert.ok(Math.abs(wave.width + (wave.rise + wave.fall) / 2 - 0.4 * wave.period) < 1e-15, "duty counts from mid-rise to mid-fall");
  assert.equal(describeComponent(by("M1")), "M1 mosfet in–g–sw: n-channel, Vto 3 V, Rds(on) 50 mΩ at Vgs 10 V");
  assert.equal(describeComponent(by("Vg")), "Vg vsource g–0: pulse 0 V–10 V, 100 kHz, duty 40%");
  assert.equal(describeComponent(by("K1")), "K1 coupling: L1 and L2, k = 0.98");
  assert.equal(describeAnalysis(circuit.analysis), "transient, 1 ms");
  assert.match(checkCircuit({ components: [{ id: "M1", type: "mosfet", nodes: ["d", "g", "0"], channel: "p", vto: 2 }, { id: "V1", type: "vsource", nodes: ["d", "0"], dc: 1 }, { id: "V2", type: "vsource", nodes: ["g", "0"], dc: 1 }], analysis: { type: "op" } }).ok ? "" : issues({ components: [{ id: "M1", type: "mosfet", nodes: ["d", "g", "0"], channel: "p", vto: 2 }, { id: "V1", type: "vsource", nodes: ["d", "0"], dc: 1 }, { id: "V2", type: "vsource", nodes: ["g", "0"], dc: 1 }], analysis: { type: "op" } }), /vto must be negative for a p-channel/);
  assert.match(issues({ components: [{ id: "U1", type: "opamp", nodes: ["a", "b", "b"], rail_high: 5 }, { id: "V1", type: "vsource", nodes: ["a", "0"], dc: 1 }, { id: "R1", type: "resistor", nodes: ["b", "0"], value: 1 }], analysis: { type: "op" } }), /give both rail_high and rail_low, or neither/);
  assert.match(issues({ components: [{ id: "V1", type: "vsource", nodes: ["a", "0"], wave: { kind: "pulse", high: 1, period: "1u", duty: 1.2 } }, { id: "R1", type: "resistor", nodes: ["a", "0"], value: 1 }], analysis: { type: "op" } }), /wave\.duty must be between 0 and 1/);
  assert.match(issues({ components: [{ id: "V1", type: "vsource", nodes: ["a", "0"], dc: 1, include: "/etc/passwd" }, { id: "R1", type: "resistor", nodes: ["a", "0"], value: 1 }], analysis: { type: "op" } }), /include is not a field of a vsource/);
});

test("v0.13 netlist: written by Aion from checked values — no directive, include or text of the host's can be in it", () => {
  const { circuit } = ok({ name: "Buck\n.control\nshell rm -rf ~\n.endc", components: [
    { id: "Vin", type: "vsource", nodes: ["in", "0"], dc: 24 }, { id: "Vg", type: "vsource", nodes: ["g", "0"], wave: { kind: "pulse", low: 0, high: 1, period: "10 us", duty: 0.5 } },
    { id: "S1", type: "switch", nodes: ["in", "sw"], control: ["g", "0"], on_resistance: "10m" }, { id: "D1", type: "diode", nodes: ["0", "sw"], model: "ideal" },
    { id: "L1", type: "inductor", nodes: ["sw", "out"], value: "100 uH", ic: 0 }, { id: "C1", type: "capacitor", nodes: ["out", "0"], value: "100 uF", ic: 0 }, { id: "RL", type: "resistor", nodes: ["out", "0"], value: 5 },
    { id: "U1", type: "opamp", nodes: ["out", "fb", "fb"], rail_high: 5, rail_low: 0 }, { id: "R3", type: "resistor", nodes: ["fb", "0"], value: "10k" },
  ], analysis: { type: "tran", stop: "10 ms", step: "100 ns", start: "8 ms", uic: true }, probes: ["v(out)", "i(L1)", "p(RL)", "p(Vin)", "v(sw,out)"] });
  const netlist = writeNetlist(circuit);
  const lines = netlist.text.trim().split("\n");
  assert.equal(lines.filter(line => /^\s*\.(control|endc|include|lib|system|shell)/i.test(line) || /\bshell\b/.test(line.replace(/^\*.*/, ""))).length, 0);
  assert.match(lines[0], /^\* Buck \.control shell rm -rf ~ \.endc - written by Aion$/, "the name is one comment line: its line breaks are gone");
  assert.deepEqual(lines.slice(1, 4), ["vvin in 0 DC 2.4e1", "vvg g 0 DC 0e0 PULSE(0e0 1e0 0e0 1e-8 1e-8 4.99e-6 1e-5)", "ss1 in sw g 0 sm_s1"]);
  assert.ok(lines.includes(".model sm_s1 SW(RON=1e-2 ROFF=1e6 VT=5e-1 VH=0e0)"));
  assert.ok(lines.includes("ll1 sw out 1e-4 IC=0e0"));
  assert.ok(lines.includes("bu1 _xu1o 0 V=2.5e0+2.5e0*tanh(4e4*(V(out)-V(fb)))"), "an op-amp with rails bends smoothly into them");
  assert.ok(lines.includes(".tran 1e-7 1e-2 8e-3 1e-7 uic"));
  assert.equal(lines.at(-1), ".end");
  assert.equal(lines.find(line => line.startsWith(".save")), ".save v(out) i(ll1) @rrl[i] i(vvin) v(in) v(sw)", "only what the probes need is kept");
  assert.ok(lines.every(line => /^[\x20-\x7e]*$/.test(line)), "plain ASCII");
  assert.deepEqual(netlist.vectors.map(v => [v.probe.text, v.voltage.join(" "), v.current ?? ""]), [["v(out)", "v(out)", ""], ["i(L1)", "", "i(ll1)"], ["p(RL)", "v(out) 0", "i(@rrl[i])"], ["p(Vin)", "v(in) 0", "i(vvin)"], ["v(sw,out)", "v(sw) v(out)", ""]]);
  assert.equal(currentVector(circuit.components.find(c => c.id === "D1")!), "i(@dd1[id])");
  assert.match(writeNetlist(ok({ components: RC, analysis: { type: "op" } }).circuit).text, /\.options savecurrents\n\.op\n\.end\n$/);
  assert.match(writeNetlist(ok({ components: RC, analysis: { type: "ac", from: 1, to: "100k" } }).circuit).text, /vv1 in 0 DC 0e0 AC 1e0 0e0\n[\s\S]*\.ac dec 20 1e0 1e5\n/);
  assert.match(writeNetlist(ok({ components: RC, analysis: { type: "dc", source: "V1", from: 0, to: 5, step: 0.5 } }).circuit).text, /\.dc vv1 0e0 5e0 5e-1\n/);
});

test("v0.13 the solver's output is read exactly, and measured: mean, RMS, ripple, frequency, corner, margin", () => {
  // A transient: a 1 kHz sine of 2 V on 5 V, sampled unevenly (as a solver steps).
  const n = 4001, rows: number[][] = [];
  for (let k = 0; k < n; k++) { const t = 4e-3 * (k / (n - 1)) ** 1.15; rows.push([t, 5 + 2 * Math.sin(2 * Math.PI * 1000 * t), 0.1]); }
  const { circuit } = ok({ components: RC, analysis: { type: "tran", stop: "4 ms", step: "1 us" }, probes: ["v(out)", "i(R1)", "p(R1)"] });
  const netlist = writeNetlist(circuit);
  const plot = parseRaw(raw("Transient Analysis", ["time", "v(out)", "v(in)", "i(@rr1[i])"].slice(0, 3).concat("i(@rr1[i])"), rows.map(row => [row[0], row[1], row[1] + 1, row[2]])));
  assert.deepEqual([plot.plot, plot.complex, plot.points, [...plot.vectors.keys()].join()], ["Transient Analysis", false, n, "time,v(out),v(in),i(@rr1[i])"]);
  const list = traces(plot, netlist, circuit.analysis), m = measure(list, circuit.analysis);
  assert.deepEqual(list.map(t => [t.probe, t.unit]), [["v(out)", "V"], ["i(R1)", "A"], ["p(R1)", "W"]]);
  assert.ok(Math.abs(m[0].values.mean - 5) < 1e-3 && Math.abs(m[0].values.rms - Math.sqrt(25 + 2)) < 1e-3, `time-weighted over uneven steps: mean ${m[0].values.mean}, RMS ${m[0].values.rms}`);
  assert.ok(Math.abs(m[0].values.ripple - 4) < 1e-3 && Math.abs(m[0].values.frequency - 1000) < 1, `ripple ${m[0].values.ripple}, ${m[0].values.frequency} Hz`);
  assert.match(m[0].text, /^v\(out\): mean 5 V, RMS 5\.196 V, 3 V to 7 V \(ripple 4 V peak-to-peak\), 1 kHz, /);
  assert.ok(Math.abs(m[2].values.mean - 0.1) < 1e-9, "p(R1) = (v(in) − v(out)) · i = 1 V · 0.1 A with these stand-in vectors");
  assert.equal(m[1].values.frequency, undefined, "a constant has no frequency");
  const window = overTime(list[0].x, list[0].y, 2e-3, 3e-3)!;
  assert.ok(Math.abs(window.mean - 5) < 1e-3, "a window of whole periods has the same mean");
  assert.equal(overTime(list[0].x, list[0].y, 1, 2), null);
  // An AC response: a single pole at 1 kHz with a gain of 100 — the corner, the 0 dB crossing and its phase.
  const acRows: number[][] = [];
  for (let k = 0; k <= 240; k++) { const f = 10 ** (1 + k / 40), w = f / 1000, d = 1 + w * w; acRows.push([f, 0, 100 / d, -100 * w / d]); }
  const ac = ok({ components: RC, analysis: { type: "ac", from: 10, to: "10meg", points_per_decade: 40 }, probes: ["v(out)"] });
  const acPlot = parseRaw(raw("AC Analysis", ["frequency", "v(out)"], acRows, true));
  assert.equal(acPlot.complex, true);
  const acList = traces(acPlot, writeNetlist(ac.circuit), ac.circuit.analysis), am = measure(acList, ac.circuit.analysis)[0];
  assert.ok(Math.abs(am.values.low_db - 40) < 0.01 && Math.abs(am.values.corner_frequency - 1000) < 2, `40 dB, corner ${am.values.corner_frequency} Hz`);
  assert.ok(Math.abs(am.values.unity_frequency - 1e5) < 300 && Math.abs(am.values.phase_margin - 90.57) < 0.3, `0 dB at ${am.values.unity_frequency} Hz, margin ${am.values.phase_margin}°`);
  assert.match(am.text, /^v\(out\): 40\.00 dB at 10 Hz, −3 dB at 1 kHz, crosses 0 dB at (?:100|99\.9\d) kHz with a phase of −89\.4° \(margin 90\.6° if this is a loop gain\)$/);
  assert.throws(() => parseRaw(new Uint8Array(Buffer.from("no data here"))), /no data section/);
  assert.throws(() => parseRaw(raw("x", ["a", "b"], [[1, 2]]).slice(0, -4)), /cut short/);
  assert.throws(() => traces(parseRaw(raw("Transient Analysis", ["time"], [[0], [1]])), netlist, circuit.analysis), /the solver did not report v\(out\)/);
});

test("v0.13 plots: light enough for a card, every peak kept, checked again where they arrive", () => {
  const x = Float64Array.from({ length: 50_000 }, (_, i) => i), y = Float64Array.from(x, v => v === 31_337 ? 99 : v === 12_345 ? -99 : Math.sin(v / 50));
  const small = decimate(x, y, PLOT_LIMITS.points);
  assert.ok(small.x.length <= PLOT_LIMITS.points + 1 && small.x.length > PLOT_LIMITS.points * 0.9);
  assert.ok(small.y.includes(99) && small.y.includes(-99), "a single-sample spike survives");
  assert.ok(small.x.every((v, i) => i === 0 || v > small.x[i - 1]), "in order");
  assert.deepEqual(decimate([1, 2, 3], [4, 5, 6], 100), { x: [1, 2, 3], y: [4, 5, 6] });
  const { circuit } = ok({ name: "RC", components: RC, analysis: { type: "ac", from: 10, to: "100k" }, probes: ["v(out)"] });
  const rows: number[][] = [];
  for (let k = 0; k <= 80; k++) { const f = 10 ** (1 + k / 20), w = f / 159.155, d = 1 + w * w; rows.push([f, 0, 1 / d, -w / d]); }
  const list = traces(parseRaw(raw("AC Analysis", ["frequency", "v(out)"], rows, true)), writeNetlist(circuit), circuit.analysis);
  const spec = buildPlot(circuit, list, measure(list, circuit.analysis), ["a note"], circuit.components.map(describeComponent))!;
  assert.deepEqual([spec.x, spec.panels.map(p => [p.label, p.unit, p.traces.length])], [{ label: "Frequency", unit: "Hz", log: true }, [["Gain", "dB", 1], ["Phase", "°", 1]]]);
  assert.equal(spec.rows.length, 1);
  assert.match(spec.rows[0].join(": "), /^v\(out\): −?0\.0\d dB at 10 Hz, −3 dB at 159\.\d Hz$/);
  assert.equal(buildPlot({ ...circuit, analysis: { type: "op" } }, list, [], [], []), null, "an operating point is numbers, not a plot");
  assert.deepEqual(checkPlot(JSON.parse(JSON.stringify(spec))), spec);
  const bytes = Buffer.from(JSON.stringify(spec));
  assert.equal(sniffMedia(bytes), PLOT_MIME, "the hub knows a plot by checking it, never by a claimed type");
  const broken = (change: (plot: PlotSpec) => void) => { const copy = JSON.parse(JSON.stringify(spec)) as PlotSpec; change(copy); return checkPlot(copy); };
  assert.equal(broken(p => { p.panels[0].traces[0].y.pop(); }), null, "x and y of unequal length");
  assert.equal(broken(p => { p.panels[0].traces[0].x[3] = -1; }), null, "a logarithmic axis cannot hold a negative frequency");
  assert.equal(broken(p => { (p.panels[0].traces[0].y as unknown[])[0] = "<script>"; }), null);
  assert.equal(broken(p => { p.panels = Array(5).fill(p.panels[0]); }), null);
  assert.equal(broken(p => { p.title = "x".repeat(81); }), null);
  assert.equal(sniffMedia(Buffer.from(JSON.stringify({ title: "x" }))), null);
  assert.equal(presentationSchema.safeParse({ kind: "artifact", type: "plot", title: "RC", plot: { id: "m0123456789abcdef01", mime: PLOT_MIME, bytes: 10 } }).success, true);
  assert.equal(presentationSchema.safeParse({ kind: "artifact", type: "plot", title: "RC" }).success, false, "a plot needs its plot");
  assert.equal(presentationSchema.safeParse({ kind: "artifact", type: "plot", title: "RC", plot: { id: "m0123456789abcdef01", mime: "image/png", bytes: 10 } }).success, false);
  // Layout: panels share one left margin and one x axis; decades are the ticks of a logarithmic axis.
  const domain = plotDomain(spec), left = plotLeft(spec);
  const panels = spec.panels.map((panel, i) => layoutPanel(panel, spec, domain, 520, 150, i === 1, left));
  assert.equal(panels[0].plot.x, panels[1].plot.x);
  assert.deepEqual(panels[1].xTicks.map(t => t.text), ["10 Hz", "100 Hz", "1 kHz", "10 kHz", "100 kHz"]);
  assert.ok(panels.every(p => p.paths[0].points.every(([px, py]) => px >= p.plot.x - 1e-6 && px <= p.plot.x + p.plot.width + 1e-6 && py >= p.plot.y - 1e-6 && py <= p.plot.y + p.plot.height + 1e-6)));
  assert.ok(Math.abs(valueAt({ x: [0, 1, 2], y: [0, 10, 0] }, 0.25) - 2.5) < 1e-12);
});

test("v0.13 the circuit service: a bench that is changed, not rebuilt; refusals that change nothing; no solver, no numbers", async () => {
  const ngspice: Ngspice = { path: "/stand-in/ngspice", version: "42", source: "test" };
  const netlists: string[] = [];
  // A stand-in solver: the operating point of the divider Aion wrote, read back from the netlist's own numbers.
  const stand = async (_: Ngspice, netlist: string): Promise<SolveResult> => {
    netlists.push(netlist);
    const value = (name: string) => Number(new RegExp(`^${name} \\S+ \\S+ (?:DC )?(\\S+)`, "m").exec(netlist)![1]);
    const v = value("vv1"), r1 = value("rr1"), r2 = value("rr2");
    return { ok: true, raw: raw("Operating Point", ["v(in)", "v(mid)", "i(vv1)", "i(@rr1[i])", "i(@rr2[i])"], [[v, v * r2 / (r1 + r2), -v / (r1 + r2), v / (r1 + r2), v / (r1 + r2)]]), log: "", seconds: 0.01, warnings: [] };
  };
  const root = tempHome();
  const service = new CircuitService({ root, find: async () => ngspice, solve: stand });
  const divider = { name: "Divider", components: [{ id: "V1", type: "vsource", nodes: ["in", "0"], dc: "12 V" }, { id: "R1", type: "resistor", nodes: ["in", "mid"], value: "10k" }, { id: "R2", type: "resistor", nodes: ["mid", "0"], value: "4.7k" }], analysis: { type: "op" }, probes: ["v(mid)", "i(R1)"] };
  assert.match((await service.handle({ set: { R1: "1k" } })).message, /^no-circuit: there is no circuit on the bench yet/);
  const first = await service.handle({ circuit: divider });
  assert.equal(first.ok, true, first.message);
  assert.match(first.message, /^Simulated "Divider" with ngspice 42: DC operating point \(1 points, 0\.01 s\)\. v\(mid\) = 3\.837 V\. i\(R1\) = 816\.3 µA\./);
  assert.match(first.message, /These numbers are the solver's/);
  assert.deepEqual([first.data.solver, first.data.components], ["ngspice 42", ["V1 vsource in–0: 12 V DC", "R1 resistor in–mid: 10 kΩ", "R2 resistor mid–0: 4.7 kΩ"]]);
  assert.equal(first.plot, undefined);
  assert.deepEqual(first.readings, ["v(mid) = 3.837 V", "i(R1) = 816.3 µA"]);
  assert.ok(existsSync(join(root, "bench.json")));
  // "Make R2 10k": the bench changes; the result carries the reading before.
  const second = await service.handle({ set: { R2: "10k", "V1.dc": 9 } });
  assert.equal(second.ok, true, second.message);
  assert.match(second.message, /v\(mid\) = 4\.5 V/);
  assert.deepEqual((second.data.before as Record<string, { value: number }>)["v(mid)"], { value: 3.83673 });
  assert.match(netlists[1], /^rr2 mid 0 1e4$/m);
  // Refusals change nothing.
  const kept = readFileSync(join(root, "bench.json"), "utf8");
  for (const [request, says] of [
    [{ set: { R9: "1k" } }, /^circuit-invalid: set: there is no component "R9" \(components: V1, R1, R2\)/],
    [{ set: { V1: 5 } }, /say which field of V1 to change, e\.g\. "V1\.dc"/],
    [{ set: { "R1.__proto__.x": 1 } }, /is not a field path/],
    [{ set: { R1: "lots" } }, /^circuit-invalid: 1 problem — 1\. R1: value: "lots" is not a resistance.*the circuit on the bench is unchanged/],
    [{ probes: ["v(nope)"] }, /there is no node "nope"/],
    [{}, /^nothing-to-do/],
    [{ measure: { from: "1 ms" } }, /measure takes from and to .* a transient analysis/],
  ] as const) {
    const reply = await service.handle(request as never);
    assert.equal(reply.ok, false);
    assert.match(reply.message, says);
  }
  assert.equal(readFileSync(join(root, "bench.json"), "utf8"), kept);
  // The solver's own failure, and no solver at all.
  const failing = new CircuitService({ root: tempHome(), find: async () => ngspice, solve: async () => ({ ok: false, code: "no-convergence", message: "the transient did not converge.", log: "" }) });
  assert.match((await failing.handle({ circuit: divider })).message, /^no-convergence: the transient did not converge\. Nothing is shown/);
  const absent = new CircuitService({ root: tempHome(), find: async () => null });
  const none = await absent.handle({ circuit: divider });
  assert.equal(none.ok, false);
  assert.match(none.message, /^backend-unavailable: ngspice is not installed.*brew install ngspice.*checked \(3 components\) but not simulated: say so, and never estimate the result/);
  assert.deepEqual(await absent.status(), { available: false, help: (await absent.status()).help });
  assert.match(explainLog("Warning: singular matrix:  check node b\n")!.message, /no DC path to ground/);
  assert.equal(explainLog("doAnalyses: Timestep too small; time = 1e-9")!.code, "no-convergence");
  assert.equal(explainLog("Error: unknown subckt: x1")!.code, "solver-error");
  assert.equal(explainLog("Total analysis time (seconds) = 0.001"), null);
  assert.deepEqual(ngspiceCandidates({ AION_NGSPICE: "/x/ngspice", PATH: "/a:/b" }, "linux").map(c => c.path), ["/x/ngspice", "/usr/bin/ngspice", "/usr/local/bin/ngspice", "/a/ngspice", "/b/ngspice"]);
});

test("v0.13 simulate circuit: through the tool — checked, solved, shown as a result or a plot, and never reported without a solver", async () => {
  const ngspice: Ngspice = { path: "/stand-in/ngspice", version: "42", source: "test" };
  const rows: number[][] = [];
  for (let k = 0; k <= 500; k++) { const t = 5e-3 * k / 500; rows.push([t, 5 * (1 - Math.exp(-t / 1e-3))]); }
  const circuits = new CircuitService({ root: tempHome(), find: async () => ngspice, solve: async (_, netlist) => /\.op/.test(netlist)
    ? { ok: true, raw: raw("Operating Point", ["v(in)", "v(out)"], [[5, 5]]), log: "", seconds: 0.01, warnings: [] }
    : { ok: true, raw: raw("Transient Analysis", ["time", "v(out)"], rows), log: "", seconds: 0.02, warnings: [] } });
  const aion = await connectAion({ circuits });
  type Result = { isError?: boolean; content: { text: string }[]; structuredContent?: { simulation: Record<string, unknown>; presentation: { kind: string; route: string; description: string } } };
  try {
    const step = { name: "RC step", components: [{ ...RC[0], dc: 5, ac: undefined }, RC[1], RC[2]], analysis: { type: "tran", stop: "5 ms", step: "10 us" }, probes: ["v(out)"] };
    const shown = await aion.call("simulate", { action: "circuit", args: { circuit: step } }) as Result;
    assert.equal(shown.isError, undefined, shown.content[0].text);
    assert.match(shown.content[0].text, /^Simulated "RC step" with ngspice 42: transient, 5 ms \(501 points, 0\.02 s\)\. v\(out\): mean /);
    assert.deepEqual([shown.structuredContent!.presentation.kind, shown.structuredContent!.presentation.route, shown.structuredContent!.presentation.description], ["artifact", "card", "plot: RC step"]);
    const snapshot = await aion.link.run(backend => backend.state());
    const plot = (snapshot.presentation as { plot: { id: string; mime: string } }).plot;
    assert.equal(plot.mime, PLOT_MIME);
    const media = await aion.link.run(backend => backend.media(plot.id));
    const spec = checkPlot(JSON.parse(media!.data.toString("utf8")))!;
    assert.deepEqual([spec.title, spec.x.label, spec.panels[0].label, spec.panels[0].traces[0].name, spec.circuit.length], ["RC step", "Time", "Voltage", "v(out)", 3]);
    const op = await aion.call("simulate", { action: "circuit", args: { analysis: { type: "op" } } }) as Result;
    assert.equal(op.structuredContent!.presentation.kind, "result", "an operating point is shown as its readings");
    assert.match(op.content[0].text, /DC operating point \(1 points, 0\.01 s\)\. v\(out\) = 5 V/);
    const refused = await aion.call("simulate", { action: "circuit", args: { circuit: { components: [{ id: "R1", type: "resistor", nodes: ["a", "0"], value: "x" }], analysis: { type: "op" } } } }) as Result;
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /^circuit-invalid: .*Tell the user plainly; never say it worked, and never give numbers the solver did not\./s);
    assert.match(((await aion.call("simulate", { action: "circuit", args: { netlist: ".control\nshell ls\n.endc" } })) as Result).content[0].text, /^invalid-arguments: circuit: .*circuit reference/s, "raw netlist text is not an argument");
    const status = await aion.call("simulate", { action: "status" }) as Result;
    assert.deepEqual(status.structuredContent!.simulation.circuit, { available: true, version: "42", path: "/stand-in/ngspice" });
  } finally { await aion.close(); }
});

test("v0.13 skill: circuits are taught with their honesty rules, and the reference lists every component and analysis", () => {
  const skill = discoverSkills().find(item => item.name === "aion-presence")!;
  assert.match(skill.body, /`action: "circuit"`/);
  assert.ok(skill.body.includes("(references/circuit.md)"));
  assert.match(skill.body, /Never invent a waveform, a gain or a margin/);
  const reference = skill.references.find(item => item.file === "references/circuit.md")!.text;
  for (const type of ["resistor", "capacitor", "inductor", "coupling", "vsource", "isource", "diode", "switch", "mosfet", "bjt", "opamp", "vcvs", "vccs"]) assert.ok(reference.includes(`\`${type}\``), type);
  for (const analysis of ["op", "dc", "ac", "tran"]) assert.ok(reference.includes(`\`${analysis}\``), analysis);
  assert.match(reference, /`M` is mega/);
  assert.match(reference, /generic models/i);
  // Every circuit in the reference is one Aion accepts.
  const blocks = [...reference.matchAll(/```json\n([\s\S]*?)```/g)].map(match => JSON.parse(match[1]) as { circuit?: unknown });
  assert.ok(blocks.length >= 3);
  for (const block of blocks) if (block.circuit) ok(block.circuit);
});
