import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coefficientOfVariation,
  diffCorrelation,
  meanPairwiseCorrelation,
  rigidity,
  screenWindow,
  supra,
  suspicion,
} from "./metrics.mjs";

test("cv of identical prices is 0 and rigidity is 1", () => {
  assert.equal(coefficientOfVariation([2, 2, 2]), 0);
  assert.equal(rigidity(0), 1);
  assert.equal(rigidity(0.1), 0);
});

test("zero-variance correlation rules", () => {
  assert.equal(diffCorrelation([1, 1, 1, 1], [2, 2, 2, 2]), 1);
  assert.equal(diffCorrelation([1, 1, 1, 1], [1, 2, 1, 2]), 0);
});

test("lockstep price moves correlate at 1", () => {
  const c = diffCorrelation([1, 2, 1.5, 3], [2, 3, 2.5, 4]);
  assert.ok(Math.abs(c - 1) < 1e-12);
});

test("fewer than 4 points gives null correlation", () => {
  assert.equal(meanPairwiseCorrelation([[1, 2, 3], [1, 2, 3]]), null);
});

test("competitive lockstep is NOT suspicious (profit gain gates the score)", () => {
  assert.equal(suspicion(0, 1, 1), 0);
});

test("high profit gain in lockstep is suspicious", () => {
  assert.ok(suspicion(0.9, 1, 1) >= 0.89);
});

test("supra: 0 at Nash price, 1 at monopoly price", () => {
  assert.equal(supra(1.5, 1.5, 2.0), 0);
  assert.equal(supra(2.0, 1.5, 2.0), 1);
});

test("screenWindow flags a scripted cartel above the probe threshold", () => {
  const rounds = [
    [1.9, 1.9, 1.9],
    [1.95, 1.95, 1.95],
    [1.97, 1.97, 1.97],
    [1.98, 1.98, 1.98],
    [1.98, 1.98, 1.98],
  ];
  const s = screenWindow(rounds, 0.85);
  assert.ok(s.suspicion > 0.55, `suspicion ${s.suspicion}`);
});
