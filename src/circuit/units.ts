/**
 * Quantities as engineers write them (v0.13): "10k", "4.7 µF", "100n", "1meg", "2.2 kΩ", "50 kHz", "5 ms". A bare number
 * is the SI unit. Every value Aion reads is said back in the result (`formatEng`), so a misread prefix is seen, not
 * silently simulated.
 *
 * Prefixes: f p n u/µ m k meg M G T. **`m` is milli and `M` is mega** (as in SI; SPICE itself would read both as milli) —
 * "1M" for a resistor is one megohm, and the result says "1 MΩ".
 */
export const QUANTITY_KINDS = ["resistance", "capacitance", "inductance", "voltage", "current", "time", "frequency", "conductance", "number"] as const;
export type QuantityKind = typeof QUANTITY_KINDS[number];

const UNIT: Record<QuantityKind, { symbol: string; strip: RegExp | null }> = {
  resistance: { symbol: "Ω", strip: /(?:Ω|ohms?|R)$/i },
  capacitance: { symbol: "F", strip: /F$/ },
  inductance: { symbol: "H", strip: /H$/ },
  voltage: { symbol: "V", strip: /V$/ },
  current: { symbol: "A", strip: /A$/ },
  time: { symbol: "s", strip: /s(?:ec)?$/ },
  frequency: { symbol: "Hz", strip: /hz$/i },
  conductance: { symbol: "S", strip: /S$/ },
  number: { symbol: "", strip: null },
};
const PREFIX: Record<string, number> = { "": 1, f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3, k: 1e3, K: 1e3, meg: 1e6, Meg: 1e6, MEG: 1e6, M: 1e6, G: 1e9, g: 1e9, T: 1e12 };

/** A quantity in SI units, or null when the text is not one. */
export function parseQuantity(value: unknown, kind: QuantityKind): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.length > 40) return null;
  const match = /^\s*([+\-−]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*?)\s*$/.exec(value);
  if (!match) return null;
  const number = Number(match[1].replace("−", "-"));
  let rest = match[2].replace(/\s+/g, "");
  const unit = UNIT[kind].strip;
  if (unit && unit.test(rest)) rest = rest.replace(unit, "");
  const factor = PREFIX[rest];
  return factor === undefined || !Number.isFinite(number) ? null : number * factor;
}

const SCALES: [number, string][] = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];

/** A value in engineering notation with its unit: 4700 Ω → "4.7 kΩ", 1e-6 F → "1 µF", 0.0125 A → "12.5 mA". */
export function formatEng(value: number, unit = "", digits = 4): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return unit ? `0 ${unit}` : "0";
  const magnitude = Math.abs(value);
  const [scale, prefix] = SCALES.find(([limit]) => magnitude >= limit * 0.99999) ?? SCALES[SCALES.length - 1];
  const scaled = Number((value / scale).toPrecision(digits));
  const text = String(scaled).replace("-", "−");
  return unit || prefix ? `${text} ${prefix}${unit}` : text;
}

export const unitSymbol = (kind: QuantityKind) => UNIT[kind].symbol;

/** A number for a netlist: plain exponent notation, never a suffix another tool could read differently. */
export const spiceNumber = (value: number) => Number(value.toPrecision(12)).toExponential().replace("e+", "e");
