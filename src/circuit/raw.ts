/**
 * ngspice's raw output (v0.13), read exactly: a text header naming the plot and its vectors, then the values as
 * little-endian doubles — one per vector and point, or a real and imaginary pair for an AC analysis. Pure.
 */
export interface RawPlot {
  plot: string; complex: boolean; points: number;
  /** By ngspice's (lower-case) name: `time`, `frequency`, `v(out)`, `i(vv1)`, `i(@rr1[i])`. */
  vectors: Map<string, Float64Array>;
  /** The imaginary parts, for a complex plot. */
  imaginary: Map<string, Float64Array>;
}

export class RawError extends Error {}

export function parseRaw(bytes: Uint8Array): RawPlot {
  const marker = Buffer.from("Binary:\n");
  const at = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(marker);
  if (at < 0) throw new RawError("the solver's output has no data section");
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, at).toString("latin1").split("\n");
  const field = (name: string) => header.find(line => line.startsWith(`${name}:`))?.slice(name.length + 1).trim() ?? "";
  const count = Number(field("No. Variables")), points = Number(field("No. Points"));
  const complex = /complex/i.test(field("Flags"));
  if (!Number.isInteger(count) || !Number.isInteger(points) || count < 1 || points < 0) throw new RawError("the solver's output header is not understood");
  const start = header.findIndex(line => line.startsWith("Variables:"));
  const names = header.slice(start + 1, start + 1 + count).map(line => line.trim().split(/\s+/)[1]?.toLowerCase());
  if (names.length !== count || names.some(name => !name)) throw new RawError("the solver's output lists fewer vectors than it declares");
  const width = complex ? 2 : 1, need = count * points * width * 8, offset = at + marker.length;
  if (bytes.byteLength - offset < need) throw new RawError(`the solver's output is cut short (${bytes.byteLength - offset} of ${need} bytes)`);
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, need);
  const vectors = new Map<string, Float64Array>(), imaginary = new Map<string, Float64Array>();
  for (const name of names) { vectors.set(name, new Float64Array(points)); if (complex) imaginary.set(name, new Float64Array(points)); }
  for (let p = 0; p < points; p++) for (let v = 0; v < count; v++) {
    const base = (p * count + v) * width * 8;
    vectors.get(names[v])![p] = view.getFloat64(base, true);
    if (complex) imaginary.get(names[v])![p] = view.getFloat64(base + 8, true);
  }
  return { plot: field("Plotname"), complex, points, vectors, imaginary };
}
