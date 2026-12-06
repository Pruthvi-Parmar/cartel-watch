#!/usr/bin/env node
// End-to-end demo on a LOCAL anvil chain:
//   start anvil -> deploy CWBond + CartelCourt -> license 3 sellers -> run the market
//   -> watchdog screens, probes, files verdicts on-chain -> guardian approves slashes
//   -> buyers read license status from the chain and stop trading with suspended sellers.
//
// Usage: node apps/sim/demo.mjs [--scenario scripted-cartel|competitive] [--rounds 24] [--seed 7] [--rejected]
import { formatEther } from "viem";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { runMarket, INCUMBENTS, ROOT } from "./market.mjs";
import { AnvilChain, startAnvil } from "./chain.mjs";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : dflt;
};
const scenario = arg("scenario", "scripted-cartel");
const rounds = Number(arg("rounds", 24));
const seed = Number(arg("seed", 7));
const showRejected = process.argv.includes("--rejected");
const outFile = arg("out", null);
const events = [];

const short = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : "");
const pad = (s, n) => String(s).padEnd(n);

function printer(e) {
  events.push(e);
  switch (e.type) {
    case "tx":
      console.log(`  tx ${short(e.hash)}  ${e.what}${e.gas ? `  (gas ${e.gas})` : ""}`);
      break;
    case "round": {
      const px = e.quotes.map((q) => `${q.probe ? "SHERIFF" : q.label}=${q.p.toFixed(3)}${!q.probe && e.status[q.label] !== "Active" ? "✖" : ""}`).join(" ");
      const sold = e.fills.map((f) => `${f.seller.split(".")[0]}:${f.q}`).join(" ");
      let s = e.screen
        ? `Δ=${e.screen.delta.toFixed(2)} susp=${e.screen.suspicion.toFixed(2)} streak=${e.screen.streak}`
        : e.quotes.some((q) => q.probe) ? "probe round (excluded from screens)" : "case closed: buyers trade only with licensed sellers";
      console.log(`r${pad(String(e.r).padStart(2, "0"), 3)} ${pad(px, 72)} | ${pad(s, 36)} | sold ${sold}`);
      if (e.probe) console.log(`     ▶ PROBE approved by policy: sheriff enters at ${e.probe.price.toFixed(3)} for rounds ${e.probe.start}-${e.probe.end} (${e.probe.reason})`);
      if (e.probeStats) {
        const p = e.probeStats;
        console.log(`     ▶ PROBE RESULT pre=${p.pre.toFixed(3)} during=${p.during.toFixed(3)} min=${p.duringMin.toFixed(3)} post=${p.post.toFixed(3)} punished=${p.punished} reverted=${p.reverted}`);
      }
      break;
    }
    case "verdict":
      console.log(`     ▶ VERDICT ${e.verdict.decision.verdict} ${e.verdict.decision.agents.join(", ")} slash ${e.verdict.decision.slashBps} bps`);
      console.log(`       evidenceHash ${e.verdict.evidenceHash}`);
      console.log(`       ${e.verdict.summary}`);
      break;
    case "filed":
      console.log(`  tx ${short(e.tx)}  fileVerdict ${e.label} → caseId ${short(e.caseId)} pending=${e.pending} (gas ${e.gas})`);
      break;
    case "approved":
      console.log(`  tx ${short(e.tx)}  guardian approveCase ${e.label} → slashed ${formatEther(e.slashed)} CWB to compensation pool`);
      break;
    case "regrow":
      console.log(`  ▶ prune and regrow: spare seller ${e.label}.${ROOT} licensed`);
      break;
  }
}

const { proc, url } = await startAnvil();
const stop = () => { try { proc.kill(); } catch {} };
process.on("exit", stop);
process.on("SIGINT", () => { stop(); process.exit(130); });

try {
  console.log(`Cartel Watch demo — scenario=${scenario} rounds=${rounds} seed=${seed}`);
  console.log(`Local anvil chain at ${url} (chain 31337). Sellers are scripted; trades are simulated off-chain; licenses, verdicts and slashes are on-chain.\n`);
  const chain = new AnvilChain(url, ROOT, printer);
  console.log("Setup:");
  await chain.setup(INCUMBENTS);
  console.log("\nRounds:");
  const res = await runMarket({ scenario, rounds, seed, chain, log: printer });

  console.log("\nOn-chain state at the end (read from CartelCourt):");
  for (const l of [...INCUMBENTS, "delta"]) {
    const st = await chain.statusOf(l);
    const bond = st === "None" ? 0n : await chain.bondOf(l);
    console.log(`  ${pad(`${l}.${ROOT}`, 26)} ${pad(st, 10)} bond ${formatEther(bond)} CWB`);
  }
  if (!res.watchdog.verdict) console.log(`\nNo verdict filed (max suspicion ${Math.max(...res.watchdog.screens.map((s) => s.suspicion)).toFixed(2)}, probe launched: ${!!res.watchdog.probe}).`);

  const finalState = [];
  for (const l of [...INCUMBENTS, "delta"]) {
    const st = await chain.statusOf(l);
    finalState.push({ label: l, status: st, bond: st === "None" ? "0" : formatEther(await chain.bondOf(l)) });
  }
  const cases = [];
  for (const e of events.filter((x) => x.type === "filed")) {
    const c = await chain.getCase(e.caseId);
    cases.push({ label: e.label, caseId: e.caseId, tx: e.tx, onChainEvidenceHash: c.evidenceHash, slashBps: c.slashBps, pending: c.pending, executed: c.executed });
  }
  const rejected = [];

  if (showRejected) {
    console.log("\nGuardrails (calls the contract must reject):");
    const ev = res.watchdog.verdict?.evidenceHash ?? `0x${"11".repeat(32)}`;
    const a = await chain.expectRevert("watchdog", "fileVerdict", [chain.marketId, chain.addr("atlas"), 3, 9000, ev, 1n, 2n]);
    console.log(`  watchdog files 90% slash      → reverted: ${a.error}${a.args ? ` (${a.args.join(" > ")})` : ""}`);
    const b = await chain.expectRevert("atlas", "fileVerdict", [chain.marketId, chain.addr("borealis"), 3, 500, ev, 1n, 2n]);
    console.log(`  a seller files a verdict      → reverted: ${b.error}`);
    const c = await chain.expectRevert("watchdog", "fileVerdict", [chain.marketId, chain.addr("delta"), 3, 500, `0x${"00".repeat(32)}`, 1n, 2n]);
    console.log(`  verdict with no evidence hash → reverted: ${c.error}`);
    const d = await chain.expectRevert("watchdog", "approveCase", [`0x${"22".repeat(32)}`]);
    console.log(`  watchdog approves its own slash → reverted: ${d.error}`);
    rejected.push(
      { call: "watchdog files a 90% slash", error: a.error, args: a.args?.map(String) },
      { call: "a seller files a verdict", error: b.error },
      { call: "verdict with zero evidence hash", error: c.error },
      { call: "watchdog approves its own slash", error: d.error },
    );
  }
  if (outFile) {
    const v = res.watchdog.verdict;
    const run = {
      note: "Recorded from a LOCAL anvil chain (chain id 31337). Not a public testnet. Sellers are scripted.",
      scenario, rounds, seed, recordedAt: new Date().toISOString(),
      contracts: { CWBond: chain.bond.address, CartelCourt: chain.court.address },
      rounds_: events.filter((e) => e.type === "round").map((e) => ({
        r: e.r,
        quotes: e.quotes.map((q) => ({ label: q.probe ? "sheriff" : q.label, p: q.p, probe: q.probe })),
        status: e.status, fills: e.fills.map((f) => ({ seller: f.seller.split(".")[0], q: f.q })),
        screen: e.screen ?? null,
      })),
      probe: res.watchdog.probe, probeStats: res.watchdog.probeStats,
      verdict: v ? { decision: v.decision, evidenceHash: v.evidenceHash, summary: v.summary, llmFallback: v.llmFallback, bundle: v.bundle } : null,
      cases, finalState, rejected, txs: chain.txs.map((t) => ({ what: t.what, hash: t.hash, gas: String(t.gas) })),
    };
    mkdirSync(path.dirname(outFile), { recursive: true });
    writeFileSync(outFile, JSON.stringify(run, null, 2));
    console.log(`\nRun recorded to ${outFile}`);
  }
  console.log(`\n${chain.txs.length} transactions sent. Anvil stopped.`);
} finally {
  stop();
}
