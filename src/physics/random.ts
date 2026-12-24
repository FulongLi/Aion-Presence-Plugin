/** A small seeded generator (mulberry32): the same seed, the same experiment — on every device and in every test. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws from a density tabulated on an even grid over [from, to] (inverse of its cumulative sum, linear inside a cell).
 * `density` need not be normalised.
 */
export function tabulated(density: ArrayLike<number>, from: number, to: number): { draw(u: number): number; total: number; quantile(share: number): number } {
  const n = density.length, step = (to - from) / (n - 1), cumulative = new Float64Array(n);
  for (let i = 1; i < n; i++) cumulative[i] = cumulative[i - 1] + (density[i - 1] + density[i]) * 0.5 * step;
  const total = cumulative[n - 1];
  const quantile = (share: number) => {
    const want = Math.min(1, Math.max(0, share)) * total;
    let low = 0, high = n - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (cumulative[mid] <= want) low = mid; else high = mid; }
    const span = cumulative[high] - cumulative[low];
    return from + (low + (span > 0 ? (want - cumulative[low]) / span : 0)) * step;
  };
  return { draw: quantile, total, quantile };
}
