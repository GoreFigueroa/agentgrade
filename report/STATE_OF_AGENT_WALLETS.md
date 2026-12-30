# State of agent wallets on Stellar testnet

_2026-12-30, testnet ledger 6,527,891. Every number below comes from one run of `npm run census` and links to the data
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
- **Graded without a key, on a fork, a seeded random sample (not every wallet):** of 1,062 sampled rules scoped to one Stellar
  Asset Contract, a single throwaway key could pay an address no rule names in 453 (42.7%, 95% CI 39.7–45.7%) and send the
  whole balance in 123 (11.6%, 95% CI 9.8–13.6%). Of the 453 that paid, 388
  (85.7%, 95% CI 82.1–88.6%) emitted a policy event, which the x402 facilitator refuses at any fee. [fork.CallContract](census.json)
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
| Expired but still stored | 3,318 | 13.6% |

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
| Archived | 16,670 | 22.6% |
| Under 29 days: the next payment pays rent | 53,134 | 72.0% |
| 29 days or more | 3,956 | 5.4% |

This counts only the rule's own entry; a payment touches more (signers, policies, the token), so it undercounts.

## Graded on a fork, without keys

A seeded random sample of 2,600 of the 15,289 eligible rules: not an account's first, unexpired, on a
0.7-0.8 account, and either `Default` or scoped to a Stellar Asset Contract. Each is graded by `agentgrade --fork`'s engine
([fork/src/main.rs](../fork/src/main.rs)): live testnet state is forked locally, the rule's signers are swapped for
throwaway keys, and **one key alone** signs a payment of 1 unit to an address no rule names, an `approve` for a stranger
and a transfer of the whole balance, through the account's `__check_auth` and the rule's own policies. 1,396 accounts
held no more than 1 unit and were given tokens on the fork only. 137 could not be forked:
108 × "the account's code has no add_signer: the fork can't swap its signers"; 17 × "the account refused add_signer: Error(Contract, #3119)"; 6 × "the account refused add_signer: Error(Contract, #3010)"; 6 × "the fork stopped: Error(Budget, ExceededLimit)". [fork](census.json)

| What one key could do | Token-scoped rules (1,062) | `Default` rules (1,401) |
|---|---|---|
| Pay an address no rule names | 453 (42.7%, 95% CI 39.7–45.7%) | 1,271 (90.7%, 95% CI 89.1–92.1%) |
| Send the whole balance | 123 (11.6%, 95% CI 9.8–13.6%) | 1,271 (90.7%, 95% CI 89.1–92.1%) |
| Approve a spender | 71 (6.7%, 95% CI 5.3–8.3%) | 1,271 (90.7%, 95% CI 89.1–92.1%) |
| Couldn't pay: the rule refused one key (`Error(Auth, …)`) | 609 (57.3%, 95% CI 54.3–60.3%) | 130 (9.3%, 95% CI 7.9–10.9%) |
| Paid, but the payment emits a non-transfer event (x402 refuses) | 388 of 453 (85.7%, 95% CI 82.1–88.6%) | 88 of 1,271 (6.9%, 95% CI 5.7–8.5%) |

- Intervals are 95% Wilson score intervals for the share of all 15,289 eligible rules, treating the sample as simple
  random (it is: a seeded shuffle of the eligible rules, seed `20261230` in [census-grade.ts](../scripts/census-grade.ts)); the
  intervals leave out the finite-population correction, so with 17.0% of the eligible rules sampled they are slightly wider
  than they need to be.
- Earlier run, 2026-12-30 (ledger 6,527,453, 300 rules sampled, the same seed): of 121 token-scoped rules, one key paid an
  address no rule names on 50 (41.3%, 95% CI 32.9–50.2%) and sent the whole balance on 14
  (11.6%, 95% CI 7.0–18.5%); 44 of the 50 that paid emitted a policy event. It is kept as history,
  not pooled with this run: the same seeded shuffle puts many of the same rules first, re-graded here at a later ledger, so pooling would count them twice.
  [census-history.json](census-history.json)
- Token-scoped rules that let one key send the whole balance: [`CA36Y4BL…` rule 1](https://stellar.expert/explorer/testnet/contract/CA36Y4BLYUUEWIMOBNRPNSZVM4YOZYLYRCQPO6EZGONKBELFXSTFKJG5), [`CA3SH62G…` rule 1](https://stellar.expert/explorer/testnet/contract/CA3SH62GI753TWPQ4D77R764Q33B2J2EBGAP3U6VIVZTWISEIH2CJWGX), [`CA4ALLBX…` rule 1](https://stellar.expert/explorer/testnet/contract/CA4ALLBXCO62XJY55JT7YOALXSEAS7RGPEF7J2LNOQE7YJ64QAEANIJY).
- Token-scoped rules that let it pay but capped the amount: [`CA2PUZZL…` rule 1](https://stellar.expert/explorer/testnet/contract/CA2PUZZLB4K5OC5ZTPZW3RY2NMEDIG27SHXT2E3BKDMUKBT6AUASVFL6), [`CA3A2FTF…` rule 1](https://stellar.expert/explorer/testnet/contract/CA3A2FTFL7FSVDMBUANRFHDDT5YYX2QXQVRXG7RS7BYYCP243573Y6RZ), [`CA3RYDPV…` rule 1](https://stellar.expert/explorer/testnet/contract/CA3RYDPVOJPQB7GCKZPZ265H2WHLCYIK6GIIJYIGQLJWUZLF6SLU3RRK).
- Rules that refused one key: [`CA2777OU…` rule 1](https://stellar.expert/explorer/testnet/contract/CA2777OUJBUAZQUYIJMKKRXAK4SHAFF6OO3NNK4RUSWNXDJI4TN6AZQC), [`CA2HVOSL…` rule 1](https://stellar.expert/explorer/testnet/contract/CA2HVOSLAAJYNNVQWEKHVF6YVH52TANS6XM6TWY2QXLPXFBVSNIM63JS), [`CA2V5JHQ…` rule 2](https://stellar.expert/explorer/testnet/contract/CA2V5JHQ5JGJ2IOICLFEDPDOMMPNTOS24XKI4MIZJFC6YOQIBJ774QXT).
- The events that made x402 refuse token-scoped payments: `spending_limit_enforced` (347), `key_spent` (14), `simple_enforced` (10), `usd_spent` (8), `dual_spent` (6), `frequency_limit_enforced` (5), `chainlink_guard_enforced` (3), `checked` (1).
- A `Default` rule lets its key call anything; most of the sampled ones that let one key pay carry a policy that let the
  call through. Some may be second devices or recovery keys rather than agents: the census measures what one key
  can do, not who holds it.

## What this does and doesn't say

- It reads and simulates only; nothing was sent. The fork's results come from live state at ledger 6,527,891, with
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
`.agentgrade/buckets`). With the buckets cached, reading every rule takes about a minute and the fork sample about
54 minutes against the public testnet RPC (`RPC_URL` picks another), 2,600 rules, 4 at a time.
Sample size and parallelism: `node scripts/census-grade.ts --sample N --workers N` (defaults 2,600 and 4).
