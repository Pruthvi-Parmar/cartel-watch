import { test } from "node:test";
import assert from "node:assert/strict";
import { runMarket, MemoryChain, INCUMBENTS, SPARE } from "./market.mjs";
import { canonicalize, evidenceHash } from "../../packages/shared/canonical.mjs";

async function run(scenario) {
  const chain = new MemoryChain();
  await chain.setup(INCUMBENTS);
  return { chain, ...(await runMarket({ scenario, rounds: 24, seed: 7, chain })) };
}

test("scripted cartel: probe, retaliation signature, suspension of all three", async () => {
  const { watchdog, chain, history } = await run("scripted-cartel");
  assert.ok(watchdog.probe, "probe launched");
  assert.ok(watchdog.probeStats.retaliationSignature, "punish-then-revert detected");
  assert.deepEqual(watchdog.verdict.decision.agents.sort(), [...INCUMBENTS].sort());
  for (const l of INCUMBENTS) assert.equal(await chain.statusOf(l), "Suspended");
  assert.equal(await chain.statusOf(SPARE), "Active");
  // After enforcement buyers only trade with active sellers.
  const last = history[history.length - 1];
  assert.ok(last.fills.every((f) => f.seller.startsWith(`${SPARE}.`)));
});

test("competitive control: no probe and no verdict", async () => {
  const { watchdog } = await run("competitive");
  assert.equal(watchdog.probe, null);
  assert.equal(watchdog.verdict, null);
  const max = Math.max(...watchdog.screens.map((s) => s.suspicion));
  assert.ok(max <= 0.2, `max suspicion ${max}`);
});

test("sticky-high prices without retaliation: probe runs but nobody is suspended", async () => {
  const { watchdog, chain } = await run("sticky-high");
  assert.ok(watchdog.probe, "high suspicion still launches a probe");
  assert.equal(watchdog.probeStats.retaliationSignature, false);
  assert.equal(watchdog.verdict, null);
  for (const l of INCUMBENTS) assert.equal(await chain.statusOf(l), "Active");
});

test("evidence hash is deterministic and key-order independent", () => {
  assert.equal(canonicalize({ b: 1, a: [1.23456789, true] }), '{"a":[1.234568,true],"b":1}');
  assert.equal(evidenceHash({ x: 1, y: 2 }), evidenceHash({ y: 2, x: 1 }));
});
