# Cartel Watch

**Referees for the agent economy.** Cartel Watch is an autonomous AI market regulator. It watches the public price tape of an agentic market, finds LLM pricing cartels, files verifiable verdicts on Bitcoin (Tachi), and suspends the colluders' ENSv2 trading licenses so buyer agents stop trading with them.

Built for **ETHGlobal Agentic Markets** (Dec 2026).

> **Status: hackathon skeleton.** We ran out of build time, so this repo has the core contract, the deterministic detection maths and a demo page. The full Hedera / ENS / Tachi pipeline is designed in [`docs/SPEC.md`](docs/SPEC.md) but **not implemented or deployed yet**. Nothing here claims live on-chain data.

## The problem

Research shows LLM pricing agents can reach supracompetitive (cartel-like) prices with no instruction to collude (Fish, Gonczarowski & Shorrer, arXiv:2404.00806), and that reading their chain-of-thought is not a reliable safeguard. You have to watch behaviour. Agent markets need an overseer that observes, detects and intervenes.

## How it works (design)

1. **Observe.** Sellers post quotes and trades to a public Hedera Consensus Service topic (the "tape").
2. **Screen.** A watchdog agent ("Sheriff") computes deterministic collusion metrics over a rolling window: profit-gain index Δ, price rigidity, co-movement of price changes.
3. **Probe.** When suspicion stays high, the watchdog undercuts the market and watches for the cartel's "punish, then snap back" response.
4. **Rule.** The verdict and a keccak256 evidence hash go to `CartelCourt` on Tachi (Bitcoin). The license freezes immediately; slashes above a threshold wait for a human guardian.
5. **Enforce.** The colluders' ENSv2 license records flip to `suspended`, and buyer agents skip them.

"LLM proposes, policy disposes": the LLM never triggers an on-chain action directly.

## What's in this repo

| Path | What it is | State |
|---|---|---|
| `contracts/src/CartelCourt.sol` | Court contract: markets, licenses, verdicts, auto vs guardian-approved slashing, cooldowns | Built, 11 Foundry tests passing, **not deployed** |
| `contracts/src/CWBond.sol` | Minimal ERC-20 used as the license bond | Built, **not deployed** |
| `packages/shared/metrics.mjs` | Deterministic collusion screens (cv, rigidity, pairwise corr, supra, suspicion) | Built, 8 unit tests passing |
| `web/index.html` | Demo page: interactive suspicion screen using the shared metrics | Built, static only |
| `docs/SPEC.md` | Full build specification | Design doc |
| `.github/workflows/test.yml` | CI: runs both test suites on every push | Built |
| `SECURITY.md`, `.env.example` | Trust model and config shape | Docs |

### Not built yet (planned, see SPEC)
- Hedera market simulator, HCS tape and trades (`@hashgraph/sdk`)
- Watchdog loop, maverick probe and LLM roles
- Tachi deployment and adapter
- ENSv2 names, records and EAC-scoped role delegation on Sepolia
- Live dashboard and Verify page

## Run it

```bash
# contracts (Foundry, evm_version = cancun for Tachi)
cd contracts && forge test

# detection maths (Node 20+, no install needed)
node --test packages/shared/metrics.test.mjs

# demo page (serve from the repo root so the shared module resolves)
python3 -m http.server 8000   # then open http://localhost:8000/web/
```

## What is mocked / off-chain

Everything is off-chain at this stage. No contracts are deployed and the demo page uses slider inputs, not chain data.

## Sponsor tracks (targeted)

Hedera (Smartest DeFi Agent), ENS (Best Integration of AI Agents with ENSv2), Tachi (Best Agentic App on Bitcoin). The integrations for these are in the plan but not built, so this submission does not claim to meet their requirements.

## License

MIT
