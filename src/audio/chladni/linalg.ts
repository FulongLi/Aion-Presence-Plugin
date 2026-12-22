/**
 * The little linear algebra the plate needs: Gauss–Legendre quadrature, Legendre polynomials with two derivatives,
 * and the eigenvalues and eigenvectors of a symmetric matrix (cyclic Jacobi — small matrices, solved once a plate).
 */

/** Gauss–Legendre nodes and weights on [−1, 1] (Newton on P_n, exact for polynomials up to degree 2n − 1). */
export function gaussLegendre(n: number): { x: Float64Array; w: Float64Array } {
  const x = new Float64Array(n), w = new Float64Array(n);
  for (let i = 0; i < Math.ceil(n / 2); i++) {
    let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), dp = 1;
    for (let iteration = 0; iteration < 60; iteration++) {
      let p0 = 1, p1 = z;
      for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
      dp = n * (z * p1 - p0) / (z * z - 1);
      const step = p1 / dp;
      z -= step;
      if (Math.abs(step) < 1e-15) break;
    }
    x[i] = -z; x[n - 1 - i] = z;
    w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * dp * dp);
  }
  return { x, w };
}

/** P_0 … P_max at x, with their first and second derivatives. */
export function legendre(max: number, x: number): { p: Float64Array; d1: Float64Array; d2: Float64Array } {
  const p = new Float64Array(max + 1), d1 = new Float64Array(max + 1), d2 = new Float64Array(max + 1);
  p[0] = 1;
  if (max >= 1) { p[1] = x; d1[1] = 1; }
  for (let n = 2; n <= max; n++) {
    p[n] = ((2 * n - 1) * x * p[n - 1] - (n - 1) * p[n - 2]) / n;
    // P'_n = P'_{n−2} + (2n − 1) P_{n−1}, and the same once more for the second derivative.
    d1[n] = d1[n - 2] + (2 * n - 1) * p[n - 1];
    d2[n] = d2[n - 2] + (2 * n - 1) * d1[n - 1];
  }
  return { p, d1, d2 };
}

/**
 * Eigenvalues (ascending) and eigenvectors (columns of `vectors`, row-major n × n) of a symmetric matrix, by cyclic
 * Jacobi rotations. `matrix` is row-major and is not changed.
 */
export function symmetricEigen(matrix: Float64Array, n: number): { values: Float64Array; vectors: Float64Array } {
  const a = Float64Array.from(matrix), v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i * n + j] * a[i * n + j];
    if (off < 1e-22) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      const apq = a[p * n + q];
      if (Math.abs(apq) < 1e-300) continue;
      const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k * n + p], akq = a[k * n + q]; a[k * n + p] = c * akp - s * akq; a[k * n + q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p * n + k], aqk = a[q * n + k]; a[p * n + k] = c * apk - s * aqk; a[q * n + k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = v[k * n + p], vkq = v[k * n + q]; v[k * n + p] = c * vkp - s * vkq; v[k * n + q] = s * vkp + c * vkq; }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[i * n + i] - a[j * n + j]);
  const values = new Float64Array(n), vectors = new Float64Array(n * n);
  order.forEach((from, to) => { values[to] = a[from * n + from]; for (let k = 0; k < n; k++) vectors[k * n + to] = v[k * n + from]; });
  return { values, vectors };
}

/** The Bessel function J_m(x) for integer m ≥ 0, by Bessel's integral (a periodic integrand: the trapezoid rule converges fast). */
export function besselJ(m: number, x: number): number {
  // (N midpoints on the half period are 2N on the whole: every harmonic the integrand has below 2N is exact, and it
  // has none to speak of beyond |x| + m.)
  const steps = Math.ceil((Math.abs(x) + m) / 2) + 20;
  let sum = 0;
  for (let k = 0; k < steps; k++) { const tau = Math.PI * (k + 0.5) / steps; sum += Math.cos(m * tau - x * Math.sin(tau)); }
  return sum / steps;
}

/** The first `count` positive zeros of J_m (bracketed by a scan, then bisected). */
export function besselZeros(m: number, count: number): number[] {
  const zeros: number[] = [];
  let x = Math.max(0.5, m), before = besselJ(m, x);
  while (zeros.length < count) {
    const next = x + 0.25, after = besselJ(m, next);
    if (before * after < 0) {
      let lo = x, hi = next, flo = before;
      for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2, fm = besselJ(m, mid); if (flo * fm <= 0) hi = mid; else { lo = mid; flo = fm; } }
      zeros.push((lo + hi) / 2);
    }
    x = next; before = after;
  }
  return zeros;
}
