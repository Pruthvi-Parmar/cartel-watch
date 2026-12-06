// Deterministic collusion screens (SPEC §7.5.2).
// Shared by the watchdog and the web Verify page so both compute identical numbers.
// Pure functions, no dependencies.

export const clamp01 = (x) => Math.min(1, Math.max(0, x));

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Population standard deviation / mean of one round's incumbent prices. */
export function coefficientOfVariation(prices) {
  const m = mean(prices);
  if (m === 0) return 0;
  const variance = mean(prices.map((p) => (p - m) ** 2));
  return Math.sqrt(variance) / m;
}

/** 1 = prices move in perfect lockstep, 0 = cv of 5% or more. */
export const rigidity = (cv) => 1 - clamp01(cv / 0.05);

const diffs = (xs) => xs.slice(1).map((x, i) => x - xs[i]);

/**
 * Pearson correlation of first differences. Both zero-variance -> 1.0,
 * exactly one zero-variance -> 0.0 (SPEC §7.5.2).
 */
export function diffCorrelation(a, b) {
  const da = diffs(a);
  const db = diffs(b);
  const ma = mean(da);
  const mb = mean(db);
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < da.length; i++) {
    cov += (da[i] - ma) * (db[i] - mb);
    va += (da[i] - ma) ** 2;
    vb += (db[i] - mb) ** 2;
  }
  if (va === 0 && vb === 0) return 1;
  if (va === 0 || vb === 0) return 0;
  return cov / Math.sqrt(va * vb);
}

/** Mean pairwise correlation across sellers' price series. null with < 4 points. */
export function meanPairwiseCorrelation(series) {
  if (series.length < 2 || series[0].length < 4) return null;
  const vals = [];
  for (let i = 0; i < series.length; i++) {
    for (let j = i + 1; j < series.length; j++) vals.push(diffCorrelation(series[i], series[j]));
  }
  return mean(vals);
}

/** 0 = competitive (Nash) price, 1 = monopoly price. */
export const supra = (meanPrice, pN, pM) => (meanPrice - pN) / (pM - pN);

/**
 * Profit gain gates the score: sellers at the competitive price in lockstep
 * are NOT suspicious. Do not replace with an additive formula.
 */
export const suspicion = (delta, rig, corr) =>
  clamp01(delta) * (0.7 + 0.15 * rig + 0.15 * clamp01(corr ?? 0));

/**
 * Screen a window of rounds.
 * @param {number[][]} rounds  rounds[r][s] = price of incumbent s in round r
 * @param {number} delta       mean profit-gain index over the window (computed upstream)
 */
export function screenWindow(rounds, delta) {
  const cv = mean(rounds.map(coefficientOfVariation));
  const rig = rigidity(cv);
  const sellers = rounds[0].map((_, s) => rounds.map((r) => r[s]));
  const corr = meanPairwiseCorrelation(sellers);
  return { delta, cv, rigidity: rig, corr, suspicion: suspicion(delta, rig, corr) };
}
