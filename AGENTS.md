# AGENTS.md: notes for AI assistants reviewing agentgrade

## What this is

agentgrade checks what an AI agent's key can do in an OpenZeppelin smart account on Stellar: can it pay a stranger or
empty the wallet, and will x402 accept its payments? It reads any account without its keys (public RPC), grades all
eight checks on a local fork of live testnet state with throwaway keys (`--fork`), and proposes a fix as unsigned XDR.

## Setup and commands (safe: read-only, nothing to fund)

Node 22.18+. Rust (pinned in `rust-toolchain.toml`) only for the contract tests and `--fork`; without it those steps
print SKIP.

| Command | Time | Expected result |
|---|---|---|
| `npm ci` | ~2 s | ends with `added 49 packages` |
| `npm test` | <1 min | `73 passed, 0 failed` (offline; recorded RPC fixtures in `test/fixtures/`) |
| `npm run typecheck` | ~5 s | exit 0, no output |
| `npm run check -- CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL` | ~8 s | 6 context rules read; rule 1 `✖ … no policy: the agent's key can approve, pay anyone and empty the account`; **exit 1 is expected** (some rules fail checks). Output is saved under `.agentgrade/` |
| `npm run check -- CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL --fork` | ~1–2 min first build | all eight checks on a local fork; exit 1 expected |
| `npm run verify` | about 2–2.5 min first run, under 1 min after | runs all of the above (the `--fork` step pays the demo agent's payee, so `5 rules: 5 fully graded; 2 pay a stranger`); ends with `PASS: 5 passed, 0 skipped, 0 failed` |

Day counts in the check output (expiry, rent) drop by one each day; verdicts don't change. A testnet RPC hiccup shows as
an RPC error, not a grade: re-run.

## Where the evidence lives

- `docs/*-run-*.txt`: dated, unedited output of the commands the README's numbers come from.
- `report/census.json` (summary), `report/census-accounts.csv`, `report/census-rules.csv`: the testnet census.
- `report/census-fix.json`: `check --fix` applied to the census's failing rules. `report/mainnet/`: the mainnet look.
- `deployments.json`: contract IDs and wasm hashes on testnet; `scripts/check-wasm.sh` rebuilds `wasm/` and compares.

## How to verify each headline number

| Claim | Check |
|---|---|
| 97,369 OpenZeppelin smart accounts | `node -e 'console.log(require("./report/census.json").summary.accounts.found)'` and `wc -l report/census-accounts.csv` (97,370 with the header) |
| 453 of 1,062 sampled token rules pay an unlisted address; 123 send the whole balance (some of those keys may be a second device or a recovery key, not an agent) | `node -e 'const f=require("./report/census.json").summary.fork.CallContract; console.log(f.ran, f.paysAnAddressNoRuleNames, f.sendsWholeBalance)'` → `1062 453 123` |
| 430 of 453 pass after `--fix` | `node -e 'const s=require("./report/census-fix.json").summary; console.log(s.rules, s.passAllSix)'` → `453 430` |
| All 176 fork verdicts matched the signed grade | `grep -c '^  same' docs/fork-parity-2026-12-30.txt` → `176` (no line marks a difference) |
| Contract IDs and transactions in the README | open them on https://stellar.expert/explorer/testnet; each is also in the cited `docs/` run file |
| 112 tests | 73 TypeScript (`npm test`) + 39 Rust (`cargo test`) |

## What's mocked

The signed grade simulates on live testnet with the agent's real key and runs the unmodified `@x402/stellar`
facilitator. `--fork` swaps the rule's signers using mocked authorization and models the x402 verdicts. The rent clock
after idle day 60 is modelled from live fee settings. Details: `docs/HOW_IT_WORKS.md#whats-mocked`.

## What not to run unless you mean to

- `npm run demo`, `npm run pq`, `npm run keep-alive`: create and fund throwaway accounts with Friendbot and **submit
  transactions to testnet** (2–3 minutes each). Harmless, but they write to a public network.
- `npm run grade` needs an agent's secret key (`AGENT_SECRET`); don't paste real keys anywhere.
- `npm run census`: discovers and forks tens of thousands of accounts; **about an hour or more** and heavy RPC use.
  Its committed results are in `report/`.
- Nothing here ever signs for an owner: `--fix` prints unsigned XDR and never submits.
