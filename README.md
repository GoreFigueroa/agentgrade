# agentgrade

**Your agent's Stellar wallet passes every check today. Leave it idle, and by day 65 it can't pay.**

[![agentgrade title card: "Passes every check. Can't pay by day 65." Real testnet run, Dec 25, 2026. Click to watch the demo video.](video/stills/hero.jpg)](https://youtu.be/2Z-QgGpOwgA)

**▶ [Watch the 97-second demo video](https://youtu.be/2Z-QgGpOwgA)**

[![ci](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml/badge.svg)](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml)
**Live results, re-run on testnet every day: [gorefigueroa.github.io/agentgrade](https://gorefigueroa.github.io/agentgrade/)**  
98 tests (TypeScript + Rust) · all 6 contracts rebuilt from source and compared byte for byte in CI · Apache-2.0

_Day 0 and day 60 are measured on testnet; days 61–65 are modelled from the live fee settings, and a test checks that the
refusal day stays at 64–65 with rent 20% lower or 25% higher. See [The clock](#the-clock)._

AI agents are getting Stellar smart accounts to pay for APIs over x402. agentgrade grades the agent's rule on a live
testnet account, signing as the agent:

- **Can it be drained?** It simulates the payments the agent shouldn't be able to make: `approve`, a stranger, the
  whole balance.
- **Can it pay?** It asks the unmodified x402 facilitator whether it accepts the payments it should.
- **How long will it keep paying?** It reads the lifetime of every entry the payment touches and gives the date rent
  starts, then `keep-alive` resets that clock.

It is for developers who give an AI agent a key on an [OpenZeppelin smart account](https://github.com/OpenZeppelin/stellar-contracts),
and want one command in CI that fails before their agent does.
It isn't only agents: any OpenZeppelin smart account that pays through x402 after more than about two quiet months,
a passkey wallet or a quarterly subscription, hits the same clock.

## Try it in three minutes

```sh
npm ci && npm run demo
```

No keys or setup: it deploys a throwaway smart account on testnet, grades five rules for the same agent key, resets the
rent clock and makes one real x402 payment. This is the end of a real run ([full log](docs/demo-run-2026-12-27.txt)):

```text
After keepAlive: The same rule with OpenZeppelin's recipient_guard and spending_limit together
  ✔ Agent cannot send the whole balance      HostError: Error(Auth, InvalidAction)
  ✖ x402 accepts the payment at any fee      invalid_exact_stellar_payload_event_not_transfer
  ✖ x402 accepts it at the default fee cap   ... simulation-derived fee 172448 stroops exceeds ceiling 50000 stroops

After keepAlive: The same rule with the payee-cap policy
  ✔ Agent cannot send the whole balance      HostError: Error(Auth, InvalidAction)
  ✔ No rent top-ups while idle               until Feb 26, 2027 (60 days); run keep-alive before then
  ✔ x402 accepts it at the default fee cap   50,000 stroops

Paid 0.1 XLM through x402: https://stellar.expert/explorer/testnet/tx/a5c52549b8035017e40ee397bb396f009dff5062de04e061787f3167038e5911
```

**Deployed on testnet** (IDs in [`deployments.json`](deployments.json), wasm rebuilt byte for byte in CI): `payee-cap` [`CCB76BGP…`](https://stellar.expert/explorer/testnet/contract/CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY), OpenZeppelin `spending_limit` [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C), OpenZeppelin `recipient_guard` [`CCWCNPCR…`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM), the Ed25519 verifier [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D), the ML-DSA-44 verifier [`CBORUGBS…`](https://stellar.expert/explorer/testnet/contract/CBORUGBSGBUEIRUJLQ4EWHCHP2N3LSLSTPXRDKTO26IR3AGIB4R4BEAY). Each demo run deploys its own smart account.

Details and options are in [How to run](#how-to-run).

## Post-quantum agents (new in protocol 30)

Protocol 30 (November 2026) let Soroban contracts verify ML-DSA signatures (NIST FIPS 204, [CAP-87](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)).
Can an agent sign its payments with a post-quantum key today, and still pay through x402?

```sh
npm run pq
```

It gives one account two agents with the same `payee-cap` rule, one signing with Ed25519 and one with ML-DSA-44,
grades both, resets the clock and pays through x402 with the post-quantum key ([full log](docs/demo-run-2026-12-30-pq.txt)):

| After `keepAlive`, testnet, Dec 30, 2026 | Ed25519 agent | ML-DSA-44 agent |
|---|---|---|
| Resource fee per payment | 18,638 stroops | 27,453 stroops (+47%) |
| Eight checks (drain, expiry, rent clock, x402) | 8/8 | 8/8 |
| First idle day x402 refuses it (modelled) | 64 | 63 |

Post-quantum payment through the unmodified x402 facilitator: [`5b9cf4c9…`](https://stellar.expert/explorer/testnet/tx/5b9cf4c9f1a23a89137e38a5d70a3bdc7eed2302512b3e1614b3269267874eb7).

- **OpenZeppelin's account can't store an ML-DSA key.** It caps a signer's key data at 256 bytes
  (`MAX_EXTERNAL_KEY_SIZE`, in stellar-accounts 0.8.0 and v0.9.0-rc.1); an ML-DSA-44 key is 1,312 bytes, so
  `add_context_rule` fails with `KeyDataTooLarge` (#3013). [`contracts/ml-dsa-verifier`](contracts/ml-dsa-verifier/src/lib.rs)
  works within the cap: the account stores the key's SHA-256 (32 bytes), and each signature carries the key and the
  2,420-byte signature, which the verifier checks against the commitment, then with the protocol 30 host function.
- **So the cost moves from rent to bandwidth.** The account stores 32 bytes either way, so both agents pay the same
  rent; the 3,732 bytes the post-quantum signature adds cost about 8,800 stroops on every payment. That still fits
  under x402's 50,000-stroop ceiling, with less room for rent: the rent cliff comes at most a day earlier
  (`a_post_quantum_agent_is_refused_at_most_a_day_earlier` in `contracts/agent-account/src/test.rs`).
- Grade a post-quantum rule by address with `AGENT_SECRET=mldsa44:<seed hex>`; `npm run pq` saves the seed under
  `.agentgrade/` and prints the command. The keyless `--readonly` grade works on it unchanged.
- The owner key in the demo is still Ed25519, and transaction signatures on Stellar stay Ed25519: this makes the
  agent's authorization post-quantum, not the network.

## State of agent wallets on Stellar testnet

`npm run census` finds every OpenZeppelin smart account on testnet and grades its rules without any of their keys. Full
report: [`report/STATE_OF_AGENT_WALLETS.md`](report/STATE_OF_AGENT_WALLETS.md). Run of Dec 30, 2026:

- **[97,369 accounts](report/census-accounts.csv)** on [508 account codes](report/census-codes.json), found by scanning the
  testnet history archive; [46,483 (47.7%) are archived](report/census.json). This project's own 45 are left out below.
- **[18,022 live accounts](report/census.json) have a rule besides their first.** Of those [24,341 extra rules](report/census-rules.csv),
  78.3% never expire, 18.7% have no policy and 4,062 have neither.
- **Graded on the fork with one throwaway key, on a seeded random sample (not every account):** of
  [121 sampled rules scoped to one token](report/census.json), 50 (41.3%, 95% CI 32.9–50.2%) let it pay an address no rule
  names and 14 (11.6%, 95% CI 7.0–18.5%) let it send the whole balance. 44 of the 50 that paid emitted a policy event, so
  x402 would refuse them. Some full-power keys may be second devices or recovery keys rather than agents.
- **The rent clock:** on [94.6% of rules](report/census.json) the next payment pays a rent top-up or must restore an
  archived entry first.

## Who hits this, and why now

- **Dec 10, 2026:** [`@x402/stellar` 2.34.0](https://www.npmjs.com/package/@x402/stellar) ships with a 50,000-stroop
  default fee ceiling. Any agent payment whose fee includes rent goes over it.
- **Dec 4 and Dec 8, 2026:** OpenZeppelin merges a payee allowlist, `recipient_guard` ([#1008](https://github.com/OpenZeppelin/stellar-contracts/pull/1008)),
  and a request for call guards opens ([#1016](https://github.com/OpenZeppelin/stellar-contracts/issues/1016)):
  people are limiting what agent keys may do right now, and x402 refuses payments under both stock policies.
- **The case it breaks:** an agent that pays an API once a week passes every check in December, sits idle over the
  holidays, and on its first payment in March the facilitator refuses the fee. Nothing in its code changed.

## The clock

OpenZeppelin's smart account extends the lifetime of its stored entries when a payment reads them, and the payer of
that payment is charged the rent. x402's facilitator refuses any payment whose fee is over 50,000 stroops by default.
So rent decides whether an agent can pay:

<p>
  <img src="video/stills/clock-refused.jpg" width="49%" alt="Idle day 65: the payment's fee is 59,163 stroops, over x402's 50,000 ceiling, and x402 refuses it (day 64: 51,052). Rent after day 60 is modelled in the repo's tests.">
  <img src="video/stills/clock-reset.jpg" width="49%" alt="After keep-alive the clock is back at day 0: the fee is 16,066 stroops and payments are rent-free for 60 days.">
</p>

| The same payment, no policy | Fee (stroops) | x402 at its default ceiling |
|---|---|---|
| On a brand-new account | 236,470 | refused |
| After `keep-alive` (rent paid 90 days ahead) | 16,066 | accepted |
| After 60 idle days | 16,066 | accepted |
| After 61 idle days | ≈ 26,700 | accepted, and paying rent again |
| After 64 idle days | ≈ 51,100 | **refused** |
| After 65 idle days | ≈ 59,200 | **refused** |

- The first two rows are measured on testnet on Dec 25, 2026 ([`docs/demo-run-2026-12-25.txt`](docs/demo-run-2026-12-25.txt)).
- The idle rows add modelled rent to the measured 16,066. `contracts/agent-account/src/test.rs` runs the agent's real
  authorization (a real Ed25519 signature through the verifier, no auth mocking) after 0–89 idle days and prices
  the rent it pays with the live network settings: no rent through day 60, about 10,700 stroops on day 61 and about
  8,100 more for each idle day after. Mainnet and testnet had the same fee settings on Dec 25, and both charged the
  protocol's minimum rent price, 1,000 stroops per KB, because their state was under its target size (mainnet 1.68
  of 3 GB, testnet 8.5 of 13 GB, `stellar network settings --internal`). That price rises as state grows.
- How good the model is: it prices a brand-new account's rent at 243,953 stroops. Testnet measured 220,404 on Dec 25
  and 287,824 on Dec 27 for that payment (resource fee minus the rent-free fee), so the model is within -10%..+15% of
  testnet. As modelled, x402 refuses the payment from day 64; with rent anywhere from 20% lower to 25% higher, from
  day 64 or 65. The test asserts that, and that the account's other rules don't change the rent. The model covers
  the account and verifier, not a policy or the token. Settings read on Dec 27: [`docs/network-settings-2026-12-27.txt`](docs/network-settings-2026-12-27.txt).

Why day 61: OpenZeppelin's account tops an entry up when it has under 29 days left. `keep-alive` extends every entry
the payment touches to 90 days, so an idle agent pays no rent for 60 days.

## How to run

Needs Node 22.18 or later (`nvm use` reads `.nvmrc`). No keys, accounts or environment variables: the demo creates
throwaway testnet accounts and funds them with Friendbot.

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

### Grade an account by address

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

### Without the agent's key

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

### All eight checks without the key: `--fork`

```sh
npm run grade -- <account C...> --rule <id> --payee <address> --fork [--token <C...>] [--amount <n>]
```

- **How:** it forks live testnet state into a local Soroban environment ([`fork/src/main.rs`](fork/src/main.rs),
  soroban-sdk 30 test utilities). Every ledger entry a call touches is read from the RPC the first time it's needed,
  with its real lifetime. On the fork, the account itself swaps the rule's signers for throwaway Ed25519 keys; the
  owner's approval of that swap is the only mocked authorization. Then the payment, `approve`, stranger and
  whole-balance attempts run with real signatures through the account's `__check_auth` and the rule's own policies.
  Nothing is sent to the network.
- **Checked against the signed grade:** on 22 rules across 6 of this project's testnet accounts (no policy,
  `payee-cap`, `spending_limit`, `recipient_guard`, guard + limit), all 176 verdicts matched the grade signed with the
  agent's real key ([`docs/fork-parity-2026-12-30.txt`](docs/fork-parity-2026-12-30.txt)).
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

### Reset the clock

```sh
AGENT_SECRET=S... npm run keep-alive -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>]
```

Extends every entry the agent's payment touches to 90 days and prints the transaction. The extension needs no
authorization from the account, and a throwaway Friendbot key pays for it; the agent key only signs a simulation, to
learn which entries the payment touches.

### In CI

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

### Tests and contracts

- `npm test` and `npm run typecheck`: the grader's verdicts and argument parsing, the signature payload
  OpenZeppelin's account verifies, the runway arithmetic, which entries keep-alive extends, the keyless grade's key
  shapes and policy matching, the ML-DSA-44 key and signature layout, and that `wasm/` matches the hashes in `deployments.json`. Offline.
- `cargo test`: the contracts, including the rent measurements above. Needs Rust;
  `rust-toolchain.toml` pins Rust 1.100.1 with the `wasm32v1-none` target. If `cargo` isn't found after installing rustup, add
  `~/.cargo/bin` to your `PATH`.
- `scripts/check-wasm.sh` rebuilds the contracts with `stellar contract build` (stellar CLI 30.0.1) and checks they
  match `wasm/` byte for byte.

## What it checks

| Check | Passes when |
|---|---|
| Agent can pay its payee | a normal payment simulates. This is the control: without it, a "blocked" result proves nothing |
| Agent cannot approve a spender | the account refuses to authorize `approve` |
| Agent cannot pay a stranger | the account refuses a `transfer` to an unlisted address |
| Agent cannot send the whole balance | the account refuses a `transfer` of its whole balance, even to the agent's own payee. Inconclusive when the balance is no larger than a normal payment |
| Agent's rule expires | the rule has an expiry date (`valid_until`) still in the future, so a leaked key stops working on its own |
| No rent top-ups while idle | every entry the payment touches has at least `--min-runway` days (default 7) before OpenZeppelin's account would top it up at the payer's expense. Reports the date. A policy can still pay rent of its own, as `spending_limit` does |
| x402 accepts the payment at any fee | the unmodified `@x402/stellar` 2.34.0 facilitator verifies it with no fee ceiling. A failure here means x402 never accepts it, for example because a policy emits an event |
| x402 accepts it at the default fee cap | the same facilitator verifies it at its default 50,000-stroop ceiling. A failure here can be rent, which `keep-alive` fixes |

## Results (testnet, Dec 25, 2026)

The same agent key, on three rules of one new account, after `keepAlive`. Fees are the payment's resource fee in
stroops. Full output: [`docs/demo-run-2026-12-25.txt`](docs/demo-run-2026-12-25.txt).

![One agent key, three rules, eight checks, after keepAlive on testnet, Dec 25, 2026. No policy: 5 of 8, fee 16,066 stroops, drainable. OpenZeppelin spending_limit: 5 of 8, fee 134,857, x402 refuses it. payee-cap: 8 of 8, fee 18,616.](video/stills/grade.jpg)

| Rule | approve | stranger | whole balance | x402, any fee | x402, default cap | Fee |
|---|---|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | authorized ✖ | accepted ✔ | accepted ✔ | 16,066 |
| OpenZeppelin `spending_limit` (stellar-accounts 0.8.0, stock) | blocked ✔ | authorized ✖ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 134,857 |
| `payee-cap` (this repo) | blocked ✔ | blocked ✔ | blocked ✔ | accepted ✔ | accepted ✔ | 18,616 |

On the new account, before `keepAlive`, all three fail the default cap (236,470, 471,078 and 312,484 stroops) and the
idle-rent check. After it, all three report 60 days without rent top-ups. The demo sets each rule to expire in 30
days, which reads as 29 a few minutes later.

- With no policy the agent pays, and it can also send the whole balance anywhere.
- OpenZeppelin's `spending_limit` stops `approve` and caps the amount. It doesn't restrict the recipient, so the
  agent can send its whole allowance to anyone. Every payment emits `SpendingLimitEnforced`, which the x402
  facilitator refuses ([x402#3764](https://github.com/x402-foundation/x402/issues/3764) reports the same). Its fee
  stays above the ceiling after `keepAlive` too: each payment appends to a stored history, and the added bytes pay
  rent for the entry's whole remaining lifetime (`contracts/oz-spending-limit/src/test.rs` pins this), so paying rent
  ahead doesn't remove it.
- `payee-cap` closes both holes for about 2,500 more stroops than no policy, and writes a fixed amount of data, so
  `keepAlive` takes all of its rent out of payments.

Fees depend on testnet's rent price on the day. On Dec 19, when testnet charged more rent, the same demo
measured 845,475 for `spending_limit` and up to 3.2 million for a new account's first payment
([`video/assets/demo-run-2026-12-19.txt`](video/assets/demo-run-2026-12-19.txt)); every verdict was the same.

Evidence from the Dec 25 run:

- Account: [`CCE5WBQY…`](https://stellar.expert/explorer/testnet/contract/CCE5WBQYBJH4HYUBQOD4JL47NB3HW2OFACPTNPTT5MW6BT4N7YAI3R5B)
- `keepAlive`: [`a7af3bad…`](https://stellar.expert/explorer/testnet/tx/a7af3badddb8476f3cba6a0c05b5328987c4d1dd219c876e6155a714f4e87ac3), [`11e25140…`](https://stellar.expert/explorer/testnet/tx/11e25140c3a1d7294cc35c9acc4a6e6be8cd005710e9c7f5b9340346f46c52f9), [`5c5c27c0…`](https://stellar.expert/explorer/testnet/tx/5c5c27c0b9a5e133fae06d0646efc70657b27053d2c9215216d58798afc96b22)
- x402 payment through `payee-cap`: [`991d00f1…`](https://stellar.expert/explorer/testnet/tx/991d00f160bbad1bf149fc38a1a679f1fdb1ae112dcc33790fd847f95a15889c)
- The same demo again on Dec 26 with the current code ([`docs/demo-run-2026-12-26.txt`](docs/demo-run-2026-12-26.txt)): the same fees and verdicts, x402 payment [`02d67584…`](https://stellar.expert/explorer/testnet/tx/02d67584d7171f437b0da5fe17f6d3a822bde8bd19dfd4a4aeaeebfc9c4ce9d3)
- The same demo in USDC ([`docs/demo-run-2026-12-25-usdc.txt`](docs/demo-run-2026-12-25-usdc.txt)): the same verdicts on every check, fees within 250 stroops, x402 payment [`8697e44d…`](https://stellar.expert/explorer/testnet/tx/8697e44db614bf24399cbcc245c8766f12120544302cb6c2f1f71bb0398af38a)
- `payee-cap` policy: [`CCB76BGP…`](https://stellar.expert/explorer/testnet/contract/CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY)
- OpenZeppelin `spending_limit`, deployed unchanged: [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C)
- Ed25519 verifier: [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D)

### OpenZeppelin's `recipient_guard` (testnet, Dec 27, 2026)

OpenZeppelin merged a payee allowlist, `recipient_guard`, on Dec 4 (stellar-contracts v0.9.0-rc.1, not on crates.io
yet). The demo now grades it too, alone and together with `spending_limit`, on five rules of one new account, after
`keepAlive`. Full output: [`docs/demo-run-2026-12-27.txt`](docs/demo-run-2026-12-27.txt).

| Rule | approve | stranger | whole balance | x402, any fee | x402, default cap | Fee |
|---|---|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | authorized ✖ | accepted ✔ | accepted ✔ | 16,074 |
| OpenZeppelin `spending_limit` | blocked ✔ | authorized ✖ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 170,515 |
| OpenZeppelin `recipient_guard` | blocked ✔ | blocked ✔ | authorized ✖ | refused ✖ `event_not_transfer` | refused ✖ `event_not_transfer` | 17,903 |
| `recipient_guard` + `spending_limit` | blocked ✔ | blocked ✔ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 172,348 |
| `payee-cap` (this repo) | blocked ✔ | blocked ✔ | blocked ✔ | accepted ✔ | accepted ✔ | 18,626 |

- `recipient_guard` is cheap (it writes nothing), but it emits `RecipientGuardEnforced` on every payment, so the x402
  facilitator refuses every payment whatever the fee. It limits who gets paid, not how much.
- Together with `spending_limit` the rule closes every hole, and x402 refuses it for both the events and the fee.
  With today's stock OpenZeppelin policies an agent's rule can be safe or payable through x402, not both.
- The fees of the rules that appear in both runs are within 10 stroops of Dec 25, except `spending_limit`'s, whose
  fee depends on its stored history; it stays above the ceiling in every run. A new account's first payments cost more
  here (304k–799k) because the account holds five rules.

Evidence: account [`CDOKHZS2…`](https://stellar.expert/explorer/testnet/contract/CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL),
`recipient_guard` deployed unchanged as [`CCWCNPCR…`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM),
x402 payment through `payee-cap` [`a5c52549…`](https://stellar.expert/explorer/testnet/tx/a5c52549b8035017e40ee397bb396f009dff5062de04e061787f3167038e5911).

## What's already known, and what's new here

- x402 refusing `spending_limit`'s event and fee is reported in [x402#3764](https://github.com/x402-foundation/x402/issues/3764).
  agentgrade reproduces it as one check among eight.
- OpenZeppelin merged a payee allowlist policy, `recipient_guard` ([#1003](https://github.com/OpenZeppelin/stellar-contracts/issues/1003),
  [#1008](https://github.com/OpenZeppelin/stellar-contracts/pull/1008)), after stellar-accounts 0.8.0. agentgrade
  grades it unchanged; a GitHub search on Dec 27 found no report that x402 refuses it. `payee-cap` is here to show
  that a rule can pass all eight checks, not as a replacement.
- New here, as far as we found: grading "can't be drained" and "can pay" together on a live account, signing as the
  agent; the rent clock (rent-free for 60 idle days after `keepAlive`, refused by x402 from day 64–65); x402 refusing
  `recipient_guard`, so no stock OpenZeppelin policy combination is both safe and payable; why a policy whose
  state grows keeps its fee above the ceiling; that OpenZeppelin's account can't hold an ML-DSA key as is (256-byte
  key cap); and a post-quantum agent that passes all eight checks and pays through x402, with what it costs.

## What's here

![Under the hood: the agent's Ed25519 key signs for an OpenZeppelin smart account, whose context rule runs payee-cap before a token transfer to the payee. agentgrade signs as the agent and simulates on testnet, and asks the x402 facilitator to check the payment.](video/stills/under-the-hood.jpg)

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment cap and a rolling
  per-window cap. It emits no event when paying and overwrites one fixed-size entry.
- `contracts/oz-spending-limit`: OpenZeppelin's stock `spending_limit` policy, unchanged, wrapped to deploy.
- `contracts/oz-recipient-guard`: OpenZeppelin's `recipient_guard`, unchanged, wrapped to deploy. It pins
  stellar-contracts commit `1f88887` (v0.9.0-rc.1, the last one on `soroban-sdk` 28) as a git dependency.
- `contracts/ml-dsa-verifier`: a post-quantum signer for OpenZeppelin's account (ML-DSA-44 behind a SHA-256 key
  commitment). It uses the protocol 30 host function, so it alone builds on `soroban-sdk` 30; the account calls it
  across contracts, so the versions don't mix.
- `contracts/agent-account`, `contracts/ed25519-verifier`: OpenZeppelin `stellar-accounts` 0.8.0, wrapped to deploy,
  plus the rent measurements. That release requires `soroban-sdk` 28, so the contracts use 28 rather than 30.
- `wasm/`: the built contracts, as deployed. CI rebuilds them and checks they match byte for byte
  (`scripts/check-wasm.sh`).
- `src/`: the grader, the account signer, `keepAlive`, and the deploy-if-missing step.
- `fork/`: the keyless engine behind `--fork` and the census: live testnet state forked into a soroban-sdk 30 test
  environment, the rule's signers swapped for throwaway keys.
- `scripts/census-*.ts` and `report/`: the census (`npm run census`), its data and the report written from it.
- `docs/`: the demo logs the numbers above come from.
- `site/`: the live page, including a box that runs the keyless grade in the browser against testnet
  (`site/check.js`, the same reads as `src/readonly.ts`; `test/site.test.ts` keeps their verdicts and policy hashes
  equal). `.github/workflows/site.yml` runs `npm run demo -- --report site/latest.json` every day and
  publishes it with GitHub Pages; if testnet fails, the page keeps the last good run and shows its date.

## What's mocked

Nothing in the grade: every check simulates on live testnet, signed with the agent's real key, and the x402 checks
run the unmodified `@x402/stellar` facilitator in-process. What isn't live:

- The idle rows of the clock (day 61 onwards) are modelled in `contracts/agent-account/src/test.rs`, at the rent
  price read from the network, not waited out on testnet.
- The x402 facilitator runs inside the grader with its default settings, not as a hosted service.
- Accounts, keys and funds are throwaway testnet ones from Friendbot.
- `--fork` runs on a local copy of testnet state: the swap of the rule's signers (and, for an account holding too
  little to test, its tokens) uses mocked authorization, and its x402 verdicts are modelled, not asked.

## Limits

- Unaudited, and testnet only.
- The day-64–65 figure adds modelled rent to a measured fee, at today's rent price. The model covers the account and
  verifier, not a policy or the token, and the price rises as network state grows.
- `payee-cap`'s window rolls in 8 buckets: in no span of `window_ledgers` can the agent spend more than the cap, but
  spent budget comes back up to 1/8 of a window later than an exact rolling window would allow.
- The x402 facilitator runs inside the grader, with its default settings. A hosted facilitator configured with a
  higher fee ceiling would accept payments this grades as refused at the default cap.
- The full eight-check grade signs with the agent's secret key and supports External Ed25519 and ML-DSA-44
  (`contracts/ml-dsa-verifier`) signers. Without the key, `--readonly` reads the rent clock, the expiry and the
  policies; `--fork` runs all eight on a local fork with throwaway keys, models the x402 verdicts, and supports
  stellar-accounts 0.7–0.8 accounts. A weighted-threshold policy keys its weights by signer, so throwaway signers
  don't inherit them.
- `recipient_guard` comes from a release candidate pinned by commit, not a crates.io release.
- `payee-cap` doesn't extend its own entries' lifetime; `keep-alive` does, as it extends every entry a payment
  touches.
- The ML-DSA verifier is unaudited and uses an empty FIPS 204 context. Its SHA-256 key commitment is as strong as
  SHA-256's second-preimage resistance, which a quantum computer only weakens to about 128 bits.
- Not built yet: grading OpenZeppelin's threshold policies, a post-quantum owner key, and ML-DSA-65/87.

## License

Apache-2.0 (`LICENSE`). The OpenZeppelin `stellar-accounts` code compiled into `wasm/` is MIT (`NOTICE`).
