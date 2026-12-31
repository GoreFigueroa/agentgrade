# How to run agentgrade

[Back to the README](../README.md)

Needs Node 22.18 or later (`nvm use` reads `.nvmrc`). No keys, accounts or environment variables: the demo creates
throwaway testnet accounts and funds them with Friendbot.

## At a glance

Needs Node 22.18 or later (`nvm use` reads `.nvmrc`). No keys, accounts or environment variables.
`npm test` runs the 73 TypeScript tests offline; `cargo test` the 39 contract tests. If `cargo` isn't found (Homebrew's
rustup), run `export PATH="$(dirname "$(rustup which --toolchain 1.100.1 cargo)"):$PATH"` first.

| Command | What it does |
|---|---|
| `npm run verify` | the tests, the typecheck, `cargo test` if Rust is installed, and the keyless check; a PASS/FAIL table |
| `npm run check -- <account C...> [--fork] [--payee <G...>]` | every rule of an account, no keys (about 10 s; `--fork` needs Rust) |
| `npm run check -- <account C...> --payee <G...> --fix` | propose the smallest fix per failing rule, prove it on a fork, print unsigned XDR (never signs) |
| `npm run demo [-- --usdc]` | a throwaway account, five rules, `keepAlive`, one real x402 payment (2–3 min) |
| `npm run pq` | an Ed25519 and an ML-DSA-44 agent on the same rule, side by side |
| `npm run grade -- <account> --rule <id> --payee <address> --fork` | one rule, all eight checks, no key |
| `AGENT_SECRET=S... npm run grade -- <account> --rule <id> --payee <address>` | one rule, all eight checks, signed with the agent's key |
| `AGENT_SECRET=S... npm run keep-alive -- <account> --rule <id> --payee <address>` | pay the rent of every entry a payment touches 90 days ahead |
| `npm run census` | find OpenZeppelin smart accounts on testnet (97,369 on 508 account codes on Dec 30) and grade a sample (hours) |
| `uses: GoreFigueroa/agentgrade@main` | a weekly GitHub Action that fails before the rent clock runs out |

Every option, exit codes, the `--fork` and `--readonly` details, the Action's inputs and the tests: below.

## The demo

```sh
npm ci
npm run demo
```

The demo deploys a fresh smart account, gives one agent key five rules (no policy, `payee-cap`, and OpenZeppelin's
`spending_limit`, `recipient_guard` and both), grades each on the new account, runs `keepAlive`, and grades them
again. It then makes one real x402 payment and prints the explorer links. It takes two to three minutes.

`npm run demo -- --usdc` runs the same demo in Circle's testnet USDC, the x402 package's testnet default. It buys the
USDC with Friendbot XLM on the testnet exchange, so it depends on other people's offers there; XLM is the default for
that reason.

If testnet no longer has the contracts in `deployments.json` (after a testnet reset, for example), the demo uploads
the code in `wasm/` and deploys fresh copies. If Friendbot, the RPC or anything else fails mid-run, the command
stops, says it isn't a grade and exits 3; `RPC_URL` points every call, the x402 checks included, at another testnet
RPC.

## Every rule of an account: `check`

```sh
npm run check -- <account C...> [--payee <address>] [--fork]
```

- **What it grades:** each rule of the account after its first (usually the owner's), as the census does. It reads
  the rule count with `get_context_rules_count` and skips removed rule ids.
- **Without `--fork`:** the keyless `--readonly` grade below on every rule (expiry, rent clock, policies), about
  10 seconds for five rules. Without `--payee` it pays a fresh contract address, which any token can pay without a
  trustline. The live page runs this same code in the browser, on testnet or mainnet (`site/agentgrade.js`, rebuilt
  with `npm run build:site`).
- **With `--fork`:** all eight checks on a fork (below). Without `--payee` the payee is an address no rule names, so
  the payment going through is the failure (`Agent cannot pay an unnamed address`); when the rule blocks it, the drain
  and x402 checks need a payment the rule allows, so run again with `--payee <the agent's payee>`.
- **The payment** is 1 unit of the rule's token, as in the census; a rule scoped to any contract (not one token) is
  graded with XLM.
- **Evidence:** the output is saved to `.agentgrade/check-<account>-<time>.txt`. Exit code 1 when any check fails.

## Propose a fix: `check --fix`

```sh
npm run check -- <account C...> --payee <the agent's payee> --fix [--source <G...>]
```

- **What it does:** grades each rule on a fork, and for a rule that fails, proposes the smallest change
  ([`src/fix.ts`](../src/fix.ts)): remove each policy whose payment event x402 refuses (or stock code x402 refuses),
  add `payee-cap` allowing only `--payee` (at most 1,000,000 units per payment, 4,000,000 per day), and give a rule
  with no expiry one 30 days ahead. payee-cap checks the rule's signers itself: on a multi-signer rule one key could
  already pay through, it requires 1 of them (`signers_required`), so the agent keeps signing alone; otherwise all.
- **The proof:** it applies that change on a fresh fork, with the owner's authorization mocked
  ([`fork/src/main.rs`](../fork/src/main.rs), `apply_fix`), and grades the rule again: the payment to `--payee` still
  goes through and the drain and x402 checks run. The fork prices that payment as after `keep-alive` (every live entry
  extended to 90 days; archived entries stay archived, as keep-alive doesn't restore them), so the owner runs
  `keep-alive` after applying the fix: a new policy's state starts at testnet's 7-day minimum lifetime.
- **The output:** a diff, and the owner's calls as unsigned `InvokeHostFunction` operations (`remove_policy`,
  `add_policy`, `update_context_rule_valid_until`) in base64 XDR; with `--source`, unsigned and unsimulated
  transactions with that account as the fee source. The owner simulates, signs with the owner rule's key and submits.
  agentgrade never signs or submits anything. Each rule's fix is saved to `.agentgrade/fix-<account>-rule<id>.json`.
- **It never widens what the owner allowed.** A rule that refuses `--payee` (a payee list without it, say) gets no fix:
  the owner adds the payee if the agent should pay it. When the fix removes OpenZeppelin's `spending_limit`, payee-cap's
  caps stay within its limit and period.

## Grade one rule by address

```sh
AGENT_SECRET=S... npm run grade -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>] [--min-runway <days>]
```

- **What it grades:** one context rule of any OpenZeppelin smart account on testnet, by simulation only. No funds
  move. It funds a throwaway key with Friendbot to be the simulations' source account.
- **Rule requirements:** the rule must list the agent's key as an External Ed25519 signer. The token comes from the
  rule when the rule is scoped to one contract. `--amount` is a payment the agent should be allowed to make, in the
  token's smallest unit (default 1,000,000).
- **`--min-runway`:** the fewest rent-free idle days that pass (default 7). `--min-runway 14` fails two weeks before
  the agent's payments start paying rent.
- **Exit code:** 0 when every check passes, 1 when any check fails, 2 on bad input, 3 when the run stops on an error (testnet, the RPC or a bug), which is not a grade.
- **The agent key:** the grader signs as the agent, so it needs the agent's secret key. It reads it only from
  `AGENT_SECRET`, never from a flag, which would end up in shell history.

## Without the agent's key

```sh
npm run grade -- <account C...> --rule <id> --payee <address> --readonly [--min-runway <days>]
```

For anyone who can see an account but doesn't hold its agent key: a wallet's support team, an auditor, the payee.
It reads the chain only, and the [live page](https://gorefigueroa.github.io/agentgrade/#check) runs the same read in your
browser. It reports four things:

- **When the rule expires.**
- **The rent clock:** the date the payment starts paying rent again. It reads the lifetime of every entry a payment
  through the rule touches: the token's entries, the rule, its signers, the account's, verifiers' and policies' code
  and instances, and each policy's state for this rule. On 16 rules across 4 testnet accounts, new and kept alive, it
  gave the same date as the full grade with the key.
- **Its policies, identified by their code:** a policy byte-identical to OpenZeppelin's `spending_limit` or
  `recipient_guard`, or to `payee-cap`, carries the verdict it got live in this repo. A rule with no policy fails:
  the agent's key can empty the account. Any other policy is reported as not graded here.
- **What it can't check:** the drain and x402 checks sign as the agent, so they need `AGENT_SECRET`, or `--fork`.

A policy that keeps its per-rule state under a key shape this repo hasn't seen isn't counted in the rent clock.

## All eight checks without the key: `--fork`

```sh
npm run grade -- <account C...> --rule <id> --payee <address> --fork [--token <C...>] [--amount <n>]
```

- **How:** it forks live testnet state into a local Soroban environment ([`fork/src/main.rs`](../fork/src/main.rs),
  soroban-sdk 30 test utilities). Every ledger entry a call touches is read from the RPC the first time it's needed,
  with its real lifetime. On the fork, the account itself swaps the rule's signers for throwaway Ed25519 keys; the
  owner's approval of that swap is the only mocked authorization. Then the payment, `approve`, stranger and
  whole-balance attempts run with real signatures through the account's `__check_auth` and the rule's own policies.
  Nothing is sent to the network.
- **Checked against the signed grade:** on 22 rules across 6 of this project's testnet accounts (no policy,
  `payee-cap`, `spending_limit`, `recipient_guard`, guard + limit), all 176 verdicts matched the grade signed with the
  agent's real key ([`docs/fork-parity-2026-12-30.txt`](fork-parity-2026-12-30.txt)).
- **What's modelled:** x402 isn't asked. Its shape check passes when the payment emits only the token's transfer
  event on the fork. For the fee, the fork's estimate ran 0.47–0.64 of the live simulation's resource fee on those 22
  rules, so `x402-payable` passes under 22,727 stroops, fails over 50,000 and is inconclusive in between.
- **One key signs alone, as an agent does.** A rule with three signers keeps three (swapped), and the attempts sign
  with one: a rule that needs more of its signers refuses it.
- **An account holding no more than one payment gets tokens on the fork only** (minted by the issuer, or XLM from
  testnet's Friendbot account, with mocked authorization), so the drain and cap checks reach the rule instead of
  failing on the balance.
- **Supports** OpenZeppelin `stellar-accounts` 0.7 and 0.8 accounts (their two signature digests). It needs Rust:
  the first run builds `agentgrade-fork`.

## Reset the clock

```sh
AGENT_SECRET=S... npm run keep-alive -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>]
```

Extends every entry the agent's payment touches to 90 days and prints the transaction. The extension needs no
authorization from the account, and a throwaway Friendbot key pays for it; the agent key only signs a simulation, to
learn which entries the payment touches.

## In CI

A weekly job that fails two weeks before the agent's payments start paying rent, and resets the clock when it does.
The repo is a GitHub Action:

```yaml
on:
  schedule: [{ cron: '0 9 * * 1' }]
jobs:
  agent-wallet:
    runs-on: ubuntu-latest
    steps:
      - uses: GoreFigueroa/agentgrade@main
        with:
          account: ${{ vars.AGENT_ACCOUNT }}
          rule: ${{ vars.AGENT_RULE }}
          payee: ${{ vars.AGENT_PAYEE }}
          min-runway: '14'
          agent-secret: ${{ secrets.AGENT_SECRET }}   # leave out to grade without the key
          keep-alive: 'true'                          # on failure, pay the rent 90 days ahead
```

- **Inputs:** set `AGENT_ACCOUNT`, `AGENT_RULE` and `AGENT_PAYEE` as repository variables and `AGENT_SECRET` as a secret.
  The inputs reach the grader as environment variables, never spliced into a shell command.
- **Without `agent-secret`:** the job runs `--readonly`: the rent clock, the rule's expiry and its policies.
- **Failing:** the job fails on any failing check, not only the runway, and stays red after a successful reset; the
  next week's run is green again. `.github/workflows/action-test.yml` runs the action on every push.
- The demo saves its throwaway agent key under `.agentgrade/` (ignored by git) and prints both commands for its account.

## Tests and contracts

- `npm test` and `npm run typecheck`: the grader's verdicts and argument parsing, the signature payload
  OpenZeppelin's account verifies, the runway arithmetic, which entries keep-alive extends, the keyless grade's key
  shapes and policy matching, the ML-DSA-44 key and signature layout, and that `wasm/` matches the hashes in `deployments.json`. Offline.
- `cargo test`: the contracts, including the rent measurements above. Needs Rust;
  `rust-toolchain.toml` pins Rust 1.100.1 with the `wasm32v1-none` target. If `cargo` isn't found (Homebrew's rustup doesn't
  install the `~/.cargo/bin` proxies), put the pinned toolchain on your `PATH`:
  `rustup toolchain install 1.100.1 --target wasm32v1-none && export PATH="$(dirname "$(rustup which --toolchain 1.100.1 cargo)"):$PATH"`.
- `scripts/check-wasm.sh` rebuilds the contracts with `stellar contract build` (stellar CLI 30.0.1) and checks they
  match `wasm/` byte for byte.
