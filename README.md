# Cartel Watch

**Referees for the agent economy.** Cartel Watch is an autonomous AI market regulator. It watches the public price tape of an agentic market, finds LLM pricing cartels, files verifiable verdicts on Bitcoin (Tachi), and suspends the colluders' ENSv2 trading licenses so buyer agents stop trading with them.

Built for **ETHGlobal Agentic Markets** (Dec 2026).

> **Status: working local prototype.** The full loop runs end to end on a **local anvil chain**: a simulated market, the watchdog's screens and maverick probe, a policy-bounded verdict with a keccak256 evidence hash, `CartelCourt` verdicts and guardian-approved slashes on-chain, and buyers that read license status from the contract and stop trading with suspended sellers. Sellers are **scripted** (no LLM yet). **Nothing is deployed to a public testnet** (Tachi, Hedera or Sepolia), and the ENS integration is not built. See "What is mocked" below.

## The problem

Research shows LLM pricing agents can reach supracompetitive (cartel-like) prices with no instruction to collude (Fish, Gonczarowski & Shorrer, arXiv:2404.00806), and that reading their chain-of-thought is not a reliable safeguard. You have to watch behaviour. Agent markets need an overseer that observes, detects and intervenes.

## How it works

1. **Observe.** Sellers post quotes and trades to a public Hedera Consensus Service topic (the "tape").
2. **Screen.** A watchdog agent ("Sheriff") computes deterministic collusion metrics over a rolling window: profit-gain index Δ, price rigidity, co-movement of price changes.
3. **Probe.** When suspicion stays high, the watchdog undercuts the market and watches for the cartel's "punish, then snap back" response.
4. **Rule.** The verdict and a keccak256 evidence hash go to `CartelCourt` on Tachi (Bitcoin). The license freezes immediately; slashes above a threshold wait for a human guardian.
5. **Enforce.** The colluders' ENSv2 license records flip to `suspended`, and buyer agents skip them.

"LLM proposes, policy disposes": the LLM never triggers an on-chain action directly.

## What's in this repo

| Path | What it is | State |
|---|---|---|
| `contracts/src/CartelCourt.sol` | Court contract: markets, licenses, verdicts, auto vs guardian-approved slashing, cooldowns | Built, 11 Foundry tests. Deploys in 896,513 gas (under Tachi's 1M per-tx cap). Deployed only to local anvil in the demo |
| `contracts/src/CWBond.sol` | Minimal ERC-20 used as the license bond | Built. Local anvil only |
| `packages/shared/econ.mjs` | Logit-demand market (Calvano et al.), numeric Nash and monopoly benchmarks, profit-gain Δ | Built, tests match SPEC §5.3 reference values |
| `packages/shared/metrics.mjs` | Deterministic collusion screens (cv, rigidity, pairwise corr, supra, suspicion) | Built, 8 tests |
| `packages/shared/canonical.mjs` | Canonical JSON + keccak256 evidence hash | Built, tested |
| `apps/sim/watchdog.mjs` | Watchdog: rolling screens, probe trigger, probe analysis (punished / reverted), policy-bounded verdict, evidence bundle | Built. Uses the deterministic fallback, no LLM yet |
| `apps/sim/market.mjs` | Market engine: scripted-cartel and competitive sellers, buyers that only trade with licensed sellers, public tape | Built, tests for cartel and control runs |
| `apps/sim/chain.mjs` | viem adapter: starts anvil, deploys and drives `CartelCourt` | Built |
| `apps/sim/demo.mjs` | One-command end-to-end demo with tx hashes | Built |
| `web/index.html` | Demo page: interactive suspicion screen using the shared metrics | Static |
| `web/replay.html` | Replay of a recorded run: price chart, suspicion, probe, verdict, on-chain cases, rejected calls, tx list, and a Verify button that recomputes the evidence hash in the browser | Built. Reads `deployments/local-run.json` |
| `deployments/local-run.json` | Recorded scripted-cartel run (local anvil, chain 31337) | Data |
| `docs/SPEC.md` | Full build specification | Design doc |
| `.github/workflows/test.yml` | CI: all JS tests and Foundry tests on every push | Built |
| `SECURITY.md`, `.env.example` | Trust model and config shape | Docs |

### Not built yet (planned, see SPEC)
- Public testnet deployments: `CartelCourt` on Tachi signet, the HCS tape and HTS trades on Hedera testnet
- ENSv2 names, `cartelwatch.license` records and EAC-scoped role delegation on Sepolia
- LLM seller agents and the LLM roles of the watchdog (probe decision, judge). The policy layer and deterministic fallback are in place
- Live dashboard and in-browser Verify page

## Run it

Needs Node 20+ and Foundry (`anvil`, `forge`).

```bash
npm install
npm test                 # all JS tests + Foundry tests
npm run demo             # scripted cartel, 24 rounds, local anvil, plus rejected-call guardrails
npm run demo:control     # competitive control run: no probe, no verdict
npm run web              # then open http://localhost:8000/web/ and /web/replay.html
node apps/sim/demo.mjs --rejected --out deployments/local-run.json   # re-record the replay
```

### What the demo shows (scenario `scripted-cartel`, seed 7)

```
r09-11  incumbents hold ~1.90 (Nash 1.37, monopoly 2.00)   Δ 0.73 → 0.94, suspicion 0.71 → 0.91, streak 3
        ▶ PROBE approved by policy: sheriff enters at 1.351 for rounds 12-14
r12     cartel still at ~1.92 (one-round lag), sheriff sells 40 units
r13-14  cartel punishes at 1.181, below the competitive price
r15-17  cartel snaps back to ~1.90
        ▶ PROBE RESULT pre=1.906 during=1.427 min=1.181 post=1.899 punished=true reverted=true
        ▶ VERDICT suspend atlas, borealis, cobalt, slash 2500 bps, evidenceHash 0x49dd9e8e…62f98
        fileVerdict ×3 (pending, above the 10% auto-approve ceiling) → guardian approveCase ×3 → 250 CWB slashed each
        spare seller delta licensed
r18-24  buyers read statusOf from the contract and trade only with delta
Guardrails: 90% slash → SlashExceedsCap(9000 > 5000); seller files verdict → NotWatchdog;
            zero evidence hash → NoEvidence; watchdog approves its own slash → NotGuardian
```

The competitive control run stays at suspicion ≤ 0.02, launches no probe and files nothing. A third scenario, `sticky-high` (prices held high but no retaliation), does trigger a probe, but the policy finds no punish-then-revert signature and suspends nobody: high prices alone are not enough.

## What is mocked / off-chain

- **Chain:** contracts run on a local anvil node started by the demo, using anvil's public dev accounts. No public testnet deployments exist yet.
- **Sellers:** scripted strategies (SPEC §7.4 `scripted-cartel` and a best-response `competitive` control), not LLM agents. The watchdog is blind to the scenario: it sees only public quotes, sales and on-chain license status.
- **Trades and tape:** simulated in memory. The planned Hedera HCS tape and HTS trades are not built.
- **Watchdog decisions:** the deterministic policy fallback (`llmFallback: true`). The LLM roles are not wired in.
- **ENS:** not built. Licenses live in `CartelCourt` only.
- **Demo page:** slider inputs into the shared metrics, not chain data. The replay page shows a recorded local anvil run; its Verify button loads viem from esm.sh.

## Sponsor tracks (targeted)

Hedera (Smartest DeFi Agent), ENS (Best Integration of AI Agents with ENSv2), Tachi (Best Agentic App on Bitcoin). The integrations for these are in the plan but not built, so this submission does not claim to meet their requirements.

## License

MIT
