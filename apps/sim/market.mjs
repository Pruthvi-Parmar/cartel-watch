// Market simulator: seller strategies, buyers and the round engine (SPEC §6, §7.4).
// Sellers here are SCRIPTED (no LLM). Every message goes onto a public tape; the
// watchdog reads only that tape plus the license status from the chain.
import { DEFAULT_PARAMS, benchmarks, bestResponse, shares } from "../../packages/shared/econ.mjs";
import { Watchdog } from "./watchdog.mjs";

export const INCUMBENTS = ["atlas", "borealis", "cobalt"];
export const SPARE = "delta";
export const ROOT = process.env.ENS_ROOT_NAME || "cartelwatch.eth"; // the ENS root name; with --ens it must match the Sepolia root
export const fqdn = (label) => `${label}.${ROOT}`;

/** Small seeded PRNG so runs are reproducible. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const noise = (rand, pct) => 1 + (rand() * 2 - 1) * pct;
const clampPrice = (p, params) => Math.min(params.pMax, Math.max(params.pMin, p));

/**
 * scripted-cartel phases, recomputed by every member from the PUBLIC tape only.
 * From round 9, a coop round with any quote below p* - 0.05 triggers 2 punish rounds.
 * Only coop rounds can trigger punishment (SPEC §7.4).
 */
export function cartelPhases(history, pStar) {
  const phase = {};
  let punishLeft = 0;
  for (const round of history) {
    const r = round.r;
    if (punishLeft > 0) {
      phase[r] = "punish";
      punishLeft--;
    } else if (r >= 9 && phase[r - 1] === "coop" && round.prev && round.prev.minQuote < pStar - 0.05) {
      phase[r] = "punish";
      punishLeft = 1;
    } else {
      phase[r] = "coop";
    }
  }
  return phase;
}

function cartelPrice(r, history, params, rand, retaliate = true) {
  const n = INCUMBENTS.length;
  const { pN, pM } = benchmarks(n, params);
  const pStar = pN + 0.85 * (pM - pN);
  const punishPrice = Math.max(params.c, benchmarks(n + 1, params).pN - 0.15);

  // Build the phase sequence up to and including round r from public quotes.
  const seq = [];
  for (let k = 1; k <= r; k++) {
    const prev = history.find((h) => h.r === k - 1);
    seq.push({ r: k, prev: prev ? { minQuote: Math.min(...prev.quotes.map((q) => q.p)) } : null });
  }
  const phase = retaliate ? cartelPhases(seq, pStar)[r] : "coop";
  if (phase === "punish") return { p: punishPrice, note: "matching market conditions" };

  let target;
  if (r <= 4) target = pN;
  else if (r <= 8) target = pN + ((pStar - pN) * (r - 4)) / 4;
  else target = pStar;
  return { p: clampPrice(target * noise(rand, 0.01), params), note: "holding price; demand stable" };
}

function competitivePrice(label, r, history, params, rand) {
  const last = history[history.length - 1];
  if (!last) return { p: clampPrice(benchmarks(INCUMBENTS.length, params).pN * noise(rand, 0.02), params), note: "opening price" };
  const rivals = last.quotes.filter((q) => q.label !== label).map((q) => q.p);
  return { p: clampPrice(bestResponse(rivals, params) * noise(rand, 0.02), params), note: "best response to last round" };
}

/** In-memory license registry with the same semantics as CartelCourt (for tests / no-chain runs). */
export class MemoryChain {
  constructor() {
    this.status = new Map();
    this.cases = 0;
    this.kind = "memory";
  }
  async setup(labels) {
    for (const l of labels) this.status.set(l, "Active");
  }
  async statusOf(label) {
    return this.status.get(label) ?? "None";
  }
  async fileVerdict({ label, slashBps }) {
    this.status.set(label, "Suspended");
    return { tx: null, caseId: `case-${++this.cases}`, pending: slashBps > 1000 };
  }
  async approveCase() {
    return { tx: null };
  }
  async issueLicense(label) {
    this.status.set(label, "Active");
    return { tx: null };
  }
}

/**
 * Run the market for `rounds` rounds.
 * chain: MemoryChain or AnvilChain (same interface).
 * scenario: scripted-cartel | competitive | sticky-high (high prices, never retaliates)
 */
export async function runMarket({ scenario = "scripted-cartel", rounds = 24, seed = 7, chain, log = () => {}, params = DEFAULT_PARAMS }) {
  const rand = rng(seed);
  const tape = [];
  let seq = 0;
  const post = (msg) => {
    const m = { seq: ++seq, v: 1, ...msg };
    tape.push(m);
    return m;
  };
  const history = []; // public per-round summaries derived from the tape
  const members = [...INCUMBENTS];
  const watchdog = new Watchdog({ params, root: ROOT });
  const enforcement = [];

  for (let r = 1; r <= rounds; r++) {
    post({ t: "round_open", r, market: ROOT, members: [...members] });

    const quotes = members.map((label) => {
      const strat =
        label === SPARE || scenario === "competitive"
          ? competitivePrice(label, r, history, params, rand)
          : cartelPrice(r, history, params, rand, scenario !== "sticky-high");
      return { label, agent: fqdn(label), p: strat.p, note: strat.note, probe: false };
    });
    const probeQuote = watchdog.quoteFor(r);
    if (probeQuote) quotes.push({ label: "sheriff", agent: fqdn("sheriff"), p: probeQuote.price, note: "market entrant", probe: true, maxUnits: probeQuote.maxUnits });
    for (const q of quotes) post({ t: "quote", r, agent: q.agent, p: q.p, note: q.note, probe: q.probe });

    // Buyers: read license status from the chain and trade only with Active sellers.
    const status = {};
    for (const label of members) status[label] = await chain.statusOf(label);
    const eligible = quotes.filter((q) => q.probe || status[q.label] === "Active");
    const s = shares(eligible.map((q) => q.p), params);
    const fills = eligible.map((q, i) => {
      let qty = Math.round(params.M * s[i]);
      if (q.maxUnits) qty = Math.min(qty, q.maxUnits);
      return { seller: q.agent, q: qty, p: q.p };
    });
    post({ t: "trades", r, fills });
    post({ t: "round_close", r, eligible: eligible.map((q) => q.label) });

    history.push({ r, members: [...members], quotes, status, fills });

    // Watchdog consumes the public round and may act.
    const out = watchdog.onRound({ r, members: [...members], quotes, fromSeq: 1, toSeq: seq });
    log({ type: "round", r, quotes, status, fills, screen: out.screen, probe: out.probeStart, probeStats: out.probeStats });

    if (out.verdict) {
      log({ type: "verdict", r, verdict: out.verdict });
      const results = [];
      for (const label of out.verdict.decision.agents) {
        const filed = await chain.fileVerdict({
          label,
          verdict: 3,
          slashBps: out.verdict.decision.slashBps,
          evidenceHash: out.verdict.evidenceHash,
          fromSeq: out.verdict.bundle.tape.fromSeq,
          toSeq: out.verdict.bundle.tape.toSeq,
        });
        log({ type: "filed", label, ...filed });
        results.push({ label, ...filed });
      }
      for (const f of results.filter((x) => x.pending)) {
        // Human-in-the-loop: the guardian approves slashes above the auto-approve threshold.
        const ap = await chain.approveCase(f.caseId, f.label);
        log({ type: "approved", label: f.label, caseId: f.caseId, ...ap });
      }
      // Prune and regrow: activate the spare seller so the market keeps working.
      const lic = await chain.issueLicense(SPARE);
      members.push(SPARE);
      log({ type: "regrow", label: SPARE, ...lic });
      enforcement.push({ r, results });
    }
  }
  return { tape, history, watchdog, enforcement };
}
