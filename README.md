# Cartel Watch

**Referees for the agent economy.** Cartel Watch is an autonomous AI market regulator. It watches the public price tape of an agentic market, finds LLM pricing cartels, files verifiable verdicts on Bitcoin (Tachi), and suspends the colluders' ENSv2 trading licenses so buyer agents stop trading with them.

Built for **ETHGlobal Agentic Markets** (Dec 2026).

> **Status: working prototype, live on Hedera testnet.** The full loop runs end to end: a simulated market, the watchdog's screens and maverick probe, a policy-bounded verdict with a keccak256 evidence hash, `CartelCourt` verdicts and guardian-approved slashes on-chain, and buyers that read license status from the contract and stop trading with suspended sellers. It runs on a local anvil chain (`npm run demo`) or on the **Hedera testnet** with every round published to an **HCS topic** (`npm run demo:hedera`, links below). Sellers are **scripted** (no LLM yet). Tachi signet and the ENS integration are not built yet. See "What is mocked" below.

## Live on Hedera testnet

From one run of `npm run demo:hedera` (scenario `scripted-cartel`, seed 7, recorded in [`deployments/hedera-testnet.json`](deployments/hedera-testnet.json)):

| What | Link |
|---|---|
| HCS price tape (25 messages: 24 rounds + the verdict) | [topic `0.0.11765297`](https://hashscan.io/testnet/topic/0.0.11765297) |
| `CartelCourt` | [`0x466893bd…99ce`](https://hashscan.io/testnet/contract/0x466893bd1d34778d56abe8034fdb40c6897a99ce) (contract `0.0.11765299`) |
| `CWBond` | [`0x6e7b02f8…e48d`](https://hashscan.io/testnet/contract/0x6e7b02f8699d848f1220eb925da964967c59e48d) |
| `registerMarket` | [`0x7e376ee6…`](https://hashscan.io/testnet/transaction/0x7e376ee6706865aa9f53263b744cce91c3b8735ae6f6cb04d8f7b40232462de7) |
| `issueLicense` atlas / borealis / cobalt | [`0x7746f0fd…`](https://hashscan.io/testnet/transaction/0x7746f0fd0655923367ca2d06edb32fac2d33942fc482d7260a00f903d4682ec6) / [`0x64218ea1…`](https://hashscan.io/testnet/transaction/0x64218ea1042f0d21b86f9e1cde4bf28aaae57c9b820808fb37a9bb3d9fc0d275) / [`0x71db81f7…`](https://hashscan.io/testnet/transaction/0x71db81f7af5699629184d5084a067de5915c67c6f21968278a0d8e27f8120eb2) |
| `fileVerdict` atlas / borealis / cobalt (suspend, 25% slash, pending) | [`0x344b160d…`](https://hashscan.io/testnet/transaction/0x344b160d2993db9c3c3664c8d848cd386471f4e1c7a974507ab917cb8f4cd42a) / [`0x822a60d1…`](https://hashscan.io/testnet/transaction/0x822a60d13324cb1550e162ccd8fde29d67300173cbbced127732de415261a119) / [`0x1980a5f2…`](https://hashscan.io/testnet/transaction/0x1980a5f243e43605efcee8e9b9bb040a2f521e634dca979852389242f7765965) |
| guardian `approveCase` ×3 (250 CWB slashed each) | [`0x1c1fb275…`](https://hashscan.io/testnet/transaction/0x1c1fb27527ddeb070df3d687422270e749aafba87d7c38b111690548e586c911) / [`0x0e7a22ec…`](https://hashscan.io/testnet/transaction/0x0e7a22ec2d1c0f83ed16154f001725d4aee5c9f35bc1f2c7c1ea7a31906991b7) / [`0x277ca2cf…`](https://hashscan.io/testnet/transaction/0x277ca2cfb435edc6ade959cb0e13c69cfe134b6883cddd51da6658d44e68f481) |
| `issueLicense` delta (replacement seller) | [`0x2ff7f3cc…`](https://hashscan.io/testnet/transaction/0x2ff7f3cc09cb8947d1000b6373552232f1ddb10a2e1d25ac2de58f1b2cc90fc2) |

End state read from the contract: atlas, borealis, cobalt `Suspended`; delta `Active`.

**Control run** (`--scenario competitive`, [`deployments/hedera-testnet-competitive.json`](deployments/hedera-testnet-competitive.json)): max suspicion 0.02, no probe, no verdict. Tape on [topic `0.0.11765336`](https://hashscan.io/testnet/topic/0.0.11765336) (24 messages), court at [`0x9ed9fae9…c2fd`](https://hashscan.io/testnet/contract/0x9ed9fae93b3791484b36680fc84bc2d69d73c2fd). The four guardrail calls (90% slash, seller filing a verdict, zero evidence hash, non-guardian approving a slash) were simulated against the deployed contract and reverted with `SlashExceedsCap`, `NotWatchdog`, `NoEvidence` and `NotGuardian`.

On testnet one funded operator account (`0.0.11764797`) acts as deployer, guardian and watchdog; the seller and pool addresses are placeholders that never sign. Contracts go through the Hashio JSON-RPC relay (chain 296); the tape uses `@hashgraph/sdk` (`TopicCreateTransaction`, `TopicMessageSubmitTransaction`).

## Post-hackathon progress (after the Dec 6, 2026 22:30 IST deadline)

Everything in this section was built **after** the ETHGlobal deadline, on the `post-hackathon` branch. The submitted version is `main`.

**Status (Dec 7, 2026): ENS has run live on Sepolia (links below). Tachi is written and dry-run against live Signet, waiting on signet VTXOs.**

### Tachi Bitcoin Signet (`--network tachi`)
- `apps/sim/tachi.mjs` follows the Tachi EVM guide: simulate with `evmCall`, cap gas at Tachi's 1,000,000 per tx, pay gas from the key's spendable VTXOs, sign with BIP-340 Schnorr, and require `receipt.status === 1`. Txs are serialised per key and `evmCall` is throttled under its rate limit.
- Checked against live Signet with free simulations: CWBond deploys in 364,952 gas and CartelCourt in 896,297 gas, under the cap.
- `npm run demo:tachi` deploys both contracts, runs the cartel scenario, files verdicts, and sends one real rejected tx (a 90% slash, `SlashExceedsCap`) for the allowed-vs-rejected requirement. It records `deployments/tachi-signet.json`.
- To run it: `npm run tachi:key` prints the key's x-only pubkey. Get about 20,000 signet sats of VTXOs owned by that pubkey (a Taurus Vault deposit on signet, see docs.tachibtc.com/vtxo-quickstart, or a VTXO transfer from someone who has them), then `npm run demo:tachi`.

### ENS on Sepolia ENSv2 (`--ens`)
- `apps/sim/ens.mjs` registers `ENS_ROOT_NAME` (default `pruthvi.eth`) on the ENSv2 ETH Registrar. The 1-year fee (8 USDC) is paid in the registrar's public Sepolia test USDC, which the script mints.
- It deploys a per-account Permissioned Resolver and a UserRegistry, then creates `atlas`, `borealis`, `cobalt` and `delta` subnames with a `cartelwatch.license` text record.
- The watchdog key is granted **only** the `cartelwatch.license` text key (Enhanced Access Control `grantSetterRoles`). `npm run ens:prove-scope` shows that setting the license is allowed and that setting any other key reverts with `EACUnauthorizedAccountRoles`.
- `npm run demo:ens`: buyers read each seller's license through the Universal Resolver before every trade. After each on-chain verdict the watchdog sets it to `suspended`, and when `delta` is licensed the owner sets it to `active`.
- **Live on Sepolia** (run on Dec 7, 2026; records in `deployments/ens-sepolia.json`):
  - Name: https://sepolia.app.ens.domains/pruthvi.eth, with subnames `atlas`, `borealis`, `cobalt`, `delta`.
  - `register pruthvi.eth`: https://sepolia.etherscan.io/tx/0x1e8bd67d979878b2dd86a62b1027c431b2f9552c7407d28ced63ce7cd80d8fbd
  - Watchdog granted only the `cartelwatch.license` key: https://sepolia.etherscan.io/tx/0x75c1b1d3a27500368264c8011c430bed744a3902698ce9ee0b8b359a194a900e
  - Scope proof, rejected on-chain (`EACUnauthorizedAccountRoles`): https://sepolia.etherscan.io/tx/0x2d57c92bc7d493b175d4e359053ed822e2d5252ba53570f711f1d8d03185415f
  - Watchdog suspends `atlas` after the verdict: https://sepolia.etherscan.io/tx/0x9ae51efc3e19ea7399e94f2a56557a4f1016ca51cd2b9badc133845ded79539b
  - Current records: atlas, borealis and cobalt = `suspended`; delta = `active` (read back through the Universal Resolver).
  - In this run the ENS writes are on Sepolia; `CartelCourt` itself ran on a local anvil chain (the Hedera testnet run of the court is linked above).
- Dry run: the full setup, scope proof and `demo:ens` ran against a local anvil fork of Sepolia. Each step simulated fine on live Sepolia.
- To run it: `npm run ens:key` prints the owner address. Send it about 0.02 Sepolia ETH (gas is currently well under 1 gwei), then `npm run ens:setup`, `npm run ens:prove-scope` and `npm run demo:ens`.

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
| `apps/sim/hedera.mjs` | Hedera testnet adapter (Hashio relay) and the HCS price tape (`@hashgraph/sdk`) | Built, run on testnet |
| `apps/sim/demo.mjs` | One-command end-to-end demo with tx hashes | Built |
| `web/index.html` | Demo page: interactive suspicion screen using the shared metrics | Static |
| `web/replay.html` | Replay of a recorded run: price chart, suspicion, probe, verdict, on-chain cases, rejected calls, tx list, and a Verify button that recomputes the evidence hash in the browser | Built. Reads `deployments/local-run.json` |
| `deployments/local-run.json` | Recorded scripted-cartel run (local anvil, chain 31337) | Data |
| `deployments/hedera-testnet.json` | Hedera testnet run: contract addresses, topic id, every tx hash with HashScan links | Data |
| `docs/SPEC.md` | Full build specification | Design doc |
| `.github/workflows/test.yml` | CI: all JS tests and Foundry tests on every push | Built |
| `SECURITY.md`, `.env.example` | Trust model and config shape | Docs |

### Not built yet (planned, see SPEC)
- `CartelCourt` on Tachi signet (the contract already fits Tachi's Cancun EVM and 1M gas cap; the Tachi SDK adapter is not written)
- HTS token trades on Hedera (trades are simulated and published to the HCS tape; they are not token transfers)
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
npm run demo:hedera      # same run on Hedera testnet + HCS tape (needs HEDERA_OPERATOR_ID / HEDERA_OPERATOR_KEY in .env)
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

- **Chain:** `npm run demo` uses a local anvil node with anvil's public dev accounts. `npm run demo:hedera` uses the real Hedera testnet with one operator key in three roles (deployer, guardian, watchdog). Nothing is on Tachi or Sepolia yet.
- **Sellers:** scripted strategies (SPEC §7.4 `scripted-cartel` and a best-response `competitive` control), not LLM agents. The watchdog is blind to the scenario: it sees only public quotes, sales and on-chain license status.
- **Trades and tape:** trades are simulated in memory. On Hedera, each round's quotes, fills and license status (and the verdict) are published to the HCS topic; they are not HTS token transfers. The watchdog still reads the in-process tape, not the mirror node.
- **Watchdog decisions:** the deterministic policy fallback (`llmFallback: true`). The LLM roles are not wired in.
- **ENS:** not built. Licenses live in `CartelCourt` only.
- **Demo page:** slider inputs into the shared metrics, not chain data. The replay page shows a recorded local anvil run; its Verify button loads viem from esm.sh.

## Sponsor tracks (targeted)

- **Hedera (Smartest DeFi Agent):** `CartelCourt` and `CWBond` are deployed on Hedera testnet and the market tape runs on HCS (links above).
- **Tachi (Best Agentic App on Bitcoin):** the contract targets Tachi's Cancun EVM and fits its 1M gas cap, but it is not deployed on Tachi yet.
- **ENS (Best Integration of AI Agents with ENSv2):** designed (license records, EAC role delegation) but not built.

## License

MIT
