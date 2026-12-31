# S01: mainnet, a first read-only look (Dec 30, 2026, 23:47 CST; Dec 31 05:47 UTC)

**Question.** Are there OpenZeppelin smart accounts on Stellar mainnet, how many, and what do their agent rules allow?
Public endpoints only: no keys, nothing sent.

**What we did.**
1. `scripts/census-discover.ts` against mainnet's public history archive
   (`ARCHIVE_URL=https://history.stellar.org/prd/core-live/core_live_001`, 4.85 GB of gzipped buckets at checkpoint
   ledger 66,280,383) and the public RPC `https://mainnet.sorobanrpc.com` for the last 7 days of `context_rule_added`
   events. An account is a contract whose code exports both `__check_auth` and `get_context_rule`, as on testnet.
2. `scripts/census-grade.ts` with `REPORT_DIR=report/mainnet/`: every rule of every live account, read from storage.
3. The same script's fork pass on every eligible rule (not a sample): live state forked locally, the rule's signers
   swapped for throwaway keys. Two switches make the fork work on mainnet state without touching mainnet:
   `AGENTGRADE_NETWORK_ID` (the network id the throwaway keys sign for, only inside the fork) and
   `AGENTGRADE_VERIFIER=local` (the fork installs this repo's Ed25519 verifier from `wasm/`, which mainnet doesn't
   have). `XLM_SAC` names mainnet's native token contract for rules not scoped to one token.

```sh
ARCHIVE_URL=https://history.stellar.org/prd/core-live/core_live_001 RPC_URL=https://mainnet.sorobanrpc.com REPORT_DIR=$PWD/report/mainnet/ node scripts/census-discover.ts
AGENTGRADE_VERIFIER=local AGENTGRADE_NETWORK_ID=7ac33997544e3175d266bd022439b22cdb16508c01163f26e5cb2a3e1045a979 XLM_SAC=CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA RPC_URL=https://mainnet.sorobanrpc.com REPORT_DIR=$PWD/report/mainnet/ node scripts/census-grade.ts --sample 200 --workers 3
```

**Result** (`report/mainnet/`: census-codes.json, census-accounts.csv, census-rules.csv, census.json and both logs).
- 6,219 accounts on 36 account codes; 1,631 archived. 4,588 live accounts read, 4,576 of them with rules: 8,168 rules.
- 3,592 rules besides an account's first: 3,446 scoped to a contract that isn't a token (an app), 77 to a token,
  69 to any contract. 3,462 of them (96.4%) have no policy; 1,705 (47.5%) never expire.
- Fork pass: 115 rules were eligible (unexpired, not an account's first, on a 0.7–0.8 account): 55 scoped to a token
  and 60 to any contract, all tried. 56 ran; 59 could not (20 on code without `add_signer`, 33 on an account holding
  nothing that the fork could not fund, 6 on a fork error; census.json `fork.setupFailed`). Of the 38 token-scoped rules
  that ran: 15 let one key pay an address no rule names (95% CI 25.6–55.3%), 6 let it send the whole balance, and 13 of
  the 15 emitted a policy event x402 refuses. 22 of the 38 are scoped to Circle's USDC (`CCW67TSZ…`), 15 to XLM.

**Decision.** Ship it as a short, dated "first look" in the README with these counts, not as a headline: 38 graded
rules is too few for a mainnet rate, and most mainnet rules are scoped to apps, not tokens, so the agent-payment
question applies to few of them today. The testnet census stays the headline.
