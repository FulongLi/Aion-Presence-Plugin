import { SPEC, type Analysis, type Circuit, type Component, type Probe, parseProbe } from "./circuit";
import { spiceNumber as n } from "./units";

/**
 * The netlist ngspice is given (v0.13), written by Aion from a checked circuit: every name is one Aion made from a
 * checked id or node, every value a number Aion formatted. There is no `.control` block, no `.include`, no `.lib` and
 * no text from the host anywhere in it.
 */
export const elementName = (c: Component) => `${SPEC[c.type].letter}${c.id}`.toLowerCase();
const internal = (c: Component, suffix: string) => `_x${c.id.toLowerCase()}${suffix}`;

function sourceValue(c: Component): string {
  const parts: string[] = [];
  if (c.params.dc !== undefined || (!c.wave && c.params.ac === undefined)) parts.push(`DC ${n(c.params.dc ?? 0)}`);
  else if (c.wave) parts.push(`DC ${n(c.wave.kind === "sine" ? c.wave.offset : c.wave.kind === "pulse" ? c.wave.low : c.wave.points[0][1])}`);
  if (c.params.ac) parts.push(`AC ${n(c.params.ac)} ${n(c.params.ac_phase ?? 0)}`);
  const w = c.wave;
  if (w?.kind === "sine") parts.push(`SIN(${[w.offset, w.amplitude, w.frequency, w.delay, 0, w.phase].map(n).join(" ")})`);
  if (w?.kind === "pulse") parts.push(`PULSE(${[w.low, w.high, w.delay, w.rise, w.fall, w.width, w.period].map(n).join(" ")})`);
  if (w?.kind === "pwl") parts.push(`PWL(${w.points.map(([t, v]) => `${n(t)} ${n(v)}`).join(" ")})`);
  return parts.join(" ");
}

function element(c: Component, all: Component[]): string[] {
  const name = elementName(c), p = c.params, [a, b, d] = c.nodes;
  switch (c.type) {
    case "resistor": return [`${name} ${a} ${b} ${n(p.value)}`];
    case "capacitor": return [`${name} ${a} ${b} ${n(p.value)}${p.ic !== undefined ? ` IC=${n(p.ic)}` : ""}`];
    case "inductor": return [`${name} ${a} ${b} ${n(p.value)}${p.ic !== undefined ? ` IC=${n(p.ic)}` : ""}`];
    case "coupling": return [`${name} ${c.inductors!.map(id => elementName(all.find(o => o.id === id)!)).join(" ")} ${n(p.k)}`];
    case "vsource": case "isource": return [`${name} ${a} ${b} ${sourceValue(c)}`];
    case "diode": {
      const model = `dm_${c.id.toLowerCase()}`;
      return [`${name} ${a} ${b} ${model}`, `.model ${model} D(IS=${n(p.is)} N=${n(p.n)} RS=${n(p.rs)}${p.cjo !== undefined ? ` CJO=${n(p.cjo)}` : ""}${p.bv !== undefined ? ` BV=${n(p.bv)}` : ""})`];
    }
    case "switch": {
      const model = `sm_${c.id.toLowerCase()}`;
      return [`${name} ${a} ${b} ${c.control![0]} ${c.control![1]} ${model}`, `.model ${model} SW(RON=${n(p.on_resistance)} ROFF=${n(p.off_resistance)} VT=${n(p.threshold)} VH=${n(p.hysteresis)})`];
    }
    case "mosfet": {
      const model = `mm_${c.id.toLowerCase()}`;
      // The body is tied to the source; W = L, so Kp is the device's own transconductance parameter.
      return [`${name} ${a} ${b} ${d} ${d} ${model} W=1 L=1`, `.model ${model} ${c.variant === "p" ? "PMOS" : "NMOS"}(LEVEL=1 VTO=${n(p.vto)} KP=${n(p.kp)} LAMBDA=${n(p.lambda)})`];
    }
    case "bjt": {
      const model = `qm_${c.id.toLowerCase()}`;
      return [`${name} ${a} ${b} ${d} ${model}`, `.model ${model} ${c.variant === "pnp" ? "PNP" : "NPN"}(BF=${n(p.bf)} IS=${n(p.is)}${p.vaf !== undefined ? ` VAF=${n(p.vaf)}` : ""})`];
    }
    case "opamp": {
      // A behavioural amplifier: gain × (v+ − v−), bent smoothly into its rails when it has them; a large input
      // resistance gives both inputs a path, an output resistance keeps the output from being an ideal source.
      const out = internal(c, "o"), diff = `(V(${a})-V(${b}))`;
      const mid = ((p.rail_high ?? 0) + (p.rail_low ?? 0)) / 2, half = ((p.rail_high ?? 0) - (p.rail_low ?? 0)) / 2;
      const value = p.rail_high === undefined ? `${n(p.gain)}*${diff}` : `${n(mid)}+${n(half)}*tanh(${n(p.gain / half)}*${diff})`;
      return [`${name} ${out} 0 V=${value}`, `r${name}o ${out} ${d} ${n(p.output_resistance)}`, `r${name}i ${a} ${b} 1e12`];
    }
    case "vcvs": case "vccs": return [`${name} ${a} ${b} ${c.control![0]} ${c.control![1]} ${n(p.gain)}`];
  }
}

/** ngspice's name for a component's current (Aion reads `i(ID)` from it). */
export function currentVector(c: Component): string {
  const name = elementName(c);
  switch (c.type) {
    case "inductor": case "vsource": case "vcvs": return `i(${name})`;
    case "diode": case "mosfet": return `i(@${name}[id])`;
    case "bjt": return `i(@${name}[ic])`;
    case "isource": return `i(@${name}[current])`;
    default: return `i(@${name}[i])`;
  }
}
/** What `.save` is asked for to get that vector. */
const saveName = (vector: string) => vector.startsWith("i(@") ? vector.slice(2, -1) : vector;

function analysisLine(a: Analysis, components: Component[]): string {
  switch (a.type) {
    case "op": return ".op";
    case "dc": return `.dc ${elementName(components.find(c => c.id === a.source)!)} ${n(a.from)} ${n(a.to)} ${n(a.step)}`;
    case "ac": return `.ac dec ${a.pointsPerDecade} ${n(a.from)} ${n(a.to)}`;
    default: return `.tran ${n(a.step)} ${n(a.stop)} ${n(a.start)}${a.maxStep !== undefined ? ` ${n(a.maxStep)}` : a.start ? ` ${n(a.step)}` : ""}${a.uic ? " uic" : ""}`;
  }
}

export interface Netlist { text: string; /** For each probe, the vectors it needs from the raw file. */ vectors: { probe: Probe; voltage: string[]; current?: string; component?: Component }[] }

/** The netlist for a checked circuit, and where each probe's numbers will be found in ngspice's output. */
export function writeNetlist(circuit: Circuit): Netlist {
  const lines = [`* ${circuit.name.replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim()} - written by Aion`];
  for (const c of circuit.components) lines.push(...element(c, circuit.components));
  const vectors: Netlist["vectors"] = [], save = new Set<string>();
  for (const text of circuit.probes) {
    const probe = parseProbe(text)!;
    if (probe.kind === "v") {
      const voltage = [probe.a, probe.b].filter((node): node is string => !!node && node !== "0").map(node => `v(${node})`);
      voltage.forEach(v => save.add(v));
      vectors.push({ probe, voltage });
    } else {
      const component = circuit.components.find(c => c.id === probe.id)!, current = currentVector(component);
      save.add(saveName(current));
      // Power needs the voltage across the component too: across drain–source for a MOSFET, collector–emitter for a BJT.
      const across = component.type === "mosfet" || component.type === "bjt" ? [component.nodes[0], component.nodes[2]] : component.nodes.slice(0, 2);
      const voltage = probe.kind === "p" ? across.filter(node => node !== "0").map(node => `v(${node})`) : [];
      voltage.forEach(v => save.add(v));
      vectors.push({ probe, voltage: probe.kind === "p" ? across.map(node => node === "0" ? "0" : `v(${node})`) : [], current, component });
    }
  }
  // Every node voltage is small to keep for an operating point; otherwise only what the probes need.
  if (circuit.analysis.type !== "op" && save.size) lines.push(`.save ${[...save].join(" ")}`);
  else lines.push(".options savecurrents");
  lines.push(analysisLine(circuit.analysis, circuit.components), ".end");
  return { text: `${lines.join("\n")}\n`, vectors };
}
