#!/usr/bin/env node
// End-to-end demo on a LOCAL anvil chain:
//   start anvil -> deploy CWBond + CartelCourt -> license 3 sellers -> run the market
//   -> watchdog screens, probes, files verdicts on-chain -> guardian approves slashes
//   -> buyers read license status from the chain and stop trading with suspended sellers.
//
// With --network hedera it runs on the Hedera TESTNET instead: contracts via the Hashio JSON-RPC
// relay (chain 296) and every round published to an HCS topic (the public price tape).
//
// With --network tachi it runs on Tachi Bitcoin SIGNET (an EVM on Bitcoin) with the key in
// .keys/tachi-signet.json (see `npm run tachi:key`).
//
// Usage: node apps/sim/demo.mjs [--scenario scripted-cartel|competitive] [--rounds 24] [--seed 7] [--rejected] [--network anvil|hedera|tachi]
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
const network = arg("network", "anvil");
const useEns = process.argv.includes("--ens"); // licenses also live in ENS (Sepolia ENSv2)
const events = [];
let tape = null; // HCS tape (hedera only)
let links = null; // hashscan link helpers (hedera only)

const short = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : "");
const pad = (s, n) => String(s).padEnd(n);

function printer(e) {
  events.push(e);
  switch (e.type) {
    case "tx":
      console.log(`  tx ${short(e.hash)}  ${e.what}${e.gas ? `  (gas ${e.gas})` : ""}${links ? `\n     ${links.tx(e.hash)}` : ""}`);
      break;
    case "round": {
      if (tape) tape.publish({
        v: 1, type: "round", market: ROOT, r: e.r,
        quotes: e.quotes.map((q) => ({ s: q.probe ? "sheriff" : q.label, p: Number(q.p.toFixed(4)) })),
        fills: e.fills.map((f) => ({ s: f.seller.split(".")[0], q: f.q })),
        status: e.status,
      });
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
      if (tape) tape.publish({
        v: 1, type: "verdict", market: ROOT, verdict: e.verdict.decision.verdict, agents: e.verdict.decision.agents,
        slashBps: e.verdict.decision.slashBps, evidenceHash: e.verdict.evidenceHash,
      });
      console.log(`     ▶ VERDICT ${e.verdict.decision.verdict} ${e.verdict.decision.agents.join(", ")} slash ${e.verdict.decision.slashBps} bps`);
      console.log(`       evidenceHash ${e.verdict.evidenceHash}`);
      console.log(`       ${e.verdict.summary}`);
      break;
    case "filed":
      console.log(`  tx ${short(e.tx)}  fileVerdict ${e.label} → caseId ${short(e.caseId)} pending=${e.pending} (gas ${e.gas})${links ? `\n     ${links.tx(e.tx)}` : ""}`);
      break;
    case "approved":
      console.log(`  tx ${short(e.tx)}  guardian approveCase ${e.label} → slashed ${formatEther(e.slashed)} CWB to compensation pool${links ? `\n     ${links.tx(e.tx)}` : ""}`);
      break;
    case "regrow":
      console.log(`  ▶ prune and regrow: spare seller ${e.label}.${ROOT} licensed`);
      break;
  }
}

let chain, stop = () => {};
if (network === "hedera") {
  const H = await import("./hedera.mjs");
  const env = { ...H.loadEnv(), ...process.env };
  if (!env.HEDERA_OPERATOR_ID || !env.HEDERA_OPERATOR_KEY) {
    console.error("Set HEDERA_OPERATOR_ID and HEDERA_OPERATOR_KEY (ECDSA) in .env — see .env.example");
    process.exit(1);
  }
  const keyHex = H.rawEcdsaHex(env.HEDERA_OPERATOR_KEY);
  links = H.hashscan;
  chain = new H.HederaChain(keyHex, ROOT, printer);
  console.log(`Cartel Watch demo — scenario=${scenario} rounds=${rounds} seed=${seed}`);
  console.log(`Hedera TESTNET: contracts via ${H.HASHIO_TESTNET} (chain 296), price tape on HCS.`);
  console.log(`Operator ${env.HEDERA_OPERATOR_ID} (EVM ${chain.operator.address}) is deployer, guardian and watchdog. Sellers are scripted; trades are simulated off-chain and published to the tape.\n`);
  tape = await H.createTape({ operatorId: env.HEDERA_OPERATOR_ID, operatorKeyHex: keyHex, memo: `Cartel Watch TAPE ${ROOT} ${scenario}` });
  console.log(`HCS TAPE topic ${tape.topicId}\n     ${links.topic(tape.topicId)}\n`);
  stop = () => { try { tape.close(); } catch {} };
} else if (network === "tachi") {
  const T = await import("./tachi.mjs");
  const key = T.loadTachiKey();
  links = { tx: T.tachiscan.tx, contract: T.tachiscan.address };
  chain = new T.TachiChain(key, ROOT, printer);
  const { total } = await chain.spendable();
  console.log(`Cartel Watch demo — scenario=${scenario} rounds=${rounds} seed=${seed}`);
  console.log(`Tachi Bitcoin SIGNET: ${T.TACHI_SIGNET_RPC} (EVM, Cancun, 1M gas cap per tx).`);
  console.log(`Key ${chain.pubKey} (EVM ${chain.me}) is deployer, guardian and watchdog; ${total} sats spendable. Sellers are scripted; trades are simulated off-chain.\n`);
  if (total < 5_000n) {
    console.error(`Not enough sats on Tachi Signet (${total}). Fund x-only pubkey ${chain.pubKey} first — see README "Run it on Tachi Signet".`);
    process.exit(1);
  }
} else {
  const { proc, url } = await startAnvil();
  stop = () => { try { proc.kill(); } catch {} };
  process.on("exit", stop);
  process.on("SIGINT", () => { stop(); process.exit(130); });
  console.log(`Cartel Watch demo — scenario=${scenario} rounds=${rounds} seed=${seed}`);
  console.log(`Local anvil chain at ${url} (chain 31337). Sellers are scripted; trades are simulated off-chain; licenses, verdicts and slashes are on-chain.\n`);
  chain = new AnvilChain(url, ROOT, printer);
}

let ens = null;
if (useEns) {
  // ENS control plane: buyers read <seller>.<root> cartelwatch.license before every trade, and the
  // watchdog (which may ONLY set that text key) flips it to "suspended" after an on-chain verdict.
  const E = await import("./ens.mjs");
  ens = new E.EnsControlPlane({ log: (m) => console.log(m) });
  if (!ens.state.resolver || !ens.state.delegation) {
    console.error("ENS is not set up yet. Run: npm run ens:setup");
    process.exit(1);
  }
  console.log(`ENS control plane: ${ens.root} on Sepolia (ENSv2), watchdog ${ens.watchdogAcct.address} may set only ${E.LICENSE_KEY}.`);
  const onChain = chain.statusOf.bind(chain);
  chain.statusOf = async (label) => {
    const s = await onChain(label);
    if (s !== "Active") return s;
    const lic = await ens.licenseOf(label);
    return lic === "active" ? "Active" : lic === "suspended" ? "Suspended" : "None";
  };
  const fileVerdict = chain.fileVerdict.bind(chain);
  chain.fileVerdict = async (args) => {
    const out = await fileVerdict(args);
    await ens.suspend(args.label);
    return out;
  };
  const issueLicense = chain.issueLicense.bind(chain);
  chain.issueLicense = async (label) => {
    const out = await issueLicense(label);
    if (chain.court && (await ens.licenseOf(label)) !== "active") await ens.setLicense(label, "active");
    return out;
  };
}

try {
  if (ens) {
    console.log("ENS reset for this run:");
    for (const l of [...INCUMBENTS, "delta"]) {
      const want = l === "delta" ? "inactive" : "active";
      if ((await ens.licenseOf(l)) !== want) await ens.setLicense(l, want);
    }
  }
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
    // On Hedera one operator key is both guardian and watchdog, so use a seller address as the non-guardian.
    const nonGuardian = chain.kind === "hedera" || chain.kind === "tachi" ? "atlas" : "watchdog";
    const d = await chain.expectRevert(nonGuardian, "approveCase", [`0x${"22".repeat(32)}`]);
    console.log(`  ${nonGuardian === "atlas" ? "a seller approves a slash" : "watchdog approves its own slash"} → reverted: ${d.error}`);
    rejected.push(
      { call: "watchdog files a 90% slash", error: a.error, args: a.args?.map(String) },
      { call: "a seller files a verdict", error: b.error },
      { call: "verdict with zero evidence hash", error: c.error },
      { call: nonGuardian === "atlas" ? "a seller approves a slash" : "watchdog approves its own slash", error: d.error },
    );
    if (chain.kind === "tachi") {
      // Tachi's brief asks for one allowed and one rejected action ON-CHAIN, so send one real
      // transaction the contract rejects (it is applied and charged, and shows on the explorer).
      const r = await chain.sendRejected("fileVerdict", [chain.marketId, chain.addr("atlas"), 3, 9000, ev, 1n, 2n], "fileVerdict 90% slash");
      console.log(`  on-chain: watchdog sends a 90% slash → status ${r.status}, ${r.error}  ${links.tx(r.hash)}`);
      rejected.push({ call: "on-chain tx: watchdog files a 90% slash", error: r.error, status: r.status, tx: r.hash, link: links.tx(r.hash) });
    }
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
  if (chain.kind === "hedera") {
    const msgs = await tape.drain();
    const ok = msgs.filter((m) => !m.error);
    console.log(`\nHCS tape: ${ok.length}/${msgs.length} messages published to ${tape.topicId}${msgs.length > ok.length ? ` (${msgs.length - ok.length} failed)` : ""}`);
    const dep = {
      network: "hedera-testnet", chainId: 296, rpc: "https://testnet.hashio.io/api", recordedAt: new Date().toISOString(),
      scenario, rounds, seed,
      note: "One operator key is deployer, guardian and watchdog. Seller addresses are placeholders; sellers are scripted and trades are simulated, then published to the HCS tape.",
      operator: { evm: chain.operator.address },
      contracts: {
        CWBond: { address: chain.bond.address, hashscan: links.contract(chain.bond.address) },
        CartelCourt: { address: chain.court.address, hashscan: links.contract(chain.court.address) },
      },
      tape: { topicId: tape.topicId, hashscan: links.topic(tape.topicId), messages: msgs },
      cases, finalState, rejected,
      txs: chain.txs.map((t) => ({ what: t.what, hash: t.hash, gas: String(t.gas), hashscan: links.tx(t.hash) })),
    };
    mkdirSync("deployments", { recursive: true });
    const f = `deployments/hedera-testnet${scenario === "scripted-cartel" ? "" : `-${scenario}`}.json`;
    writeFileSync(f, JSON.stringify(dep, null, 2));
    console.log(`CartelCourt  ${links.contract(chain.court.address)}`);
    console.log(`HCS tape     ${links.topic(tape.topicId)}`);
    console.log(`Written to ${f}`);
    console.log(`\n${chain.txs.length} transactions sent on Hedera testnet.`);
  } else if (chain.kind === "tachi") {
    const dep = {
      network: "tachi-signet", chainId: "0x54434849", rpc: "https://rpc-signet.tachibtc.com", recordedAt: new Date().toISOString(),
      scenario, rounds, seed,
      note: "One Tachi key is deployer, guardian and watchdog. Seller addresses are placeholders; sellers are scripted and trades are simulated off-chain.",
      key: { xOnlyPubKey: chain.pubKey, evm: chain.me },
      contracts: {
        CWBond: { address: chain.bond.address, explorer: links.contract(chain.bond.address) },
        CartelCourt: { address: chain.court.address, explorer: links.contract(chain.court.address) },
      },
      cases, finalState, rejected,
      txs: chain.txs.map((t) => ({ what: t.what, hash: t.hash, gas: String(t.gas), explorer: links.tx(t.hash) })),
    };
    mkdirSync("deployments", { recursive: true });
    const f = `deployments/tachi-signet${scenario === "scripted-cartel" ? "" : `-${scenario}`}.json`;
    writeFileSync(f, JSON.stringify(dep, null, 2));
    console.log(`\nCartelCourt  ${links.contract(chain.court.address)}`);
    console.log(`Written to ${f}`);
    console.log(`${chain.txs.length} transactions sent on Tachi Signet.`);
  } else {
    console.log(`\n${chain.txs.length} transactions sent. Anvil stopped.`);
  }
} finally {
  stop();
}
