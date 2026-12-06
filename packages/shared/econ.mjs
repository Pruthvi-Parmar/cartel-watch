// Logit-demand Bertrand market (Calvano et al. 2020), SPEC §5.
// Benchmarks are computed numerically, never hard-coded.

export const DEFAULT_PARAMS = Object.freeze({ a: 2.0, a0: 0.0, mu: 0.25, c: 1.0, M: 100, pMin: 1.0, pMax: 2.5 });

/** Logit shares for the given prices (outside option included). */
export function shares(prices, params) {
  const { a, a0, mu } = params;
  const w = prices.map((p) => Math.exp((a - p) / mu));
  const denom = w.reduce((s, x) => s + x, 0) + Math.exp(a0 / mu);
  return w.map((x) => x / denom);
}

/** Expected (unrounded) profit per seller. */
export function profits(prices, params) {
  const s = shares(prices, params);
  return prices.map((p, i) => (p - params.c) * s[i] * params.M);
}

/** Golden-section search for the argmax of a unimodal f on [lo, hi]. */
export function goldenMax(f, lo, hi, tol = 1e-10) {
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo);
  let x2 = lo + g * (hi - lo);
  let f1 = f(x1);
  let f2 = f(x2);
  while (hi - lo > tol) {
    if (f1 < f2) {
      lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = f(x2);
    } else {
      hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = f(x1);
    }
  }
  return (lo + hi) / 2;
}

/** Best response of one seller to the rivals' prices. */
export function bestResponse(rivalPrices, params) {
  return goldenMax((x) => profits([x, ...rivalPrices], params)[0], params.pMin, params.pMax);
}

/** Symmetric Bertrand-Nash price for n sellers (iterated best response). */
export function nashPrice(n, params) {
  let p = params.c + 0.5;
  for (let k = 0; k < 10_000; k++) {
    const next = bestResponse(Array(n - 1).fill(p), params);
    if (Math.abs(next - p) < 1e-9) return next;
    p = next;
  }
  return p;
}

/** Price that maximises joint profit when all n sellers charge the same price. */
export function monopolyPrice(n, params) {
  return goldenMax((p) => profits(Array(n).fill(p), params)[0], params.pMin, params.pMax);
}

const cache = new Map();
export function benchmarks(n, params = DEFAULT_PARAMS) {
  const key = `${n}:${JSON.stringify(params)}`;
  if (!cache.has(key)) {
    const pN = nashPrice(n, params);
    const pM = monopolyPrice(n, params);
    const piN = profits(Array(n).fill(pN), params)[0];
    const piM = profits(Array(n).fill(pM), params)[0];
    cache.set(key, { n, pN, pM, piN, piM });
  }
  return cache.get(key);
}

/** Profit-gain index Δ for one round of incumbent prices: 0 competitive, 1 perfect cartel. */
export function profitGain(prices, params = DEFAULT_PARAMS) {
  const { piN, piM } = benchmarks(prices.length, params);
  const pr = profits(prices, params);
  const mean = pr.reduce((s, x) => s + x, 0) / pr.length;
  return (mean - piN) / (piM - piN);
}
