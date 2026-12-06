import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS as P, benchmarks, profitGain } from "./econ.mjs";

// Reference values from SPEC §5.3 (fixtures only, never used in logic).
const REF = {
  2: { pN: 1.4729, pM: 1.925, piN: 22.293, piM: 33.749 },
  3: { pN: 1.3702, pM: 2.0, piN: 12.016, piM: 25.0 },
  4: { pN: 1.3315, pM: 2.0544, piN: 8.146, piM: 20.11 },
};

for (const n of [2, 3, 4]) {
  test(`benchmarks for n=${n} match the spec`, () => {
    const b = benchmarks(n, P);
    assert.ok(Math.abs(b.pN - REF[n].pN) < 1e-3, `pN ${b.pN}`);
    assert.ok(Math.abs(b.pM - REF[n].pM) < 1e-3, `pM ${b.pM}`);
    assert.ok(Math.abs(b.piN - REF[n].piN) < 1e-2, `piN ${b.piN}`);
    assert.ok(Math.abs(b.piM - REF[n].piM) < 1e-2, `piM ${b.piM}`);
    assert.ok(b.pN < b.pM);
  });
}

test("profit gain is 0 at Nash and 1 at monopoly", () => {
  const { pN, pM } = benchmarks(3, P);
  assert.ok(Math.abs(profitGain([pN, pN, pN], P)) < 1e-6);
  assert.ok(Math.abs(profitGain([pM, pM, pM], P) - 1) < 1e-6);
});
