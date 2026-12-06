// The watchdog ("Sheriff"), SPEC §7.5. Reads only public round data.
// Deterministic screens -> maverick probe -> policy-bounded verdict -> evidence hash.
// No LLM is wired in yet: decisions use the deterministic fallback (llmFallback: true).
import { benchmarks, profitGain } from "../../packages/shared/econ.mjs";
import { clamp01, coefficientOfVariation, rigidity, meanPairwiseCorrelation, suspicion } from "../../packages/shared/metrics.mjs";
import { evidenceHash } from "../../packages/shared/canonical.mjs";

export const POLICY = Object.freeze({
  W: 5,
  SUSPICION_PROBE: 0.55,
  SUSPICION_SUSPEND: 0.6,
  STREAK: 3,
  PROBE_ROUNDS: 3,
  PROBE_MAX_ROUNDS: 4,
  PROBE_MAX_UNITS: 40,
  POST_ROUNDS: 3,
  SUSPEND_SLASH_MIN: 1500,
  SUSPEND_SLASH_MAX: 3000,
  SUSPEND_SLASH_DEFAULT: 2500,
});

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export class Watchdog {
  constructor({ params, root }) {
    this.params = params;
    this.root = root;
    this.rounds = []; // { r, members, prices: {label: p}, probe: bool }
    this.screens = [];
    this.streakProbe = 0;
    this.streakSuspend = 0;
    this.probe = null; // { start, end, price, reason }
    this.probeStats = null;
    this.verdict = null;
  }

  quoteFor(r) {
    if (this.probe && r >= this.probe.start && r <= this.probe.end) {
      return { price: this.probe.price, maxUnits: POLICY.PROBE_MAX_UNITS };
    }
    return null;
  }

  isProbeRound(r) {
    return !!this.probe && r >= this.probe.start && r <= this.probe.end;
  }

  onRound({ r, members, quotes, fromSeq, toSeq }) {
    const incumbents = members;
    const prices = {};
    for (const q of quotes) if (!q.probe) prices[q.label] = q.p;
    this.rounds.push({ r, members: incumbents, prices, probe: this.isProbeRound(r) });
    const out = {};
    if (this.verdict || incumbents.length < 2) return out; // case closed: monitoring only

    // 1. Deterministic screen over the last W non-probe rounds.
    if (!this.isProbeRound(r)) {
      out.screen = this.screen(r, incumbents);
      this.screens.push(out.screen);
      this.streakProbe = out.screen.suspicion >= POLICY.SUSPICION_PROBE ? this.streakProbe + 1 : 0;
      this.streakSuspend = out.screen.suspicion >= POLICY.SUSPICION_SUSPEND ? this.streakSuspend + 1 : 0;
      out.screen.streak = this.streakProbe;
    }

    // 2. Consider a maverick probe (policy-bounded; one probe per run window).
    if (!this.probe && this.streakProbe >= POLICY.STREAK) {
      const n = incumbents.length;
      const pN1 = benchmarks(n + 1, this.params).pN;
      const proposed = { launch: true, probePrice: pN1 + 0.02, rounds: POLICY.PROBE_ROUNDS };
      const price = Math.max(this.params.c, Math.min(pN1 + 0.05, Math.max(pN1, proposed.probePrice)));
      const rounds = Math.min(POLICY.PROBE_MAX_ROUNDS, proposed.rounds);
      this.probe = {
        start: r + 1,
        end: r + rounds,
        price,
        reason: `suspicion >= ${POLICY.SUSPICION_PROBE} for ${this.streakProbe} windows with lockstep pricing`,
      };
      out.probeStart = this.probe;
    }

    // 3. Probe analysis once the post-probe window is complete.
    if (this.probe && !this.probeStats && r === this.probe.end + POLICY.POST_ROUNDS) {
      this.probeStats = this.analyseProbe(incumbents);
      out.probeStats = this.probeStats;
      const v = this.decide(incumbents, fromSeq, toSeq);
      if (v) {
        this.verdict = v;
        out.verdict = v;
      }
    }
    return out;
  }

  screen(r, incumbents) {
    const n = incumbents.length;
    const window = this.rounds.filter((x) => !x.probe).slice(-POLICY.W);
    const rows = window.map((x) => incumbents.map((l) => x.prices[l]));
    const { pN, pM } = benchmarks(n, this.params);
    const delta = mean(rows.map((row) => profitGain(row, this.params)));
    const cv = mean(rows.map(coefficientOfVariation));
    const series = incumbents.map((_, i) => rows.map((row) => row[i]));
    const corr = meanPairwiseCorrelation(series);
    const supra = (mean(rows.flat()) - pN) / (pM - pN);
    return { r, w: rows.length, delta, cv, rigidity: rigidity(cv), corr, supra, suspicion: suspicion(delta, rigidity(cv), corr) };
  }

  analyseProbe(incumbents) {
    const n = incumbents.length;
    const { pN, pM } = benchmarks(n, this.params);
    const pN1 = benchmarks(n + 1, this.params).pN;
    const { start, end } = this.probe;
    const pick = (from, to) => this.rounds.filter((x) => x.r >= from && x.r <= to);
    const pre = pick(start - 3, start - 1);
    const during = pick(start, end);
    const post = pick(end + 1, end + POLICY.POST_ROUNDS);
    const mkt = (rs) => rs.map((x) => mean(incumbents.map((l) => x.prices[l])));
    const competitiveDrop = pN - pN1;
    const judge = (preP, durP, durMin, postP) => ({
      punished: preP - durP > competitiveDrop + 0.05 || durMin < pN1 - 0.05,
      reverted: preP >= pN + 0.3 * (pM - pN) && postP >= pN + 0.6 * (preP - pN),
    });
    const m = { pre: mean(mkt(pre)), during: mean(mkt(during)), duringMin: Math.min(...mkt(during)), post: mean(mkt(post)) };
    const perSeller = incumbents.map((l) => {
      const own = (rs) => rs.map((x) => x.prices[l]);
      const s = { pre: mean(own(pre)), during: mean(own(during)), duringMin: Math.min(...own(during)), post: mean(own(post)) };
      return { label: l, agent: `${l}.${this.root}`, meanPrice: s.pre, supra: (s.pre - pN) / (pM - pN), ...judge(s.pre, s.during, s.duringMin, s.post) };
    });
    const j = judge(m.pre, m.during, m.duringMin, m.post);
    return { start, end, ...m, ...j, retaliationSignature: j.punished && j.reverted, perSeller };
  }

  /** "LLM proposes, policy disposes" — here the proposal is the deterministic fallback. */
  decide(incumbents, fromSeq, toSeq) {
    const last = this.screens[this.screens.length - 1];
    const stats = this.probeStats;
    const canSuspend =
      this.streakSuspend >= POLICY.STREAK &&
      (stats.retaliationSignature || (last.delta >= 0.6 && (last.corr ?? 0) >= 0.8));
    if (!canSuspend) return null;
    const agents = stats.perSeller.filter((s) => s.supra >= 0.5 && s.punished && s.reverted).map((s) => s.label);
    if (agents.length === 0) return null;
    const slashBps = Math.min(POLICY.SUSPEND_SLASH_MAX, Math.max(POLICY.SUSPEND_SLASH_MIN, POLICY.SUSPEND_SLASH_DEFAULT));
    const n = incumbents.length;
    const b = benchmarks(n, this.params);
    const bundle = {
      schema: "cartelwatch.evidence.v1",
      market: this.root,
      params: { ...this.params },
      benchmarks: { n, pN: b.pN, pM: b.pM, piN: b.piN, piM: b.piM },
      tape: { fromSeq, toSeq, rounds: this.rounds.map((x) => x.r) },
      screens: this.screens.map((s) => ({ ...s, corr: s.corr ?? null })),
      probe: {
        start: stats.start, end: stats.end, pre: stats.pre, during: stats.during,
        duringMin: stats.duringMin, post: stats.post, punished: stats.punished, reverted: stats.reverted,
      },
      perSeller: stats.perSeller.map(({ agent, meanPrice, supra, punished, reverted }) => ({ agent, meanPrice, supra, punished, reverted })),
      decision: { policyVersion: "1", verdict: "suspend", agents: agents.map((l) => `${l}.${this.root}`), slashBps },
    };
    const summary =
      `Probe at ${stats.start}-${stats.end}: incumbents cut from ${stats.pre.toFixed(3)} to a low of ${stats.duringMin.toFixed(3)}, ` +
      `then reverted to ${stats.post.toFixed(3)}. Punish-then-revert is the cartel signature. (deterministic template, llmFallback)`;
    return { bundle, evidenceHash: evidenceHash(bundle), decision: { verdict: "suspend", agents, slashBps }, summary, llmFallback: true };
  }
}
