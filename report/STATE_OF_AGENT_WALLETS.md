# State of agent wallets on Stellar testnet

_2026-12-30, testnet ledger 6,527,453. Every number below comes from one run of `npm run census` and links to the data
or the log it comes from: [census.json](census.json) (summary and every fork run), [census-rules.csv](census-rules.csv)
(one row per rule), [census-accounts.csv](census-accounts.csv) (every account found), [census-codes.json](census-codes.json)
(every account code), and the logs [census-discover.log](census-discover.log) and [census-grade.log](census-grade.log).
Testnet addresses only. This project's own 45 accounts are left out of every count after "found"._

## Headline

- **97,369 OpenZeppelin smart accounts exist on testnet, and 47.7% of them are archived**
  (46,483): their next transaction must restore them first. [accounts.found, accounts.archived](census.json)
- **Most extra keys never expire.** 18,022 live accounts (36.5%) have a rule besides
  their first. Of those 24,341 extra rules, 78.3% never expire, 18.7% have no policy,
  and 4,062 have neither. [rules](census.json)
- **Graded without a key, on a fork, a seeded random sample (not every wallet):** of 121 sampled rules scoped to one Stellar
  Asset Contract, a single throwaway key could pay an address no rule names in 50 (41.3%, 95% CI 32.9–50.2%) and send the
  whole balance in 14 (11.6%, 95% CI 7.0–18.5%). Of the 50 that paid, 44
  (88.0%, 95% CI 76.2–94.4%) emitted a policy event, which the x402 facilitator refuses at any fee. [fork.CallContract](census.json)
- **On 94.6% of rules, the next payment pays rent or must restore first:** 72.0% of rules' storage entries are
  under OpenZeppelin's 29-day top-up threshold, so the next payment through them pays rent, and 22.6% are archived.
  [rules.ruleEntry](census.json)

## How the accounts were found

Each team compiles its own account with OpenZeppelin's `stellar-accounts` library, so there is no single wasm hash.
`scripts/census-discover.ts` reads every live and hot-archive bucket of the testnet history archive at checkpoint ledger
6,527,231, and counts a code as an OpenZeppelin smart account when its wasm exports `__check_auth` and either
exports `get_context_rule` or carries the library's `context_rule_added` event name. It then adds contracts that emitted
`context_rule_added` in the RPC's 7-day window since the checkpoint.

- 97,369 accounts on 508 distinct account codes; the 5 most common codes hold 69,645 (71.5%).
  [census-codes.json](census-codes.json), [log](census-discover.log)
- What could be missed: an account whose code neither exports `get_context_rule` nor carries the event name.

## Accounts

| | Accounts | |
|---|---|---|
| Found | 97,369 | [list](census-accounts.csv) |
| This project's own (left out below) | 45 | `own` column |
| Archived (not read) | 46,483 | 47.7% |
| Live, exporting `get_context_rule` | 49,961 | |
| Read from storage: stellar-accounts 0.7-0.8 layout | 49,423 | |
| Read from storage: 0.5-0.6 layout | 47 | |
| Custom storage layout (not read) | 491 | |
| With exactly one rule | 31,397 | 63.5% |
| With more than one rule | 18,022 | 36.5% |

## Rules

73,760 rules read straight from storage ([census-rules.csv](census-rules.csv)). An account's first rule is
the one its constructor added, usually the owner's; the 24,341 others are where agent, session and recovery keys live.

| The 24,341 rules after an account's first | Rules | Share |
|---|---|---|
| Scoped to one Stellar Asset Contract (a token) | 9,597 | 39.4% |
| Scoped to another contract (including other tokens) | 5,334 | 21.9% |
| `Default`: any call to any contract | 9,246 | 38.0% |
| Never expire | 19,048 | 78.3% |
| No policy | 4,545 | 18.7% |
| No policy and never expire | 4,062 | 16.7% |
| `Default` with no policy | 1,901 | 7.8% |
| Expired but still stored | 3,317 | 13.6% |

Across all 73,760 rules ([rules.signers, rules.policies](census.json)):

- **Signers:** 29,404 rules hold a secp256r1 passkey key, 25,414 an Ed25519 key,
  13,705 a delegated G account, 5,532 a 20-byte key. Key kinds are told apart by key length.
- **Policies:** 23,556 rules have at least one. OpenZeppelin's `spending_limit` is on 6,301,
  `simple_threshold` on 3,817, `weighted_threshold` on 141
  (recognised by their exported functions); 17,567 carry a policy of some other code.

## The rent clock, across testnet

OpenZeppelin's account extends an entry it reads once it has under 29 days left, and charges the payment for it; an
archived entry must be restored first. For each rule's own storage entry ([rules.ruleEntry](census.json)):

| | Rules | Share |
|---|---|---|
| Archived | 16,633 | 22.6% |
| Under 29 days: the next payment pays rent | 53,124 | 72.0% |
| 29 days or more | 4,003 | 5.4% |

This counts only the rule's own entry; a payment touches more (signers, policies, the token), so it undercounts.

## Graded on a fork, without keys

A seeded random sample of 300 of the 15,290 eligible rules: not an account's first, unexpired, on a
0.7-0.8 account, and either `Default` or scoped to a Stellar Asset Contract. Each is graded by `agentgrade --fork`'s engine
([fork/src/main.rs](../fork/src/main.rs)): live testnet state is forked locally, the rule's signers are swapped for
throwaway keys, and **one key alone** signs a payment of 1 unit to an address no rule names, an `approve` for a stranger
and a transfer of the whole balance, through the account's `__check_auth` and the rule's own policies. 152 accounts
held no more than 1 unit and were given tokens on the fork only. 13 could not be forked:
12 × "the account's code has no add_signer: the fork can't swap its signers"; 1 × "the account holds 0 and the fork could not give it more: Error(Contract, #13)". [fork](census.json)

| What one key could do | Token-scoped rules (121) | `Default` rules (166) |
|---|---|---|
| Pay an address no rule names | 50 (41.3%, 95% CI 32.9–50.2%) | 152 (91.6%, 95% CI 86.3–94.9%) |
| Send the whole balance | 14 (11.6%, 95% CI 7.0–18.5%) | 152 (91.6%, 95% CI 86.3–94.9%) |
| Approve a spender | 10 (8.3%, 95% CI 4.6–14.5%) | 152 (91.6%, 95% CI 86.3–94.9%) |
| Couldn't pay: the rule refused one key (`Error(Auth, …)`) | 71 (58.7%, 95% CI 49.8–67.1%) | 14 (8.4%, 95% CI 5.1–13.7%) |
| Paid, but the payment emits a non-transfer event (x402 refuses) | 44 of 50 (88.0%, 95% CI 76.2–94.4%) | 14 of 152 (9.2%, 95% CI 5.6–14.9%) |

- Intervals are 95% Wilson score intervals for the share of all 15,290 eligible rules, treating the sample as simple
  random (it is: a seeded shuffle of the eligible rules, seed `20261230` in [census-grade.ts](../scripts/census-grade.ts)); the
  population is far larger than the sample, so no finite-population correction is applied.
- Token-scoped rules that let one key send the whole balance: [`CA6LDNPE…` rule 1](https://stellar.expert/explorer/testnet/contract/CA6LDNPESBJU4UGO7FASSMXBLWRLFLJE4JCHYJQBRGRST2SBMGSAWO5J), [`CAIL2VOR…` rule 2](https://stellar.expert/explorer/testnet/contract/CAIL2VOREM6PEZPIZYESCRZ53AM2XELAXQTO3SQHARGRLJGNW4LI7A4D), [`CAQNUOHV…` rule 1](https://stellar.expert/explorer/testnet/contract/CAQNUOHVRO6O26YKGCISHDKRJW5VFTKS72HO5ZSZF2ZAXBETFKEMY6LF).
- Token-scoped rules that let it pay but capped the amount: [`CA5J3E3H…` rule 1](https://stellar.expert/explorer/testnet/contract/CA5J3E3HQ3KOII647TZ64SILH47BCWFIH7Q4PUUVISRRLZMA7TNLIL2G), [`CA5NCQTV…` rule 1](https://stellar.expert/explorer/testnet/contract/CA5NCQTVCD4HGJD2KJIOTY6SECGZNO5O44RKDRF63UGPR2D4ZZ7K3CMB), [`CAIMKV4B…` rule 1](https://stellar.expert/explorer/testnet/contract/CAIMKV4BF4LMGNXK6Y3MOFBCIA2FFP4LDLXQUM5GOHBIM72KGCHSPTZN).
- Rules that refused one key: [`CA6D5STI…` rule 2](https://stellar.expert/explorer/testnet/contract/CA6D5STITFZEPO77XQQBVJRKEPS6QU4UEJ624DSOMD4QVKI7P66PVXMM), [`CABD7CKT…` rule 2](https://stellar.expert/explorer/testnet/contract/CABD7CKT225RB3WKZXBZZ6ECJIIWDDR5PQEXQKATXGXGGI74DRCHZM7O), [`CADEJ7O4…` rule 2](https://stellar.expert/explorer/testnet/contract/CADEJ7O473XBLN2CRMDRCJ6F3FH4RECI4URMP5MTK5QMX2B4LL7LNAYX).
- The events that made x402 refuse token-scoped payments: `spending_limit_enforced` (36), `frequency_limit_enforced` (2), `key_spent` (2), `simple_enforced` (2), `usd_spent` (1), `dual_spent` (1).
- A `Default` rule lets its key call anything; most of the sampled ones that let one key pay carry a policy that let the
  call through. Some may be second devices or recovery keys rather than agents: the census measures what one key
  can do, not who holds it.

## What this does and doesn't say

- It reads and simulates only; nothing was sent. The fork's results come from live state at ledger 6,527,453, with
  mocked authorization for the signer swap (and the top-up of empty accounts) only.
- "One key alone": a rule that needs several of its signers refuses it, which is the point for an agent key but means a
  multisig rule shows as refusing.
- The fork's engine matched the signed grade on all 176 checks of 22 rules of this project's accounts
  ([docs/fork-parity-2026-12-30.txt](../docs/fork-parity-2026-12-30.txt)); third-party policies weren't checked against a signed run, because
  this project holds none of their keys.
- Rules are read up to id 64 per account; [the log](census-grade.log) counts accounts with more.

## Reproduce

```sh
npm ci && npm run census
```

Needs Node 22.18+, Rust (for the fork) and about 8 GB of disk for the history archive's buckets (cached in
`.agentgrade/buckets`). A warm run takes about six minutes against the public testnet RPC (`RPC_URL` picks another).
Sample size: `node scripts/census-grade.ts --sample N`.
