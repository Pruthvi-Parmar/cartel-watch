# Security

Cartel Watch is a hackathon prototype. **Testnets only. Do not use with real funds.**

## Current state
- Contracts (`CartelCourt`, `CWBond`) are unaudited and not deployed to any public network. The demo deploys them to a throwaway local anvil chain using anvil's public dev accounts.
- No private keys, API keys or `.env` files are committed. `.env` and `.keys/` are gitignored; see `.env.example` for the shape.

## Trust model (as designed)
- **Guardian** (a human-controlled key) registers markets, issues licenses, approves or rejects large slashes, and can reinstate agents. A compromised guardian can do all of these.
- **Watchdog** (the AI agent's key) can only file verdicts for its own market, bounded on-chain by:
  - a required non-zero evidence hash,
  - a per-market slash cap (`maxSlashBps`),
  - a per-agent cooldown between verdicts,
  - an auto-approve ceiling: any slash above `autoApproveBps` waits for the guardian.
- A wrong verdict freezes trading immediately, but money above the auto-approve ceiling only moves with human approval. The guardian can reinstate.
- "LLM proposes, policy disposes": the LLM output is meant to pass an off-chain policy layer before any on-chain call (planned, see `docs/SPEC.md` §7.5.5).

## Reporting
Open a GitHub issue for anything you find.
