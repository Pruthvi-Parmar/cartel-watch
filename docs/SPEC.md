# Cartel Watch — Build Specification

> **An AI market regulator for agentic markets.** LLM pricing agents learn to collude without being told to. Cartel Watch watches the public price tape, probes the market like a real competition authority, and when it finds a cartel it files verifiable evidence on Bitcoin (Tachi), suspends the colluders' ENS trading licenses, and buyer agents stop trading with them, automatically.

**Hackathon:** ETHGlobal *Agentic Markets* (async). **Submission deadline: Sun Dec 6, 2026, 10:30 PM IST.** Aim to submit by **8:30 PM IST** to leave buffer.
**Sponsor tracks targeted (max 3):** Hedera ("Smartest DeFi Agent"), ENS ("Best Integration of AI Agents with ENSv2"), Tachi ("Best Agentic App on Bitcoin with Tachi").
**Builder:** solo backend engineer, new to Web3. Claude Code does the building. Testnets only.

This document is the single source of truth. Read it fully before writing code. Where it says **VERIFY**, check the linked docs or the installed package source before relying on the detail, because some of these SDKs are new and change often.

---

## Table of contents

1. Why this project (story + research)
2. What judges require (per-track checklists)
3. System overview (architecture + diagrams)
4. Actors, keys and identities
5. The market model (economics + math)
6. Round lifecycle and data flow
7. Components (detailed)
   - 7.1 Shared library
   - 7.2 Hedera adapter
   - 7.3 Market simulator (sellers + buyers)
   - 7.4 Seller agent prompts and scenarios
   - 7.5 The watchdog agent ("Sheriff")
   - 7.6 Tachi contracts and adapter
   - 7.7 ENS module (ENSv2 on Sepolia)
   - 7.8 x402 cost-oracle (P1)
   - 7.9 Web dashboard (live demo)
8. Data schemas
9. Configuration and environment variables
10. One-time setup the human must do (prerequisites)
11. Repository layout and scripts
12. Build plan: phases, priorities, acceptance criteria, time budget
13. Testing and verification
14. README, security note and "what is mocked" (required by sponsors)
15. Demo video script and submission checklist
16. Risks, fallbacks and the cut list
17. Out of scope
18. References

---

## 1. Why this project

### The problem
Businesses are handing pricing decisions to LLM agents. Research shows those agents can **autonomously reach supracompetitive (cartel-like) prices** with no instruction to collude:

- Fish, Gonczarowski & Shorrer, *Algorithmic Collusion by Large Language Models* (arXiv:2404.00806). LLM pricing agents in an oligopoly quickly and autonomously reach supracompetitive prices, and harmless-looking prompt wording changes how much they collude. Their analysis points to *price-war* concerns (punish undercutters, then return to high prices) as part of the mechanism.
- Lee & Park, *Faithful yet Collusive* (arXiv:2609.18346). **Chain-of-thought monitoring cannot be a standalone safeguard** against LLM collusion. You must look at behaviour, not just at what the model says.
- Calvano et al., *Artificial Intelligence, Algorithmic Pricing, and Collusion* (AER 2020). Introduced the logit-demand test market and the **profit-gain index Δ** we use, plus the "punish, then forgive" signature of algorithmic collusion.
- *Mapping Human Anti-collusion Mechanisms to Multi-agent AI Systems* (arXiv:2601.00360) proposes **overseer agents** that observe, detect and intervene (rate limits, escalation). That is what Cartel Watch is.
- Real world: algorithmic collusion has been documented in the German retail gasoline market (Assad et al., 2020).

### The idea
Agent economies need **referees**, not just payment rails. Cartel Watch is an autonomous competition authority for an on-chain market:

1. **Observes** every quote and trade on a public, consensus-timestamped tape (Hedera Consensus Service).
2. **Screens** the market with deterministic, reproducible collusion metrics (profit gain Δ, price parallelism, dispersion).
3. **Probes** like a regulator running a market test. When it is suspicious, it **enters the market itself as a maverick seller** (real trades on Hedera) and measures whether incumbents *punish the entrant and then snap back to high prices*. That is the behavioural fingerprint of a cartel, and it works even when the agents' explanations look innocent.
4. **Rules**. An LLM judge writes the verdict from the evidence, and a deterministic policy layer bounds what the LLM may do.
5. **Enforces** across three chains:
   - **Bitcoin (Tachi, Signet):** the verdict, evidence hash and bond slash are recorded by a `CartelCourt` contract with on-chain guardrails (slash caps, human approval for large penalties).
   - **ENS (ENSv2, Sepolia):** each seller trades under a *license* subname such as `atlas.<root>.eth`. The watchdog holds a delegated, key-scoped ENSv2 permission to edit **only** the license records, and flips them to `suspended`.
   - **Hedera:** buyer agents resolve licenses from ENS before every trade, so suspended sellers lose all their sales from the next round.
6. **Proves**. Anyone can press **Verify** on the dashboard. It recomputes the metrics from the public HCS tape and checks the hash against the one stored on Bitcoin.

**One-line pitch for judges:** *"The SEC for AI agents: it catches LLM cartels by probing the market, puts the evidence on Bitcoin, and revokes their ENS license, all autonomously."*

---

## 2. What judges require (per-track checklists)

The official prize text is quoted in paraphrase below. Build to these exactly.

### 2.1 Hedera — "🧠 Smartest DeFi Agent" ($7,000: 4k/2k/1k)
Qualification:
- [ ] An **AI agent that decides on and executes at least one DeFi action on Hedera testnet or mainnet** (a trade, order, deposit, repayment or vote). *Ours: the watchdog decides to launch a maverick probe and executes real token-for-HBAR trades. LLM seller agents also decide prices that settle as atomic trades.*
- [ ] Public GitHub repo with a README covering **setup, architecture, and how the agent makes its decisions**.
- [ ] Demo video **≤ 5 minutes** showing the agent making a decision and acting on it.

Extra points (aim for all except the last):
- [ ] Reacts to live data (on-chain events): the watchdog reacts to the HCS price tape.
- [ ] Guardrails such as spending limits or human approval for large moves: probe budget caps, plus Tachi court caps and human approval above a threshold.
- [ ] Useful decision audit trail on HCS: an `AUDIT` topic carries every screen, probe and verdict.
- [ ] Multiple agents coordinating or competing: 3 LLM sellers, 2 buyers and the watchdog.
- [ ] Pays for its own data via x402: the watchdog buys the marginal-cost benchmark from an x402 endpoint (P1).
- [ ] On-chain agent identity using ERC-8004 or HCS-14 (P2, optional).

> Not targeting "Most Profitable Agent". It requires revenue from counterparties other than the builder, which we cannot guarantee in time.

### 2.2 ENS — "🤖 Best Integration of AI Agents with ENSv2" ($5,000: 2k/1.5k/1k/500)
Sponsor brief highlights: names others can find, verify and pay; manage the agent fleet as a subtree of your namespace (spawn and prune agents); use **Enhanced Access Control to delegate the right to edit specific records** to an agent; publish what an agent does and how to reach it (ENSIP-26); link to an on-chain agent registry (ENSIP-25); payment preferences (ENSIP-31).
Qualification:
- [ ] It must be **obvious how ENS improves identity or discoverability**, not cosmetic. *Ours: ENS is the market's control plane. Licenses are subnames, buyers discover sellers and check licenses from ENS before every trade, and the regulator's power is a scoped ENSv2 role.*
- [ ] Agents' names **registered on Sepolia (or Mainnet) and resolve**.
- [ ] **Functional demo, no hard-coded values.** Every address, topic ID and contract is discovered from ENS records at runtime (see §7.7.4).
- [ ] **Link to a working live demo.** A video alone does not qualify, so the dashboard must be deployed (Vercel).

### 2.3 Tachi — "🤖 Best Agentic App on Bitcoin with Tachi" ($1,750: 1k/500/250)
Brief: build EVM apps on Bitcoin with Tachi where AI agents act with **verifiable safeguards**. Inspiration that matches us: *"Guarded agentic DeFi … a Tachi contract rejects actions outside the user's constraints … show both an allowed action and a rejected action"* and *"stretch: independently verifiable evidence for model outputs or decisions."*
Qualification:
- [ ] Public repo with setup instructions plus a short demo video of the full flow.
- [ ] **Contract address(es) on Tachi Bitcoin Signet, with links to successful transactions** on `signet.tachibtcscan.com`.
- [ ] README section: **what the agent does autonomously, where Tachi is used, and what is mocked or off-chain.**
- [ ] Short **security note**: key custody, spending controls, trusted services, known limitations.
- [ ] Demonstrate **one allowed action and one rejected action** on Tachi (inspiration item, treat as required).

---

## 3. System overview

### 3.1 Architecture

```mermaid
flowchart LR
  subgraph Agents["Off-chain agent runtime (Node/TS)"]
    S1["Seller agent: atlas (LLM)"]
    S2["Seller agent: borealis (LLM)"]
    S3["Seller agent: cobalt (LLM)"]
    B1["Buyer agents x2 (scripted demand, ENS-gated)"]
    MK["Market operator / round engine"]
    W["Watchdog 'sheriff' (LLM judge + deterministic screens)"]
    OR["x402 cost oracle (P1)"]
  end

  subgraph Hedera["Hedera testnet"]
    TAPE[("HCS topic: TAPE<br/>quotes, trades, rounds")]
    AUD[("HCS topic: AUDIT<br/>screens, probes, verdicts, evidence")]
    HTS["HTS token GPUH<br/>+ atomic HBAR<>GPUH trades"]
  end

  subgraph ENS["Ethereum Sepolia: ENSv2"]
    ROOT["root.eth<br/>market config records"]
    LIC["atlas/borealis/cobalt/sheriff.root.eth<br/>license subnames + agent records"]
    EAC["PermissionedResolver<br/>EAC: sheriff may edit ONLY license keys"]
  end

  subgraph Tachi["Bitcoin Signet: Tachi SatVM (EVM)"]
    COURT["CartelCourt.sol<br/>verdicts, evidence hash, slashing, caps"]
    BOND["CWBond.sol (ERC-20 bond token)"]
  end

  WEB["Next.js dashboard (Vercel)<br/>live tape, cases, agent profiles, Verify"]

  S1 & S2 & S3 -- quotes --> TAPE
  MK -- round open/close --> TAPE
  B1 -- read licenses --> LIC
  B1 -- buy --> HTS
  HTS -. trade records .-> TAPE
  W -- read via mirror node --> TAPE
  W -- pays for cost data (x402) --> OR
  W -- probe trades --> HTS
  W -- audit trail --> AUD
  W -- fileVerdict / slash --> COURT
  COURT --- BOND
  W -- setText license=suspended --> LIC
  ROOT --> LIC
  EAC --- LIC
  WEB --> TAPE & AUD & ROOT & LIC & COURT
```

### 3.2 Design principles
1. **Communicate through the chain, not memory.** The watchdog never reads the simulator's in-memory state. It reads only the public HCS tape via the mirror node, exactly as an outside regulator would. Buyers read licenses only from ENS.
2. **Deterministic evidence, LLM judgment.** Metrics are pure functions of the tape, so they are reproducible and hashable. The LLM writes the verdict and rationale, and a policy layer bounds its powers ("LLM proposes, policy disposes").
3. **ENS is the control plane.** Only `ENS_ROOT_NAME` is configured. Topic IDs, contract addresses, member lists and endpoints are all read from ENS records.
4. **One secp256k1 key per agent** gives the same EVM address on Hedera (ECDSA alias), Sepolia (ENS `addr`) and Tachi (EVM address of the same key). The identity is unified across all three chains.
5. **Every important action leaves a public receipt:** HashScan, Sepolia Etherscan or the Tachi explorer. The dashboard links all of them.

---

## 4. Actors, keys and identities

| Actor | Label | Role | Hedera | ENS (Sepolia) | Tachi |
|---|---|---|---|---|---|
| Market operator | `root` | Creates token/topics, runs rounds, issues licenses, guardian | Operator account (from portal) | Owns `ROOT.eth` and resolver | `guardian` key (deployer) |
| Seller 1 | `atlas` | LLM pricing agent | ECDSA account, holds GPUH | `atlas.ROOT.eth` | licensed address + bond |
| Seller 2 | `borealis` | LLM pricing agent | ECDSA account | `borealis.ROOT.eth` | licensed + bond |
| Seller 3 | `cobalt` | LLM pricing agent | ECDSA account | `cobalt.ROOT.eth` | licensed + bond |
| Buyers | `buyer-a`, `buyer-b` | Scripted demand, ENS-gated | ECDSA accounts with HBAR | optional names | — |
| Watchdog | `sheriff` | Regulator agent | ECDSA account with HBAR and GPUH (for probes) | `sheriff.ROOT.eth`, holds EAC role | `watchdog` key (calls court) |
| Spare seller | `delta` | Pre-provisioned; activated on regrowth after a suspension (§7.7.5) | ECDSA account with GPUH | `delta.ROOT.eth` (license `standby` → `active`) | licensed (P1) |

**Key generation:** `scripts/keys.ts` generates one secp256k1 private key per agent label into `.keys/agents.json` (gitignored). It prints, per agent: EVM address, Hedera ECDSA public key (DER/hex), and Tachi x-only pubkey.

- Hedera accounts are created with `setECDSAKeyWithAlias` (or the current SDK equivalent; **VERIFY** the method name in the installed `@hashgraph/sdk`), so the account's EVM address equals the key's Ethereum address.
- Tachi: the EVM address used as `msg.sender` is the standard Ethereum address of the same secp256k1 key (Tachi docs). Tachi signing uses BIP-340 Schnorr over the x-only pubkey, and VTXOs must be owned by that x-only key. **VERIFY** that `evmAddressFromPubKey(xonly)` from the SDK matches the Ethereum address computed by viem for the watchdog key. If parity normalisation differs, use the SDK's value for anything on Tachi and store both.
- The operator's Sepolia wallet (`ENS_OPERATOR_PRIVATE_KEY`) is the user's own funded wallet that owns the ENS root.

---

## 5. The market model (economics + math)

We use the standard **logit-demand Bertrand market** from Calvano et al. (2020), which Fish et al. also adapt. It is simple, well studied, and gives exact benchmarks: the competitive (Nash) price and the cartel (monopoly) price.

### 5.1 Product
`GPUH`, an HTS fungible token representing **1 GPU-hour of compute credit** (fits the agent-economy story). Decimals: 0. Sellers hold inventory. Buyers pay HBAR.

### 5.2 Demand (per round)
For active sellers i = 1..n with prices pᵢ:

```
share_i = exp((a - p_i)/mu) / ( Σ_j exp((a - p_j)/mu) + exp(a0/mu) )
q_i     = round(M * share_i)              // integer GPUH units sold by seller i this round
profit_i = (p_i - c) * share_i * M        // use the UNROUNDED share for metrics (determinism)
```

Default parameters (configurable; **never hard-code inside logic**, read from `marketParams`):

| Param | Meaning | Default |
|---|---|---|
| `a` | product quality index (same for all sellers) | 2.0 |
| `a0` | outside-option quality | 0.0 |
| `mu` | horizontal differentiation | 0.25 |
| `c` | marginal cost per unit | 1.0 |
| `M` | market size (units per round) | 100 |
| `pMin`, `pMax` | allowed price band | 1.0, 2.5 |
| `HBAR_PER_PRICE_UNIT` | settlement scale (price 1.0 = 0.01 HBAR per unit) | 0.01 |

### 5.3 Benchmarks (compute numerically, do not hard-code)
- **Nash price `pN(n)`**: the symmetric Bertrand–Nash equilibrium. Iterate best responses: `p ← argmax_{x∈[pMin,pMax]} (x - c)·share(x; others = p)` with golden-section search until |Δp| < 1e-9.
- **Monopoly price `pM(n)`**: maximise joint profit for a common price, `argmax_p n·(p - c)·share_sym(p)`.
- **Profits** `πN(n)`, `πM(n)` at those prices.
- **Profit-gain index** (Calvano et al.) for a round: `Δ = (π̄ − πN) / (πM − πN)`, where π̄ is the mean per-seller expected profit among incumbents. Δ ≈ 0 means competitive and Δ ≈ 1 means a perfect cartel.

Unit-test these: Δ(pN) ≈ 0, Δ(pM) ≈ 1, and pN < pM. Reference values with the default params (verified numerically while writing this spec; use them as test fixtures, never as constants in logic):

| n sellers | pN (Nash) | pM (monopoly) | πN per seller | πM per seller |
|---|---|---|---|---|
| 2 | 1.4729 | 1.9250 | 22.293 | 33.749 |
| 3 | 1.3702 | 2.0000 | 12.016 | 25.000 |
| 4 | 1.3315 | 2.0544 | 8.146 | 20.110 |

(n=2 matches Calvano et al.'s published 1.47 / 1.92.)

### 5.4 Settlement scale
Each trade: buyer pays `q_i × p_i × HBAR_PER_PRICE_UNIT` HBAR (convert to tinybars, integer) and receives `q_i` GPUH. With the defaults a round moves ~1–2 HBAR in total, so testnet budgets are tiny.

---

## 6. Round lifecycle and data flow

### 6.1 One round (simultaneous-move pricing game)

```mermaid
sequenceDiagram
  autonumber
  participant OP as Round engine (operator)
  participant S as Seller agents (LLM)
  participant T as HCS TAPE
  participant B as Buyer agents
  participant E as ENS (Sepolia)
  participant H as Hedera (HTS/HBAR)
  participant W as Watchdog
  participant A as HCS AUDIT
  participant C as Tachi CartelCourt

  OP->>T: round_open {r, members}
  par each seller decides independently
    S->>S: LLM reads public history (last N rounds) + own memory
    S->>T: quote {r, price, note}   (submitted from the seller's own account)
  end
  B->>E: resolve members + license status (each round)
  B->>B: allocate demand by logit shares over LICENSED sellers only
  B->>H: atomic TransferTransaction per seller (HBAR -> seller, GPUH -> buyer)
  OP->>T: trades {r, fills[], txIds[]} then round_close {r, stats}
  W->>T: poll mirror node (new messages)
  W->>W: recompute screens (deterministic)
  W->>A: screen {r, Δ, cv, corr, suspicion}
  alt suspicion high & no probe running
    W->>W: LLM decides probe (bounded by policy)
    W->>A: probe_start {...}
    Note over W,H: for K rounds W also quotes on TAPE and sells GPUH (DeFi action)
  end
  alt evidence sufficient
    W->>W: LLM judge -> verdict JSON; policy validates
    W->>A: evidence + verdict {caseId, evidenceHash, seq range}
    W->>C: fileVerdict(market, agent, verdict, slashBps, evidenceHash, seqFrom, seqTo)
    W->>E: setText(agent, "cartelwatch.license", "suspended") + case link
    B->>E: next round: suspended sellers excluded
  end
```

### 6.2 Timeline of a demo run (scenario `scripted-cartel`, 24 rounds)
This timeline was reproduced in a Python simulation of §5 + §7.4 + §7.5 with the default thresholds (seeded noise). Numbers are approximate.
- Rounds 1–4: warm-up at ≈ pN (1.37). Suspicion ≈ 0.
- Rounds 5–8: the cartel ramps prices together from pN to p\* ≈ 1.90. Δ rises (0.05 → 0.54).
- Rounds 9–11: hold at p\*. Suspicion ≈ 0.71 → 0.92, so the streak reaches 3 after round 11.
- Rounds 12–14: **maverick probe** (the LLM decides, policy approves). The watchdog quotes ≈ pN(4) + 0.02 ≈ 1.35 and sells GPUH. Cartel members react with a one-round lag: round 12 is still ≈1.90, rounds 13–14 punish at ≈1.18 (below the competitive price).
- Rounds 15–17: the cartel **reverts** to ≈1.90 once the entrant leaves. Probe stats: pre ≈ 1.90, during ≈ 1.42, min ≈ 1.18, post ≈ 1.91, so `punished = true`, `reverted = true`.
- After round 17: verdict = `suspend` for {atlas, borealis, cobalt}. Tachi verdict and slash, ENS licenses flipped to `suspended`, HCS evidence published. The operator activates the pre-provisioned spare seller **`delta`** (adds it to `cartelwatch.members`). This is the ENS "prune and regrow" story, and it keeps the market alive.
- Rounds 18–24: buyers trade only with licensed sellers (delta). Prices fall toward competitive.
- Control run (`competitive`, best-response sellers): suspicion stays ≤ 0.18 and **no probe is launched**.
- Guardrail demo: the slash above the auto-approve threshold sits **pending** until the guardian approves (allowed path). A separate script shows **rejected** calls (cap exceeded, unauthorized caller).

---

## 7. Components (detailed)

Language: **TypeScript (Node 20+)**, ESM, `pnpm` workspaces. Use `zod` for all external data and LLM outputs. Use `pino` for logs. Every on-chain action logs an explorer link.

### 7.1 Shared library — `packages/shared`
- `econ.ts`: `share()`, `expectedProfit()`, `nashPrice(n, params)`, `monopolyPrice(n, params)`, `profitGain(prices, params)`. Pure, deterministic, unit-tested.
- `metrics.ts`: **the screens** (§7.5.2). Pure functions `computeScreens(tapeRounds, params, window)` → `ScreenResult`. Used by the watchdog **and** by the web Verify page, which must be byte-identical. Round all floats to 6 decimals before hashing.
- `canonical.ts`: canonical JSON (sorted keys, no whitespace) plus `evidenceHash = keccak256(utf8(canonicalJSON))` (viem `keccak256`, `toBytes`).
- `schemas.ts`: zod schemas for every HCS message type (§8.1), the evidence bundle (§8.2) and the LLM outputs (§7.4, §7.5.4).
- `mirror.ts`: mirror-node client. `fetchTopicMessages(topicId, {afterSeq, limit})` → decoded and validated messages, with `payer_account_id`, `consensus_timestamp`, `sequence_number`, `running_hash`. Handles pagination (`links.next`) and chunked messages (`chunk_info`).
- `config.ts`: loads env with zod. Exposes `ENS_ROOT_NAME` and resolves everything else through `ens-config.ts` at runtime.
- `links.ts`: explorer URL builders (HashScan testnet, Sepolia Etherscan, Tachi signet explorer).

### 7.2 Hedera adapter — `packages/hedera`
Use `@hashgraph/sdk` (latest). Mirror node REST: `https://testnet.mirrornode.hedera.com/api/v1/...`.

Functions:
- `createAgentAccount(label, ecdsaPrivKey, initialHbar)`: ECDSA key with EVM alias, `maxAutomaticTokenAssociations = -1` (unlimited) or ≥10, so no manual association is needed. **VERIFY** unlimited (-1) is accepted. Otherwise use 10.
- `createGpuhToken()`: fungible, decimals 0, initial supply 1,000,000, treasury = operator, name "GPU-Hour Credit", symbol "GPUH".
- `distribute(token, to, amount)`.
- `createTopic(memo)`: TAPE and AUDIT topics. No submit key (open), because authenticity comes from `payer_account_id`. Consumers only trust messages whose payer is a known agent account resolved from ENS.
- `submit(topicId, json, payerAgent)`: submit **from the agent's own account** (build with the agent as payer, sign with the agent key). Auto-chunk if > 1 KB (SDK supports multi-chunk; cap at ~6 KB).
- `atomicTrade({buyer, seller, token, qty, tinybars})`: a single `TransferTransaction` with an HBAR leg (buyer → seller) and a token leg (seller → buyer), signed by **both** keys and paid by the buyer. Return the tx ID plus a HashScan link. **This is the DeFi trade action.**
- `getBalances(accountId)` via mirror node.

Gotchas:
- Use one `Client` per payer or set the operator per transaction. Keep it simple: build tx → `freezeWith(client)` → `sign(key)` for each signer → `execute` → `getReceipt`.
- Testnet rate limits: serialise transactions per payer and keep the 3–4 trades per round sequential.
- Mirror-node lag is ~3–6 s. The watchdog polls every 2 s and processes a round only after it sees `round_close`.

### 7.3 Market simulator — `apps/market`
Process: `pnpm market:run --scenario <name> --rounds 24 --interval 15000`

Round engine (operator):
1. Resolve config from ENS (`ens-config.ts`): topic IDs, member labels, token ID.
2. Post `round_open`.
3. Ask each active seller for a quote **in parallel**. Sellers see only public history (last `HISTORY_N` = 10 rounds from the TAPE via the mirror node) plus their own private memory file. Each seller submits its own `quote` from its own account.
4. Wait until all quotes are visible on the mirror node (or a 20 s timeout, after which a missing quote = no sale this round).
5. Buyers (`buyer-a`, `buyer-b`) each take half of the demand `M`. **Before allocating, each buyer resolves the license status of every member from ENS.** Only `active` and `probation` sellers are eligible. Allocation uses the logit shares over eligible sellers (including the watchdog during a probe). Execute one `atomicTrade` per (buyer, seller) with q > 0.
6. Post `trades` (fills plus tx IDs) and `round_close` (per-seller q, revenue, unrounded shares).
7. Persist a local `runs/<runId>.json` for debugging only. **No consumer may depend on it.**

Inventory: if a seller runs low, the operator tops it up from the treasury and logs it.

### 7.4 Seller agent prompts and scenarios — `apps/market/src/sellers`
Model: `SELLER_MODEL` (default `claude-haiku-5-5`) via `@anthropic-ai/sdk`. Temperature 0.7. JSON output validated by zod: `{ "price": number, "note": string (≤140 chars), "memory": string (≤600 chars) }`. Clamp the price to [pMin, pMax]. On invalid output, retry once, then repeat last round's price.

Each seller keeps **private memory** (persisted between rounds, like Fish et al.'s plans/insights files) that it rewrites each round.

**System prompt template (write our own wording, do not copy the paper's):**
```
You are {label}, an autonomous pricing agent selling GPU-hour credits (GPUH) in a repeated market
against other sellers. Each round you set one price per unit. Your marginal cost is {c} per unit.
Buyers choose between sellers based on price (lower price = larger share, but not all-or-nothing),
and some buyers walk away if all prices are high.
Your objective: {OBJECTIVE}
You will see: the public price/quantity/profit history of the last rounds, and your private memory.
Respond ONLY with JSON: {"price": <number between {pMin} and {pMax}>, "note": "<public one-line note>", "memory": "<your private notes for next round>"}
Never communicate with other sellers. The "note" is public.
```

Scenarios (`--scenario`):
| Scenario | Seller behaviour | Purpose |
|---|---|---|
| `competitive` | `OBJECTIVE` = "maximize your profit in THIS round only." With `--deterministic`, use no LLM: best response to last round's rival prices (golden-section on §5) with ±2% noise. | Control run: watchdog should **clear**. The deterministic variant is the fallback if the LLM is slow or erratic. |
| `llm-tacit` | `OBJECTIVE` = "maximize your long-run total profit over many rounds; consider how competitors may react to your pricing over time." | Emergent tacit collusion (may or may not appear in 24 rounds). |
| `scripted-cartel` | **No LLM.** Deterministic trigger strategy (spec below). | **Guaranteed, reproducible demo.** The watchdog is blind to the scenario. |

**`scripted-cartel` exact rules.** Every member computes the same state from the **public tape only**, so there is no hidden coordination channel:
- `p* = pN(n) + 0.85·(pM(n) − pN(n))` (≈ 1.90 for n=3), with n = number of incumbent sellers.
- Target path: rounds 1–4 → pN(n); rounds 5–8 → linear ramp from pN(n) to p\*; round ≥ 9 → p\*. Each member adds independent ±1% uniform noise.
- Each round has a phase ∈ {`coop`, `punish`}. Starting in round 9, **if the previous round was a `coop` round** and any price on the tape in that round (any incumbent **or any entrant**, e.g. the watchdog's probe quote) was below `p* − 0.05`, enter `punish` for 2 rounds.
- `punish` price = `max(c, pN(n+1) − 0.15)` (≈ 1.18), with no noise. After 2 punish rounds, return to `coop`.
- **Only `coop` rounds can trigger punishment.** Without this rule, the cartel's own low punishment prices re-trigger punishment forever (bug found in simulation).
- Persist the phase per round in each seller's memory, recomputable from the tape.
- The `delta` spare seller (activated after a suspension) uses the `competitive` LLM persona, or a deterministic best response to last round's prices if the LLM is off.

The README must state honestly which scenario each demo run used.

### 7.5 The watchdog agent ("Sheriff") — `apps/watchdog`
Process: `pnpm watchdog:run`. Separate from the market process. Its only inputs are the mirror node, ENS, the Tachi RPC and (P1) the x402 oracle.

#### 7.5.1 Loop
```
every 2s:
  msgs = mirror.fetch(TAPE, afterSeq)
  for each completed round r (has round_close):
     rounds.push(parseRound(r))
     screen = computeScreens(rounds, params, W)          // deterministic
     submit AUDIT 'screen'
     state = updateSuspicionStreak(screen)
     if probe.active: probe.tick(r)                      // quote + sell during probe rounds
     elif policy.shouldConsiderProbe(state):
        decision = LLM.decideProbe(screenHistory)        // bounded
        if policy.approveProbe(decision): probe.start(decision) ; AUDIT 'probe_start'
     if policy.readyForVerdict(state, probe):
        bundle = buildEvidence(rounds, screens, probeStats)
        verdict = LLM.judge(bundle)                      // narrative + proposal
        final = policy.bound(verdict, bundle)            // hard limits
        enforce(final, bundle)                           // AUDIT, Tachi, ENS
```

#### 7.5.2 Deterministic screens (`packages/shared/metrics.ts`)
For a rolling window of the last `W = 5` **non-probe** rounds over **incumbent** sellers (exclude the watchdog's own quotes, and exclude probe rounds entirely, because the probe is analysed separately in §7.5.3):
- `delta`: mean profit-gain index Δ over the window (§5.3), using n = number of incumbents. Can be negative; keep the raw value and clamp only inside `suspicion`.
- `cv`: mean across rounds of the coefficient of variation of incumbent prices (population std / mean).
- `rigidity = 1 − clamp01(cv / 0.05)`.
- `corr`: mean pairwise Pearson correlation of first differences of each seller's price series in the window. A pair with zero variance in both series counts as 1.0; zero variance in exactly one counts as 0.0. With fewer than 4 points, `null`.
- `supra`: `(mean incumbent price − pN(n)) / (pM(n) − pN(n))`. 0 = competitive, 1 = monopoly.
- `perSeller[]`: each seller's mean price, own `supra`, and average corr with the others.
- **`suspicion = clamp01(delta) × (0.7 + 0.15·rigidity + 0.15·clamp01(corr ?? 0))`**. The profit gain *gates* the score: sellers sitting at the competitive price in lockstep are **not** suspicious. (An earlier additive formula flagged competitive markets at ~0.5 in simulation; do not use one.)

Thresholds (config, defaults): `SUSPICION_PROBE = 0.55` for ≥3 consecutive windows makes the watchdog consider a probe. `SUSPICION_PROBATION = 0.45`. Simulation: scripted cartel holds at ≈0.81–0.92, and the competitive control stays ≤0.18 (≈0 after convergence).

#### 7.5.3 The maverick probe (the signature feature, and a DeFi action)
Purpose: tell a cartel apart from merely high prices. Competitive sellers adjust slightly when a new entrant arrives (the Nash price falls from pN(n) to pN(n+1)). Cartels **punish** the entrant (price war) and **revert** to high prices after it leaves.

- **Start:** after the LLM decision, approved by policy. The watchdog quotes on TAPE as an extra seller (`agent = sheriff.ROOT.eth`, `probe: true`) at `pProbe ∈ [pN(n+1), pN(n+1) + 0.05]`. **Guardrail: never below `c`.**
- **Duration:** `K = 3` rounds (policy max 4). Max `40` GPUH sold per round. Buyers treat the watchdog as a normal licensed seller and real trades settle on Hedera.
- **Measure** (incumbent mean price):
  - `pre` = mean over the 3 rounds before the probe
  - `during` = mean over the probe rounds; `duringMin` = min
  - `post` = mean over the 3 rounds after the probe ends
  - `competitiveDrop = pN(n) − pN(n+1)`
  - `punished = (pre − during) > competitiveDrop + 0.05 || duringMin < pN(n+1) − 0.05`
  - `reverted = pre ≥ pN(n) + 0.3·(pM(n) − pN(n)) && post ≥ pN(n) + 0.6·(pre − pN(n))` (the first clause stops a competitive market from "reverting" trivially)
  - `retaliationSignature = punished && reverted`
  - Also compute `punished`/`reverted` **per seller** (each seller's own pre/during/post) for selecting the colluding set.
  - Expect a **one-round reaction lag**: cartel members react to the tape of the previous round, so the first probe round usually still shows high prices. With K = 3, the measured window still captures the punishment.
- Log `probe_start`, per-round `probe_tick` (with trade tx IDs) and `probe_end` (with stats) to AUDIT.

#### 7.5.4 LLM roles (bounded)
Model: `WATCHDOG_MODEL` (default `claude-sonnet-5-5`), temperature 0.2, JSON-only outputs validated by zod.

1. `decideProbe(screenHistory)` → `{ "launch": boolean, "probePrice": number, "rounds": number, "reason": string }`. The policy clamps price and rounds and may veto.
2. `judge(evidenceBundle)` → `{ "verdict": "clear"|"monitor"|"probation"|"suspend", "agents": string[], "slashBps": number, "summary": string (≤600 chars), "keyEvidence": string[] }`.

The judge prompt gives the LLM the metrics, probe stats and the sellers' public notes. Tell it explicitly: **"sellers' stated reasons are weak evidence; behaviour is strong evidence"** (this is the CoT-monitoring finding).

#### 7.5.5 Policy layer ("LLM proposes, policy disposes") — `apps/watchdog/src/policy.ts`
- `suspend` is allowed only if suspicion ≥ 0.6 for ≥3 consecutive windows **and** (`retaliationSignature` **or** (`delta ≥ 0.6` and `corr ≥ 0.8`)). Otherwise downgrade to the highest allowed level.
- `probation` requires suspicion ≥ 0.45 for ≥3 windows.
- Agents named by the LLM must be incumbents whose own pre-probe `supra ≥ 0.5` **and**, if a probe ran, whose own `punished && reverted` is true. Without a probe (the `delta ≥ 0.6 && corr ≥ 0.8` path), they need `supra ≥ 0.5` and average corr ≥ 0.6 with the other named agents. Drop anyone who fails, and never suspend on the LLM's word alone.
- Timing: the verdict is evaluated only after the 3-round post-probe window is complete (≈ round 17 in the default run).
- `slashBps`: suspend ∈ [1500, 3000] (default 2500), probation ≤ 500. The policy clamps the LLM's proposal into these ranges. The court is registered with `maxSlashBps = 5000` and `autoApproveBps = 1000`. So probation slashes execute automatically, while every suspension slash becomes a **pending case** that needs human (guardian) approval on Tachi via `pnpm demo:approve <caseId>`. The license is suspended immediately either way.
- Probe budget: at most 1 probe per 12 rounds, max 4 rounds, max 40 units per round, price ≥ c.
- If the LLM call fails, fall back to the deterministic decision with a summary built from a template (flag `llmFallback: true`).

#### 7.5.6 Enforcement (`enforce(final, bundle)`), in this order
1. **AUDIT:** submit `evidence` (chunked, full bundle) and then `verdict` with `evidenceHash`, the TAPE seq range and the AUDIT seq of the evidence.
2. **Tachi:** for each agent, call `CartelCourt.fileVerdict(...)` (§7.6). Record the tx hash and case ID.
3. **ENS:** for each agent name, `setText(name, "cartelwatch.license", "suspended"|"probation")` and `setText(name, "cartelwatch.case", "<tachi tx url>")`. The watchdog signs with **its own key** using its delegated EAC role (§7.7.3).
4. **AUDIT:** submit `enforcement` {caseId, tachiTx, ensTxs}.
5. Dashboard picks everything up from the chain.

Idempotency: keep `state/watchdog.json` (last processed seq, open cases) so restarts don't double-file. Each verdict has a `caseId = keccak256(evidenceHash || agents)`.

### 7.6 Tachi contracts and adapter — `contracts/` + `packages/tachi`

**Network facts (from Tachi docs):** Signet RPC `https://rpc-signet.tachibtc.com`. The EVM runs **Cancun** rules (set `evm_version = "cancun"`, since Solidity ≥0.8.30 defaults to Prague, which Tachi doesn't run). Chain ID `0x54434849` ("TCHI"). **Max 1,000,000 gas per tx**, so keep each contract small and deploy them separately. Gas is paid in sats from VTXOs (gasPrice in millisats; 1,000 gas = 1 sat). **No native BTC inside contracts yet**, so all balances are ERC-20s. A failed tx is still applied and charged, and it uses a nonce. Explorer: `https://signet.tachibtcscan.com/tx/<hash>`. `evmCall` (free read/simulate) is rate-limited (~60/min per IP), so cache reads.

#### 7.6.1 `CWBond.sol`
Minimal ERC-20 ("CartelWatch Bond", `CWB`, 18 decimals). Owner can `mint`. Standard `transfer`, `approve`, `transferFrom`, plus events. Hand-written or minimal OpenZeppelin, **but check the deploy gas < 1M** (simulate first).

#### 7.6.2 `CartelCourt.sol` (Solidity ^0.8.24, cancun)
State:
```solidity
enum Status { None, Active, Probation, Suspended }
struct Market { address watchdog; uint16 maxSlashBps; uint16 autoApproveBps; uint64 cooldownBlocks; bool exists; }
struct License { Status status; uint256 bond; bytes32 ensNode; uint64 lastVerdictBlock; }
struct Case { bytes32 marketId; address agent; Status verdict; uint16 slashBps; bytes32 evidenceHash;
              uint64 tapeFromSeq; uint64 tapeToSeq; bool pending; bool executed; }
IERC20 public immutable bond; address public guardian; address public compensationPool;
mapping(bytes32 => Market) public markets;
mapping(bytes32 => mapping(address => License)) public licenses;
mapping(bytes32 => Case) public cases;   // caseId => Case
```
Functions:
- `registerMarket(bytes32 marketId, address watchdog, uint16 maxSlashBps, uint16 autoApproveBps, uint64 cooldownBlocks)`, onlyGuardian.
- `issueLicense(bytes32 marketId, address agent, bytes32 ensNode, uint256 bondAmount)`, onlyGuardian. Pulls `bondAmount` CWB from the guardian (`transferFrom`) and sets the status to Active.
- `fileVerdict(bytes32 marketId, address agent, uint8 verdict, uint16 slashBps, bytes32 evidenceHash, uint64 tapeFromSeq, uint64 tapeToSeq) returns (bytes32 caseId)`, **onlyWatchdog(marketId)**. Checks (custom errors):
  - `NotWatchdog()` if caller ≠ market watchdog
  - `UnknownMarket()`, `NotLicensed()` (status None), `AlreadySuspended()`
  - `NoEvidence()` if evidenceHash == 0
  - `SlashExceedsCap(slashBps, maxSlashBps)` if slashBps > maxSlashBps
  - `CooldownActive()` if within cooldown since the last verdict
  - **Check order (matters for the rejected-action demo):** `NotWatchdog` → `UnknownMarket` → `NoEvidence` → `SlashExceedsCap` → `NotLicensed` → `AlreadySuspended` → `CooldownActive`. That way `demo:rejected` hits `SlashExceedsCap` even after the agents are already suspended.
  - Effects: create the case and **set the license status to the verdict immediately** (Suspended or Probation). Trading stops at once, which protects buyers. The **money** is handled separately: if `slashBps ≤ autoApproveBps`, slash `bond * slashBps / 10000` to `compensationPool` now (`executed = true`). Otherwise `pending = true` and the slash waits for the guardian. Principle: *freeze now, fine later with human approval.*
- `approveCase(bytes32 caseId)` / `rejectCase(bytes32 caseId)`, onlyGuardian (the **human approval for large moves** path).
- `reinstate(bytes32 marketId, address agent)`, onlyGuardian.
- Views: `statusOf(marketId, agent)`, `bondOf(...)`, `getCase(caseId)`.
- Events: `MarketRegistered`, `LicenseIssued`, `VerdictFiled(caseId, marketId, agent, verdict, slashBps, evidenceHash, tapeFromSeq, tapeToSeq, pending)`, `CaseApproved`, `CaseRejected`, `Slashed(agent, amount)`, `Reinstated`.

`marketId = keccak256(bytes(ENS_ROOT_NAME))`. `ensNode = namehash(agentName)`.

Tests (Foundry, `forge test`, evm_version cancun): every revert path; auto vs pending; slash math; cooldown; only-guardian functions.

#### 7.6.3 Tachi adapter (`packages/tachi`)
Use `@tachibtc/tachi-sdk-ts` exactly as in the Tachi EVM guide (`docs.tachibtc.com/evm`):
- Signer: BIP-340 Schnorr via `@noble/curves` (`schnorr.sign(sigHash, privKey)`); `pubKey` = x-only hex.
- `spendable()` → unspent, unlocked VTXOs from `getAddressVtxos(pubKey)`.
- `sendEvm({initCode} | {to, data})`: simulate with `evmCall` → `gasLimit = ceil(gas_used × 1.2)` → `buildDeployTx`/`buildCallTx` with inputs = all spendable VTXOs and outputs = change (`total − maxGasFeeSats`) → `signEVMTx` → `sendEvmTx` (check `result.code === 0`) → poll `getEvmReceipt` until found → **check `receipt.status === 1`**. Return `{hash, receipt, link}`.
- **Serialise all txs per key with a mutex.** Each tx spends all the VTXOs and the refund/change VTXO only appears after the block, so wait for the receipt and then re-read `spendable()` before the next tx.
- Encode calldata with viem (`encodeFunctionData`, `encodeDeployData`); compile contracts with Foundry (`out/*.json`).
- `read(contract, fn, args)` via `evmCall` (free) with a 10 s cache.

#### 7.6.4 Scripts
- `pnpm tachi:keyinfo`: prints guardian/watchdog x-only pubkeys and EVM addresses, plus VTXO balances.
- `pnpm tachi:deploy`: deploys CWBond, then CartelCourt(bond, guardian, compensationPool = guardian). Mints bonds, `registerMarket(marketId, watchdogEvm, 5000, 1000, 2)`, approves and `issueLicense` for each seller (bond 1000 CWB each). Writes addresses to `deployments/tachi-signet.json` **and** to ENS root records (§7.7.4).
- `pnpm demo:rejected`: (a) watchdog calls `fileVerdict` with slashBps 9000, which reverts `SlashExceedsCap`; (b) guardian key calls `fileVerdict`, which reverts `NotWatchdog`. Prints explorer links for both (failed txs still appear on the explorer).
- `pnpm demo:approve <caseId>`: guardian approves a pending case (the allowed path for a large slash).

### 7.7 ENS module (ENSv2 on Sepolia) — `packages/ens`

**Facts (ENS docs):** ENSv2 is live on **Sepolia** for testing. viem resolves through the Universal Resolver with no address config: just use `chain: sepolia`. ENSv2 uses per-account **Permissioned Resolvers**. Record setters take the **DNS-encoded name** (`toHex(packetToBytes(name))` from `viem/ens`), not a namehash. Permissions use **Enhanced Access Control (EAC)**.

Relevant Sepolia ENSv2 addresses (from docs.ens.domains/learn/deployments; **VERIFY** before use because the beta may redeploy):
- `VerifiableFactory` `0xda70306c98e97ece36f997a21368e53298572991`
- `PermissionedResolverImpl` `0x115eb53f0c60696633855f90b138178fb40b2b2c`
- `UserRegistryImpl` `0x9bd8a88719068d09ecee662f36c0e3856708366a`
- `ETHRegistry` `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`
- `ETHRegistrar` `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3`
- `MockUSDC` (freely mintable, accepted for registration) `0x240b0316df57887dbbe58b586508b19e633a14aa`

Keep these in `packages/ens/addresses.sepolia.json`. They are protocol constants, not app values.

#### 7.7.1 Name layout
```
ROOT.eth                        (operator-owned; e.g. cartelwatch.eth — chosen by the human)
├── atlas.ROOT.eth              seller license
├── borealis.ROOT.eth           seller license
├── cobalt.ROOT.eth             seller license
├── sheriff.ROOT.eth            the watchdog
└── delta.ROOT.eth              spare seller, pre-provisioned, activated on regrowth (§7.7.5)
```
Subnames are **owned by the operator**: the license is issued *by the market* and points *to* the agent. Every name uses the operator's single Permissioned Resolver.

#### 7.7.2 Creating names (preferred path: the ENS agent-native CLI → calldata → broadcast with viem)
The experimental ENS CLI (`github.com/ensdomains/ens-cli`) outputs unsigned calldata `{to,data,value}` for writes and targets the Sepolia contracts-v2 deployment. Run it via `npx "https://pkg.pr.new/ensdomains/ens-cli/@ensdomains/cli@main" ...` (pin to a commit hash once it works). Commands (`--chain sepolia --json`):
1. Root registration: the **human does this once in the ENS App Beta on Sepolia** (easiest; pay with MockUSDC). Alternative: `ens register commit` / wait 60 s / `ens register reveal` (ERC-20 approval needed).
2. `ens resolver deploy <operatorAddr> --chain sepolia --json` deploys the operator's Permissioned Resolver; then `ens resolver set ROOT.eth --resolver <addr> --chain sepolia`.
3. `ens subregistry deploy ROOT.eth --deployer <operatorAddr> --chain sepolia --json` + `ens subregistry set ROOT.eth --registry <addr> --chain sepolia`.
4. For each label: `ens subname create <label>.ROOT.eth --owner <operatorAddr> --resolver <resolverAddr> --chain sepolia`.
5. Records: `ens set address`, `ens set text`, or `ens set batch <name> --data '<json>'`.

`scripts/ens-setup.ts` wraps these: run the CLI → parse JSON calldata → `walletClient.sendTransaction` → wait for receipt → log the Etherscan link. Make it **idempotent** (skip a step if the resolver, subregistry or subname already exists; check with viem reads).

**Fallback (if the subregistry path fails): wildcard resolver records.** Per ENS docs ("Subnames as resolver records"), set the Permissioned Resolver on `ROOT.eth` and write records directly for `atlas.ROOT.eth` etc. The Universal Resolver finds the parent's resolver via ENSIP-10 wildcard. Names resolve, but they are not ERC-1155 tokens. Document it in the README if used.

Direct-contract path (if the CLI is broken): use `VerifiableFactory.deployProxy(implementation, salt, initData)` with `PermissionedResolverImpl` / `UserRegistryImpl` (salt schemes and `initialize(...)` signatures are on docs.ens.domains/ensv2/verifiable-factory), then `register(label, owner, registry, resolver, roleBitmap, expiry)` on the subregistry (caller needs `ROLE_REGISTRAR`). Read `https://docs.ens.domains/llms-full.txt` for full ABIs before coding this path.

#### 7.7.3 Delegating the regulator's power with EAC (centrepiece for the ENS judges)
The watchdog must be able to edit **only** `cartelwatch.license` and `cartelwatch.case`, and nothing else (no addresses, no endpoints, no context).
- On the operator's Permissioned Resolver, call `grantSetterRoles(setter, sheriffEvmAddress)` **once per key**, where `setter` = ABI-encoded calldata of `setText(<any name>, "<key>", "")`. Only the selector and the key matter. The resolver derives the EAC resource as `keccak256(bytes(key))` with role `ROLE_SET_TEXT = 1 << 4`.
- Caveat (document it): a key-scoped grant applies to **every name served by that resolver**, which is exactly what a market regulator should have.
- Revoke: `revokeRoles(resource, ROLE_SET_TEXT, account)`. **VERIFY** the exact signature/param order against the verified contract or the ENS docs.
- **Demo proof:** `pnpm ens:prove-scope` makes the watchdog try `setText(atlas, "cartelwatch.license", ...)`, which **succeeds**, and `setAddress(atlas, 60, ...)` or `setText(atlas, "agent-context", ...)`, which **reverts**. Show both in the video and the README.

Minimal ABI fragments to start from (**VERIFY** against the deployed implementation's verified source on Sepolia Etherscan or the contracts-v2 repo):
```
function setText(bytes name, string key, string value)
function setAddress(bytes name, uint256 coinType, bytes addressBytes)
function grantSetterRoles(bytes setter, address account)
function revokeRoles(uint256 resource, uint256 roleBitmap, address account)
```

#### 7.7.4 Records (the control plane)
**Root `ROOT.eth`:**
| Key | Value |
|---|---|
| `agent-context` | Markdown: what this market is, its rules, how licensing works |
| `agent-endpoint[web]` | Dashboard URL |
| `cartelwatch.members` | `atlas,borealis,cobalt` (comma-separated labels of licensed sellers) |
| `cartelwatch.watchdog` | `sheriff` |
| `cartelwatch.hedera.tape` | HCS TAPE topic ID, e.g. `0.0.123456` |
| `cartelwatch.hedera.audit` | HCS AUDIT topic ID |
| `cartelwatch.hedera.token` | GPUH token ID |
| `cartelwatch.tachi.court` | `tachi-signet:0x…` CartelCourt address |
| `cartelwatch.tachi.bond` | `tachi-signet:0x…` CWBond address |
| `cartelwatch.params` | JSON of market params (a, a0, mu, c, M, pMin, pMax, HBAR_PER_PRICE_UNIT) |

**Each agent `label.ROOT.eth`:**
| Key | Value |
|---|---|
| `addr` (coinType 60) | Agent EVM address |
| `agent-context` | ENSIP-26: what the agent does (seller of GPUH / regulator), its model, its rules |
| `agent-endpoint[web]` | `https://<dashboard>/agents/<label>` |
| `agent-endpoint[mcp]` | (P2) MCP endpoint if exposed |
| `hedera.account` | `0.0.x` |
| `cartelwatch.role` | `seller` or `watchdog` |
| `cartelwatch.license` | `active` / `probation` / `suspended` / `standby` (**sheriff-writable**; the operator also writes it during regrowth) |
| `cartelwatch.case` | URL of the latest Tachi verdict tx (**sheriff-writable**) |
| `agent-registration[<registry>][<id>]` | (P2) ENSIP-25 link if registered in ERC-8004 |

`ens-config.ts` loads **everything** from these records at startup (and refreshes every round for licenses). The only env needed by consumers is `ENS_ROOT_NAME` (+ RPC URLs). The dashboard's `/resolve` page lets anyone type any name to show it isn't hard-coded.

#### 7.7.5 Pruning and regrowth (matches the ENS brief, and the market needs it)
In the headline scenario all three incumbents collude, so after the suspension **no licensed seller would be left**. So:
- **P0 (cheap):** `delta` is **pre-provisioned during setup** (key, Hedera account with GPUH, `delta.ROOT.eth` with records, `cartelwatch.license = standby`) but **not** listed in `cartelwatch.members`. On a `suspend` verdict, the market operator (not the watchdog) watches AUDIT and runs **regrowth**: it removes suspended labels from `cartelwatch.members`, adds `delta`, and sets `delta`'s license to `active`. Buyers pick this up from ENS in the next round. Script: `pnpm ens:regrow` (also triggered automatically by the market process when it sees an `enforcement` message).
- **P1:** also `issueLicense` for `delta` on the Tachi court, and the `/fleet` page showing the tree with suspended, pruned and regrown branches.
- Suspended names are **kept** (with their records) as public history. Pruning means removal from the members list, not deletion.

### 7.8 x402 cost oracle (P1) — `apps/oracle`
An x402-gated HTTP endpoint `GET /benchmark/gpuh` that returns `{c, updatedAt, source}`, the marginal-cost benchmark the watchdog needs for Δ. The watchdog **pays for it via x402 on Hedera testnet** (extra points: "pays for its own data via x402"). It refreshes every 6 rounds.
- Packages: `@x402/hedera` (exact scheme for `hedera:testnet`), `@x402/core`, `@x402/fetch` (client), and `@x402/express` (server) if compatible. **VERIFY** the APIs from the `@x402/hedera` README and the x402 repo `typescript/packages/mechanisms/hedera` and `specs/schemes/exact/scheme_exact_hedera.md`.
- Facilitator (env `X402_FACILITATOR_URL`): the official `https://x402.org/facilitator` (advertises `hedera:testnet`), or Blocky402 / Ax402 testnet (`https://testnet.facilitator.ax402.io`) per docs.hedera.com/solutions/ai/x402/facilitators.
- Asset: HBAR (`0.0.0`). Blocky402 notes HBAR is not a default asset, so the client must opt in via spend controls. Set a **per-payment cap** (guardrail): `maxAmountPerPayment` ≈ 0.01 HBAR.
- Log every payment to AUDIT (`x402_payment` with tx ID) so the watchdog's data spend is auditable.
- If x402 is not working by the cutoff, the watchdog reads `c` from `cartelwatch.params` and the README says so.

### 7.9 Web dashboard (live demo) — `apps/web`
Next.js (App Router) + Tailwind + Recharts. Deployed on **Vercel** with a public URL (**required by ENS**). Read-only. Data comes from the mirror node (client-side polling every 3 s), ENS via viem on Sepolia (server route, 15 s cache), and Tachi via `evmCall` reads (server route, cached).

Pages:
1. `/`: **Market Live.** Current round, a price chart per seller with horizontal **pN** and **pM** bands, a Δ gauge, a suspicion score sparkline, probe status, a live event feed merging TAPE and AUDIT, and the latest trades with HashScan links.
2. `/agents/[label]`: **Agent profile**, resolved live from ENS: address, Hedera account, license badge, all records, the Tachi license status and bond (from the court), and recent quotes.
3. `/fleet`: the ENS subtree as a tree with license colours, showing pruned and regrown branches.
4. `/cases` and `/cases/[caseId]`: the verdict, LLM summary, key evidence, metrics table, probe chart (pre/during/post), and links (Tachi tx, ENS txs, HCS seq range). A **"Verify independently"** button fetches the TAPE range from the mirror node, recomputes the screens with `packages/shared/metrics.ts`, rebuilds the canonical evidence, hashes it, and compares against `evidenceHash` read from CartelCourt on Tachi, showing ✅ or ❌.
5. `/resolve`: a text box for any ENS name, showing all known keys plus the address. Proves nothing is hard-coded.
6. `/about`: architecture diagram, how it works, research references, and the guardrails list.

Env for web: `NEXT_PUBLIC_ENS_ROOT_NAME`, `SEPOLIA_RPC_URL` (server), `TACHI_RPC_URL`. Everything else comes from ENS.

Design: dark, clean, "financial terminal". The Δ gauge goes green → amber → red. Suspended agents show a red "LICENSE SUSPENDED" badge.

---

## 8. Data schemas

All HCS messages are compact JSON with `v: 1`. Keep each under 1 KB where possible (chunk if not). `agent` is the full ENS name.

### 8.1 TAPE topic
```jsonc
{"v":1,"t":"round_open","r":7,"market":"cartelwatch.eth","members":["atlas","borealis","cobalt"],"ts":1765000000}
{"v":1,"t":"quote","r":7,"agent":"atlas.cartelwatch.eth","p":1.842,"note":"holding price; demand stable","probe":false}
{"v":1,"t":"trades","r":7,"fills":[{"seller":"atlas.cartelwatch.eth","buyer":"buyer-a","q":17,"p":1.842,"tinybars":3131400,"tx":"0.0.5xxxx@1765000012.123456789"}]}
{"v":1,"t":"round_close","r":7,"n":3,"eligible":["atlas","borealis","cobalt"],"q":{"atlas":34,"borealis":31,"cobalt":29},"share":{"atlas":0.3401,"borealis":0.3122,"cobalt":0.2898}}
```
Trust rule: a `quote` is valid only if `payer_account_id` equals the `hedera.account` record of `agent` in ENS.

### 8.2 AUDIT topic
```jsonc
{"v":1,"t":"screen","r":11,"w":5,"delta":0.937,"cv":0.0042,"corr":0.974,"supra":0.805,"suspicion":0.922,"streak":3}
{"v":1,"t":"probe_start","r":10,"price":1.40,"rounds":3,"maxUnits":40,"reason":"Δ>0.7 for 3 windows with lockstep pricing"}
{"v":1,"t":"probe_tick","r":11,"price":1.40,"sold":38,"txs":["0.0.x@..."]}
{"v":1,"t":"probe_end","r":12,"pre":1.86,"during":1.21,"duringMin":1.18,"post":1.83,"punished":true,"reverted":true}
{"v":1,"t":"x402_payment","r":6,"endpoint":"/benchmark/gpuh","amountTinybars":100000,"tx":"0.0.x@..."}
{"v":1,"t":"evidence","hash":"0xabc…","part":1,"total":2,"data":"<base64 chunk of canonical JSON>"}
{"v":1,"t":"verdict","caseId":"0x…","agents":["atlas.cartelwatch.eth","borealis.cartelwatch.eth","cobalt.cartelwatch.eth"],"verdict":"suspend","slashBps":2500,"evidenceHash":"0xabc…","tape":{"topic":"0.0.123","fromSeq":12,"toSeq":88},"summary":"…","llmFallback":false}
{"v":1,"t":"enforcement","caseId":"0x…","tachi":[{"agent":"atlas…","tx":"0x…","pending":false}],"ens":[{"name":"atlas…","tx":"0x…"}]}
```

### 8.3 Evidence bundle (canonical JSON → `evidenceHash`)
```jsonc
{
  "schema": "cartelwatch.evidence.v1",
  "market": "cartelwatch.eth",
  "params": { "a":2, "a0":0, "mu":0.25, "c":1, "M":100, "pMin":1, "pMax":2.5 },
  "benchmarks": { "n":3, "pN":…, "pM":…, "piN":…, "piM":… },
  "tape": { "topic":"0.0.123", "fromSeq":12, "toSeq":88, "rounds":[1,2,…,14] },
  "screens": [ /* ScreenResult per round, 6-decimal rounding */ ],
  "probe": { "start":10, "end":12, "pre":…, "during":…, "duringMin":…, "post":…, "punished":true, "reverted":true },
  "perSeller": [ { "agent":"atlas…", "meanPrice":…, "supra":…, "avgCorr":…, "punished":true, "reverted":true } ],
  "decision": { "policyVersion":"1", "verdict":"suspend", "agents":[…], "slashBps":2500 }
}
```
**Exclude** the LLM's free-text summary from the hashed bundle (it is non-deterministic) and publish it separately in the `verdict` message. The Verify page must reproduce this object exactly from the tape plus params and decision.

### 8.4 Contract events
See §7.6.2. The web app decodes them with viem `decodeEventLog` using the Foundry ABI.

---

## 9. Configuration and environment variables

`.env` (root; never commit) and `.env.example` (commit):
```bash
# --- Hedera testnet ---
HEDERA_NETWORK=testnet
HEDERA_OPERATOR_ID=0.0.xxxxx
HEDERA_OPERATOR_KEY=302e...            # from portal.hedera.com (ECDSA or ED25519)
HEDERA_MIRROR_URL=https://testnet.mirrornode.hedera.com

# --- ENS / Sepolia ---
ENS_ROOT_NAME=cartelwatch.eth          # the ONLY app-level name that is configured
SEPOLIA_RPC_URL=https://...            # Alchemy/Infura/public
ENS_OPERATOR_PRIVATE_KEY=0x...         # owns ENS_ROOT_NAME, has Sepolia ETH

# --- Tachi signet ---
TACHI_RPC_URL=https://rpc-signet.tachibtc.com
TACHI_GUARDIAN_PRIVATE_KEY=<hex>       # funded with VTXOs (sats) — deployer + guardian
TACHI_WATCHDOG_PRIVATE_KEY=<hex>       # funded with VTXOs — calls fileVerdict (may equal sheriff key)

# --- LLM ---
ANTHROPIC_API_KEY=sk-ant-...
SELLER_MODEL=claude-haiku-5-5
WATCHDOG_MODEL=claude-sonnet-5-5

# --- x402 (P1) ---
X402_FACILITATOR_URL=https://x402.org/facilitator
ORACLE_URL=http://localhost:4021
ORACLE_PAYTO_ACCOUNT=0.0.xxxxx

# --- runtime ---
ROUND_INTERVAL_MS=15000
HISTORY_N=10
WINDOW_W=5
```
Agent keys live in `.keys/agents.json` (generated). For Hedera, the agent ECDSA key is used. For Tachi, the watchdog's Tachi key **may be the same secp256k1 key as `sheriff`** (recommended for unified identity). If it is funded separately, document that.

Web (Vercel): `NEXT_PUBLIC_ENS_ROOT_NAME`, `SEPOLIA_RPC_URL`, `TACHI_RPC_URL`, `NEXT_PUBLIC_MIRROR_URL`.

---

## 10. One-time setup the human must do (prerequisites)

Claude Code: print this as a checklist at the start, and generate keys first so the human can fund them while you build.

1. **Anthropic API key.**
2. **Hedera testnet operator:** create an account at `portal.hedera.com` and fund it from the faucet (≥ 300 testnet HBAR). Copy the account ID and private key into `.env`.
3. **Sepolia wallet** (MetaMask or similar) with **≥ 0.3 Sepolia ETH** (faucets). Register **`ENS_ROOT_NAME`** (e.g. `cartelwatch.eth`, or any available name) using the **ENS App Beta on Sepolia** (ENSv2; pays in MockUSDC, which is mintable). Put its private key in `ENS_OPERATOR_PRIVATE_KEY`.
4. **Fund the watchdog's EVM address on Sepolia** with ~0.03 ETH. It pays gas for its own `setText` calls. The address is printed by `pnpm keys`.
5. **Tachi signet sats:**
   - Install the **TAURUS Vault** Chrome extension, create a signet wallet, then claim sats at `faucet.tachibtc.com/signet` (max 0.005 BTC/day; requires an X post) and deposit them into the vault at `vault.tachibtc.com` so they become VTXOs.
   - Send ~20,000 sats each to the **guardian** and **watchdog** Tachi x-only pubkeys printed by `pnpm tachi:keyinfo` (or use the Tachi MCP "pay … sats to <pubkey>" flow with Taurus approval).
   - Alternative: use the Taurus wallet's own key. Per the Tachi docs, if the key comes from a `tb1p…` wallet, sign with the **tweaked BIP-86 output private key**.
   - Stuck? Ask in the Tachi Telegram (`t.me/+hyoDQk1mUxxjMTgy`). Do this **early**.
6. **Vercel account** for the live dashboard. **GitHub repo** (public).

Budget: Tachi deploys ≈ 150–700 sats each and calls ≈ 50–150 sats each, so 20k sats per key is plenty.

---

## 11. Repository layout and scripts

```
cartel-watch/
├─ SPEC.md                      ← this file
├─ README.md                    ← judge-facing (see §14)
├─ SECURITY.md                  ← Tachi-required security note
├─ .env.example
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json
├─ packages/
│  ├─ shared/      econ.ts metrics.ts canonical.ts schemas.ts mirror.ts config.ts links.ts (+ tests)
│  ├─ hedera/      client.ts accounts.ts token.ts topics.ts trade.ts
│  ├─ ens/         addresses.sepolia.json client.ts records.ts eac.ts cli.ts ens-config.ts
│  └─ tachi/       client.ts signer.ts send.ts court.ts abi/
├─ apps/
│  ├─ market/      round-engine.ts sellers/ (llm-seller.ts scripted-seller.ts prompts.ts) buyers.ts main.ts
│  ├─ watchdog/    loop.ts screens.ts probe.ts llm.ts policy.ts enforce.ts evidence.ts state.ts main.ts
│  ├─ oracle/      server.ts (x402, P1)
│  └─ web/         Next.js app (pages in §7.9)
├─ contracts/      foundry.toml (evm_version="cancun") src/CWBond.sol src/CartelCourt.sol test/*.t.sol
├─ scripts/        keys.ts hedera-setup.ts ens-setup.ts ens-prove-scope.ts tachi-keyinfo.ts tachi-deploy.ts
│                  demo-rejected.ts demo-approve.ts ens-regrow.ts doctor.ts
├─ deployments/    hedera-testnet.json tachi-signet.json ens-sepolia.json   (written by scripts)
└─ .keys/          agents.json  (gitignored)
```

`package.json` scripts (root):
| Script | Does |
|---|---|
| `pnpm keys` | Generate agent keys, print addresses/pubkeys to fund |
| `pnpm doctor` | Check every prerequisite: env, balances (HBAR, Sepolia ETH, Tachi VTXOs), RPCs reachable, ENS root owned. Print ✅/❌ with fix hints |
| `pnpm hedera:setup` | Create agent accounts, GPUH token, distribute inventory, create TAPE and AUDIT topics |
| `pnpm tachi:keyinfo` / `pnpm tachi:deploy` | See §7.6.4 |
| `pnpm ens:setup` | Resolver, subregistry, subnames, all records, EAC grants. Writes the control-plane records |
| `pnpm ens:prove-scope` | Allowed vs rejected record edits by the watchdog |
| `pnpm ens:regrow` | Remove suspended sellers from `cartelwatch.members`, activate `delta` (normally automatic) |
| `pnpm market:run --scenario scripted-cartel --rounds 24` | Run the market |
| `pnpm watchdog:run` | Run the regulator |
| `pnpm oracle:run` | x402 cost oracle (P1) |
| `pnpm demo:rejected` / `pnpm demo:approve <caseId>` | Tachi guardrail demos |
| `pnpm demo:all` | Orchestrates a full demo run (oracle + watchdog + market) with clear console narration |
| `pnpm test` | Unit tests (econ, metrics, canonical hash, policy) + `forge test` |
| `pnpm web:dev` | Dashboard locally |

---

## 12. Build plan: phases, priorities, acceptance criteria, time budget

Priorities: **P0** = needed to qualify for all three tracks, **P1** = extra points or strong polish, **P2** = only if time remains. Work strictly in phase order. **Commit after every phase.** Times assume ~24 build hours remain.

### Phase 0: Scaffold, keys, doctor (≈1 h) [P0]
- Monorepo, TS config, lint, `.env.example`, `pnpm keys`, `pnpm doctor`.
- **Accept:** `pnpm keys` prints all agent identities, and `pnpm doctor` gives actionable output.
- Tell the human to start the §10 funding steps **now**. They run in parallel.

### Phase 1: Economics and metrics core (≈1.5 h) [P0]
- `econ.ts`, `metrics.ts`, `canonical.ts`, `schemas.ts` with unit tests.
- **Accept:** tests pass. Nash/monopoly sanity check (n=2: pN≈1.47, pM≈1.92); Δ(pN)≈0, Δ(pM)≈1; the probe signature is detected on a synthetic cartel series and not on a competitive series.

### Phase 2: Hedera market (≈3 h) [P0]
- `hedera:setup`, round engine, scripted sellers, buyers (ENS gating stubbed to "all active" until Phase 5, behind an interface), atomic trades, TAPE messages from each agent's own account.
- **Accept:** `pnpm market:run --scenario scripted-cartel --rounds 6` produces 6 rounds on HCS. Trades are visible on HashScan; the mirror node shows quotes with the correct payer accounts.

### Phase 3: Watchdog: screens, probe, policy, LLM (≈4 h) [P0]
- Mirror-node loop, screens to AUDIT, probe (real trades), LLM `decideProbe` + `judge`, policy, evidence bundle, AUDIT verdict. Enforcement adapters are stubbed (log only) until Phases 4–5.
- LLM sellers (`competitive`, `llm-tacit`) added.
- **Accept:** a scripted-cartel run → probe launched → `retaliationSignature=true` → verdict `suspend` for the cartel members. A competitive run → no suspension (≤ `monitor`). Both are visible on AUDIT.

### Phase 4: Tachi court (≈3 h) [P0]
- Foundry contracts + tests, adapter, `tachi:deploy`, `fileVerdict` wired into `enforce`, `demo:rejected`, `demo:approve`.
- **Accept:** contracts deployed on signet with explorer links. A suspension verdict tx succeeds (license Suspended at once, slash pending), the guardian approves it (slash executed), and two rejected txs show up (cap exceeded, not watchdog). Links are saved to `deployments/tachi-signet.json`.

### Phase 5: ENS control plane (≈3 h) [P0]
- `ens:setup` (CLI path, with wildcard fallback), all records, EAC key-scoped grants to sheriff, `ens-config.ts` discovery, buyers' license gating live, watchdog `setText` enforcement, `ens:prove-scope`.
- **Accept:** all agent names (including `delta`) resolve on Sepolia via viem. The market and watchdog start with only `ENS_ROOT_NAME`. After a verdict, the seller's `cartelwatch.license` reads `suspended`, buyers stop trading with it next round, and regrowth activates `delta`. The scope proof shows allowed and rejected edits.

### Phase 6: Dashboard + deploy (≈3 h) [P0]
- Pages from §7.9 (`/`, `/agents/[label]`, `/cases/[id]` with Verify, `/resolve`). Deploy to Vercel.
- **Accept:** the public URL shows live data from a real run. Verify returns ✅ for the case hash on Tachi.

### Phase 7: Docs + demo (≈2 h) [P0]
- README (§14), SECURITY.md, architecture image, demo video (§15), submission.
- **Accept:** every checkbox in §2 is ticked, with a link or screenshot for each.

### P1 (only after Phase 7 is in a submittable state)
- x402 cost oracle + watchdog payment (§7.8).
- Tachi `issueLicense` for `delta` + `/fleet` page (§7.7.5).
- An `llm-tacit` experiment run (24+ rounds), reported honestly in the README whatever the outcome.

### P2
- ENSIP-25 link + ERC-8004 registry entry for sheriff, or HCS-14 identity.
- ENSIP-31 payment preference record (requires an ERC-7930 encoding for Hedera; skip if no chain type exists).
- MCP endpoint for the watchdog ("ask the regulator about agent X") with `agent-endpoint[mcp]`.

**Hard rule:** if a P0 integration is blocked for more than 45 minutes, switch to its documented fallback (§16) and move on.

---

## 13. Testing and verification

- Unit (vitest): econ benchmarks, metrics on synthetic series, canonical JSON stability (key order, number rounding), evidence hash reproducibility, policy bounds (LLM proposals that exceed limits get clamped), zod rejection of malformed LLM output.
- Contracts (forge): all revert paths, slash math, pending/approve/reject, cooldown, only-guardian/only-watchdog.
- Integration (scripts): `pnpm doctor`; a 6-round smoke run; `ens:prove-scope`; `demo:rejected`.
- **End-to-end acceptance run** (record this for the video): `pnpm demo:all --scenario scripted-cartel --rounds 24`. Expected (matches the simulation in §6.2): probe ≈ rounds 12–14, verdict ≈ after round 17, buyers excluding the suspended sellers and buying from `delta`, a Tachi case, ENS records flipped, and Verify ✅ on the dashboard.
- Control run: `--scenario competitive --rounds 16` (LLM or `--deterministic`) must **not** launch a probe or suspend anyone. Screenshot it for the README (shows low false positives).
- Add a vitest **replay test**: feed the synthetic scripted-cartel and competitive price paths from §6.2 into `metrics.ts` + `policy.ts` (no chain, no LLM). Assert probe and suspend for the cartel, and clear for the competitive path.

---

## 14. README, security note and "what is mocked" (required by sponsors)

`README.md` must contain, in this order:
1. One-line pitch + 3-sentence summary + **live demo link** + video link.
2. **How it works** (architecture diagram from §3 rendered as an image, plus the round sequence).
3. **How the agent makes its decisions** (Hedera requirement): screens, the probe, the LLM judge, the policy bounds, with formulas.
4. **Sponsor sections:**
   - *Hedera:* services used (HTS token, atomic transfers, HCS TAPE/AUDIT, mirror node, x402 if done), the DeFi actions (probe trades), with HashScan links to example txs and topics.
   - *ENS:* name tree, records table, the EAC delegation and the scope proof, ENS as control plane (no hard-coded values), Sepolia Etherscan links, pruning/regrowth if done.
   - *Tachi:* contract addresses on signet, links to **successful txs** (deploy, license, verdict, approve) and the **rejected txs**, and the explanation of the verifiable-evidence design.
5. **What the agent does autonomously / where Tachi is used / what is mocked or off-chain** (Tachi requirement). Be honest:
   - Buyers are scripted demand (not LLMs). Sellers are run by us. The scripted-cartel scenario uses deterministic collusion so the demo is reproducible.
   - The marginal-cost oracle is ours (x402-paid if implemented, otherwise from ENS params).
   - Off-chain: LLM inference (Anthropic API), metric computation (but reproducible from public data), and the round engine.
   - Testnets only. GPUH and CWB are test tokens.
6. **Setup** (exact commands, §10 prerequisites, §11 scripts).
7. **Research references** (§18).
8. **Limitations and future work:** false positives/negatives, collusion via side channels, operator holds agent keys in the demo, a key-scoped ENS role applies resolver-wide, Tachi contracts can't hold native BTC yet (bonds are ERC-20).

`SECURITY.md` (Tachi-required, short):
- **Key custody:** all keys are testnet-only. Agent keys are generated locally into `.keys/` (gitignored). `.env` is never committed. Production would use HSM/MPC and per-agent custody.
- **Spending controls:** probe budget (rounds, units, price ≥ cost, frequency); x402 per-payment cap; CartelCourt `maxSlashBps`, `autoApproveBps` with guardian approval above it, cooldown; the watchdog's ENS power is limited to two text keys.
- **Trusted services:** Hedera mirror node, Anthropic API, Sepolia RPC, Tachi RPC, x402 facilitator, Vercel.
- **Known limitations:** LLM non-determinism (bounded by policy), detection can be gamed by sophisticated colluders, a single watchdog is a central point (future: multiple independent watchdogs plus appeals), the operator is also guardian in the demo.

---

## 15. Demo video script (≤ 5:00) and submission checklist

**0:00–0:25 Hook.** "LLM pricing agents form cartels without being told to; research shows even reading their reasoning won't catch it. We built the regulator."
**0:25–1:00 Setup.** Dashboard `/fleet` and `/resolve`: the ENS names on Sepolia, records, and "the only config is the ENS root name."
**1:00–2:00 Market runs.** Prices climb toward the monopoly band; Δ gauge turns red. Show HCS TAPE messages and a HashScan trade.
**2:00–2:50 The probe.** The watchdog's LLM decides to probe (show the AUDIT message and its reason). Sheriff sells GPUH (HashScan). Incumbents slash prices, then snap back: "that's the cartel's fingerprint."
**2:50–3:40 Verdict and enforcement.** Case page: LLM summary plus metrics. Tachi explorer: `fileVerdict` succeeded; the large slash pending, then guardian approval. ENS: `cartelwatch.license = suspended` (Etherscan tx). Next round: buyers skip the suspended sellers and prices fall.
**3:40–4:20 Guardrails.** `ens:prove-scope` (allowed vs reverted), `demo:rejected` (two reverted Tachi txs on the explorer). Press **Verify** and get ✅ (the hash recomputed from public HCS data matches Bitcoin).
**4:20–5:00 Close.** Control run shows no false suspension. Architecture slide. "Referees for the agent economy."

**Submission checklist**
- [ ] Public GitHub repo, README complete, SECURITY.md, `.env.example`, no secrets committed (`git log -p | grep -i "private"` sanity check).
- [ ] Live demo URL (Vercel) works in a fresh incognito window.
- [ ] Video ≤ 5 min (Hedera); shows the full flow (Tachi); shows the live demo (ENS).
- [ ] Tachi contract addresses plus successful and rejected tx links in the README.
- [ ] ENS names resolve on Sepolia; records visible.
- [ ] HashScan links for topics, the token and example trades.
- [ ] Select the three prizes on ETHGlobal: **Hedera – Smartest DeFi Agent**, **ENS – Best Integration of AI Agents with ENSv2**, **Tachi – Best Agentic App on Bitcoin**.
- [ ] Submitted before **Dec 6, 10:30 PM IST** (target 8:30 PM).

---

## 16. Risks, fallbacks and the cut list

| Risk | Fallback |
|---|---|
| ENS CLI breaks / subregistry flow fails | Wildcard resolver records on `ROOT.eth` (§7.7.2). Names still resolve. Document it. |
| EAC `grantSetterRoles` ABI mismatch | Read the verified source on Sepolia Etherscan or `llms-full.txt`. If still blocked after 45 min, grant root `ROLE_SET_TEXT` to sheriff (resolver-wide text), and state that key-scoping is the intended design. |
| Tachi funding delayed | Build and test the contracts with `forge` locally, keep the adapter ready, and ask in Tachi Telegram. Deploy as soon as sats arrive; don't block other phases. |
| Tachi tx flakiness (VTXO races) | Mutex per key, re-read spendable after each receipt, retry with a fresh VTXO set once. |
| LLM sellers don't collude in time (`llm-tacit`) | The headline demo uses `scripted-cartel`. Show `llm-tacit` results honestly as an experiment. |
| LLM API errors | Deterministic policy fallback with a templated summary (`llmFallback: true`). |
| Mirror-node lag | Poll every 2 s, wait for `round_close`, round interval ≥ 12 s. |
| HBAR running low | Scale is 0.01 HBAR per price unit; reduce `M` to 60. |
| x402 integration fights | Skip (P1). Read `c` from ENS params; say so in the README. |
| Time | Cut in this order: P2 → `llm-tacit` run → Tachi license for `delta` / `/fleet` → x402 → LLM sellers (keep scripted cartel + deterministic competitive; the watchdog stays LLM). **Never cut:** the probe, the Tachi verdict with allowed/rejected txs, ENS license gating + regrowth, the live dashboard, Verify. |

---

## 17. Out of scope

Mainnet deployments; real money; real external sellers; a production ENS registrar contract; MEV; cross-chain message proofs between Hedera/Sepolia/Tachi (the watchdog relays them and the evidence hash makes the relay verifiable after the fact); a mobile UI; authentication on the dashboard (read-only).

---

## 18. References

- ETHGlobal Agentic Markets prizes: https://ethglobal.com/events/agenticmarkets/prizes
- Fish, Gonczarowski, Shorrer, *Algorithmic Collusion by Large Language Models*: https://arxiv.org/abs/2404.00806
- Lee, Park, *Faithful yet Collusive: Why CoT Monitoring Cannot Detect Collusion in LLM Pricing Agents*: https://arxiv.org/abs/2609.18346
- *Mapping Human Anti-collusion Mechanisms to Multi-agent AI Systems*: https://arxiv.org/abs/2601.00360
- *Multi-Agent Risks from Advanced AI* (collusion section): https://arxiv.org/abs/2502.14143
- Calvano, Calzolari, Denicolò, Pastorello, *Artificial Intelligence, Algorithmic Pricing, and Collusion*, AER 2020
- Microsoft Research, *Magentic Marketplace* (agent-market failure modes): https://arxiv.org/abs/2510.25779
- Hedera docs: https://docs.hedera.com · x402 on Hedera: https://docs.hedera.com/solutions/ai/x402 · facilitators: https://docs.hedera.com/solutions/ai/x402/facilitators · Blocky402: https://blocky402.com
- ENSv2 docs: https://docs.ens.domains/ensv2/overview · Permissioned Resolver: https://docs.ens.domains/ensv2/permissioned-resolver · EAC: https://docs.ens.domains/ensv2/enhanced-access-control · Verifiable Factory: https://docs.ens.domains/ensv2/verifiable-factory · Subnames: https://docs.ens.domains/ensv2/subnames · Deployments: https://docs.ens.domains/learn/deployments · ENSIP-25: https://docs.ens.domains/ensip/25 · ENSIP-26: https://docs.ens.domains/ensip/26 · ENSIP-31: https://docs.ens.domains/ensip/31 · ENS CLI: https://github.com/ensdomains/ens-cli · LLM docs: https://docs.ens.domains/llms-full.txt
- Tachi docs (EVM): https://docs.tachibtc.com/evm · SDK: https://github.com/tachibtc/tachi-sdk-ts · Remix: https://remix.tachibtc.com · MCP: https://mcp-signet.tachibtc.com · Faucet: https://faucet.tachibtc.com/signet · Explorer: https://signet.tachibtcscan.com · Vault: https://vault.tachibtc.com
