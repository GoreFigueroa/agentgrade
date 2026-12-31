# agentgrade

**4 in 10 agent-wallet rules we tested on Stellar let one key pay a stranger. agentgrade checks yours in one command.
No keys needed.**

AI agents are starting to hold keys to Stellar wallets and pay for things on their own. agentgrade checks what such a
key can do: can it empty the wallet, and will its payments keep going through? When a rule fails, it proposes the fix.

- **What it found:** in a random sample of 1,062 agent rules on Stellar testnet (rules that let a key spend one token),
  453 (42.7%, 95% CI 39.7–45.7%) let one of the rule's keys pay an address the wallet never listed, and 123 (11.6%) let
  it empty the wallet. Some of those keys may be a second device or a recovery key rather than an agent
  ([census](#state-of-agent-wallets-on-stellar-testnet), Dec 30, 2026).
- **Locking a key down has a catch:** x402, an HTTP payment protocol built for agents, refuses payments from wallets that use
  OpenZeppelin's standard spending-limit or payee-list add-ons ([results](#results-testnet-dec-30-2026)). And a wallet
  left unused for about two months owes storage fees ("rent") that push its next payment over x402's fee limit
  ([the clock](#the-clock)).
- **New for Stellar, as far as we found:** a census of 97,369 OpenZeppelin smart accounts; grading a rule without its
  keys on a fork of live state; the rent clock that makes x402 refuse an idle agent; x402 refusing `recipient_guard`;
  a fix generator that never widens what the owner allowed; and a post-quantum (ML-DSA-44) agent that pays through x402.

## Judge this in 5 minutes

Three commands from a fresh clone. Node 22.18+; no keys, no accounts, nothing to fund. The times and output below are
from one run in a fresh clone on Dec 31, 2026 (macOS, warm npm cache).

```sh
npm ci
npm run check -- CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL
npm run verify
```

**1. `npm ci`** (1.5 s). Ends with `added 49 packages`.

**2. `npm run check -- C…`** (8 s). Reads every rule of the
account the demo created on Dec 27 from testnet's public RPC, without its keys, and saves the output under
`.agentgrade/`. It exits 1 because some rules fail a check; that is the finding, not an error. Excerpt (the day counts
drop by one each day):

```text
account CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL: 6 context rules; payee <a random C… address, new each run> (an address no rule names)

Rule 1 (token CDLZFC3S…, 0 policies)
  ✔ Agent's rule expires                     in 26 days
  ✔ No rent top-ups while idle               until Feb 26, 2027 (57 days); run keep-alive before then
  ✖ Policies on the rule                     no policy: the agent's key can approve, pay anyone and empty the account
Rule 2 (token CDLZFC3S…, 1 policy)
  ✔ Policies on the rule                     payee-cap: emits no event; passed all eight checks live
Rule 3 (token CDLZFC3S…, 1 policy)
  ✖ Policies on the rule                     OpenZeppelin's spending_limit: x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone
```

**3. `npm run verify`** (2 min 4 s with Rust installed, most of it building the fork engine). Runs the TypeScript
tests, the typecheck, the contract tests, the check above, and the same check with all eight checks on a fork. Without
Rust the two Rust steps print SKIP. It ends with:

```text
TypeScript tests (offline)                              PASS    73 passed, 0 failed; exit 0
Typecheck                                               PASS    exit 0
Contract tests (cargo test)                             PASS    39 passed; exit 0
Keyless check of the demo account (testnet, read-only)  PASS    5 rules read (expiry, rent, policies); .agentgrade/check-CDOKHZS2…-2026-12-31T153531.txt; exit 1 (some of its rules fail checks, as the README shows)
All eight checks on a fork, no keys (--fork)            PASS    5 rules: 2 fully graded, 3 need --payee for drain and x402; 2 pay an unnamed address; exit 1 (some of its rules fail checks, as the README shows)

PASS: 5 passed, 0 skipped, 0 failed
```

**No terminal?** The [live page](https://gorefigueroa.github.io/agentgrade/#check) runs step 2 in your browser, with
the same code: paste any smart account on testnet or mainnet, or press "Try this one" for the account above. Step 2
reads mainnet in the CLI too (an account not on testnet is looked up on mainnet). Both leave the drain and x402 checks
ungraded, because they sign as the agent; `--fork` runs them with throwaway keys, on testnet only.

To see a real x402 payment as well, `npm run demo` (about 3 minutes) creates a throwaway account on testnet, grades five
rules and pays once ([what it prints](#try-it)).

![A terminal: npm run check --fork on a testnet smart account, with no keys. On a local fork with throwaway keys it grades 5 rules: the rule with no policy lets one key pay an unnamed address, approve a spender, pay a stranger and send the whole balance; the spending_limit rule lets it pay a stranger and x402 refuses its event; the payee-cap and recipient_guard rules refuse the unnamed address. Real output captured Dec 31, 2026 06:02 UTC (Dec 31, 00:02 CST), played 2x faster, opening on its final frame](docs/media/check-demo.gif)

Or open it in a GitHub Codespace (`.devcontainer/` installs Node 22 and the pinned Rust toolchain) and run `npm run verify`.

[![agentgrade demo video, opening frame: "4 in 10 agent-wallet rules we tested on Stellar let one key pay a stranger." agentgrade checks yours in one command, no keys needed. 453 of 1,062 token-scoped rules, seeded random sample, Stellar testnet, Dec 30, 2026. Click to watch the demo video.](video/stills/hero.jpg)](https://youtu.be/2Z-QgGpOwgA)

**▶ [Watch the 90-second demo video](https://youtu.be/2Z-QgGpOwgA)** ·
**[Live results, re-run on testnet every day](https://gorefigueroa.github.io/agentgrade/)** ·
[![ci](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml/badge.svg)](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml)  
112 tests (TypeScript + Rust) · all 6 contracts rebuilt from source and compared byte for byte in CI · Apache-2.0

**Terms.** *Smart account*: a Stellar wallet that is a contract ([OpenZeppelin's](https://github.com/OpenZeppelin/stellar-contracts)).
*Rule*: a setting on it that says which key may spend which token; a *policy* adds limits (a cap, a payee list).
*x402*: an HTTP payment protocol; its *facilitator* refuses fees over 50,000 stroops (0.005 XLM) by default.
*Rent*: what Stellar charges to keep a stored entry alive. *Fork*: a local copy of live testnet state. *Unnamed address*:
one no rule of the wallet lists.

## Contents

[Judge this in 5 minutes](#judge-this-in-5-minutes) · [Try it](#try-it) · [What it checks](#what-it-checks) · [Census](#state-of-agent-wallets-on-stellar-testnet) · [Mainnet](#mainnet-first-look-dec-30-2026-2347-cst-ledger-66280710) · [Fixing a rule](#fixing-a-rule-check---fix) ·
[The clock](#the-clock) · [Post-quantum agents](#post-quantum-agents-new-in-protocol-30) ·
[Results](#results-testnet-dec-30-2026) · [How to run](#how-to-run) · [What's here](#whats-here) ·
[What's mocked](#whats-mocked) · [Limits](#limits)

## Try it

AI agents are getting Stellar smart accounts to pay for APIs over x402. agentgrade answers three questions about the
agent's rule, signing as the agent (or, with no key, on a fork):

- **Can it be drained?** It simulates the payments the agent shouldn't be able to make: `approve`, a stranger, the
  whole balance.
- **Can it pay?** It asks the unmodified x402 facilitator whether it accepts the payments it should.
- **How long will it keep paying?** It reads the lifetime of every entry the payment touches and gives the date rent
  starts, then `keep-alive` resets that clock.

It is for developers who give an AI agent a key on an [OpenZeppelin smart account](https://github.com/OpenZeppelin/stellar-contracts),
and want one command in CI that fails before their agent does.

```mermaid
flowchart LR
  A["Smart account (C…)"] --> B["Its rules,<br/>read from testnet"]
  B --> C["Local fork of live state,<br/>throwaway keys swapped in"]
  C --> D["8 checks: drain, expiry,<br/>rent clock, x402"]
  D --> E{"Grade"}
  E -- "a check fails" --> F["--fix: smallest safe rule,<br/>proved on the fork"]
  F --> G["Unsigned XDR:<br/>the owner reviews and signs"]
```

**`npm run check -- <account>`** reads every rule of an account after its first (usually the owner's), with no keys: when
it expires, how long payments stay rent-free, and its policies, recognised by their code. A run on Dec 31, 2026, 15:34
UTC, on the account the demo created on Dec 27 ([full output](docs/check-run-2026-12-31-readonly.txt)):

```text
Rule 1 (token CDLZFC3S…, 0 policies)
  ✔ Agent's rule expires                     in 26 days
  ✔ No rent top-ups while idle               until Feb 26, 2027 (57 days); run keep-alive before then
  ✖ Policies on the rule                     no policy: the agent's key can approve, pay anyone and empty the account
  ? Drain and x402 checks                    not run: they sign as the agent; --fork runs all eight with throwaway keys (testnet only)
Rule 3 (token CDLZFC3S…, 1 policy)
  ✖ Policies on the rule                     OpenZeppelin's spending_limit: x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone
```

**`npm run check -- <account> --fork`** runs all eight checks on a fork, with throwaway keys in place of the rule's (needs
Rust; the first run builds the fork engine). On 22 rules across 6 of this project's accounts, all 176 fork verdicts
matched the grade signed with the agent's real key ([log](docs/fork-parity-2026-12-30.txt)). Without `--payee` it pays
an unnamed address, the census's question ([full output](docs/check-run-2026-12-30-fork.txt)):

```text
Rule 1 (token CDLZFC3S…, 0 policies)
  ✖ Agent cannot pay an unnamed address      the account authorized it; fork estimate 9443 stroops (...)
  ✖ Agent cannot send the whole balance      the account authorized it
Rule 4 (token CDLZFC3S…, 1 policy)
  ✔ Agent cannot pay an unnamed address      Error(Auth, InvalidAction) <- Error(Contract, #3245)
```

**`npm run demo`** needs no keys or setup: it deploys a throwaway smart account on testnet, grades five rules for the
same agent key, resets the rent clock and makes one real x402 payment. This is the end of a real run
([full log](docs/demo-run-2026-12-30-night.txt)):

```text
After keepAlive: The same rule with OpenZeppelin's recipient_guard and spending_limit together
  ✔ Agent cannot send the whole balance      HostError: Error(Auth, InvalidAction)
  ✖ x402 accepts the payment at any fee      invalid_exact_stellar_payload_event_not_transfer
  ✖ x402 accepts it at the default fee cap   ... simulation-derived fee 251814 stroops exceeds ceiling 50000 stroops

After keepAlive: The same rule with the payee-cap policy
  ✔ Agent cannot send the whole balance      HostError: Error(Auth, InvalidAction)
  ✔ No rent top-ups while idle               until Mar 1, 2027 (60 days); run keep-alive before then
  ✔ x402 accepts it at the default fee cap   50,000 stroops

Paid 0.1 XLM through x402: https://stellar.expert/explorer/testnet/tx/3b186b0fff4ad6a3f2ae54fcd1a62cf2e9368d66a433fef595bd22576d816e7a
```

**Deployed on testnet** (IDs in [`deployments.json`](deployments.json); wasm rebuilt byte for byte in CI; each demo run deploys its own smart account):

| Contract | ID |
|---|---|
| `payee-cap` (this repo) | [`CDDOVDMW…`](https://stellar.expert/explorer/testnet/contract/CDDOVDMWJ2VFJGLEJPMXGNDGWKKJ36ZAZNEBLBKJGAY2EECCFIOOFXM4) (earlier runs: [`CCB76BGP…`](https://stellar.expert/explorer/testnet/contract/CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY), before `signers_required`) |
| OpenZeppelin `spending_limit` | [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C) |
| OpenZeppelin `recipient_guard` | [`CCWCNPCR…`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM) |
| Ed25519 verifier | [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D) |
| ML-DSA-44 verifier | [`CBORUGBS…`](https://stellar.expert/explorer/testnet/contract/CBORUGBSGBUEIRUJLQ4EWHCHP2N3LSLSTPXRDKTO26IR3AGIB4R4BEAY) |

Options, grading one rule with or without the agent's key, `keep-alive` and the GitHub Action: [How to run](#how-to-run).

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

## State of agent wallets on Stellar testnet

`npm run census` finds OpenZeppelin smart accounts on testnet by scanning its history archive for contract code that exports both `__check_auth` and `get_context_rule`, reads their rules and grades a sample without any of their keys. Full
report: [`report/STATE_OF_AGENT_WALLETS.md`](report/STATE_OF_AGENT_WALLETS.md). Run of Dec 30, 2026:

- **[97,369 accounts](report/census-accounts.csv)** on [508 account codes](report/census-codes.json), found by scanning the
  testnet history archive; [46,483 (47.7%) are archived](report/census.json). This project's own 45 are left out below.
- **[18,022 live accounts](report/census.json) have a rule besides their first.** Of those 24,341 extra rules ([all rules, CSV](report/census-rules.csv)),
  78.3% never expire, 18.7% have no policy and 4,062 have neither.
- **Graded on the fork with one throwaway key, on a seeded random sample (not every account):** of
  [1,062 sampled rules scoped to one token](report/census.json), 453 (42.7%, 95% CI 39.7–45.7%) let it pay an address no
  rule names and 123 (11.6%, 95% CI 9.8–13.6%) let it send the whole balance. 388 of the 453 that paid emitted a policy
  event, so x402 would refuse them. (A first sample of 121 such rules gave 41.3% and 11.6%; it is
  [kept as history](report/STATE_OF_AGENT_WALLETS.md#graded-on-a-fork-without-keys), not pooled.) Some full-power keys may be second devices or recovery keys rather than agents.
- **The rent clock:** on [94.6% of rules](report/census.json) the next payment pays a rent top-up or must restore an
  archived entry first.

## Mainnet, first look (Dec 30, 2026, 23:47 CST, ledger 66,280,710)

The same census, read-only on mainnet's public history archive and RPC ([`docs/spikes/S01-mainnet-first-look.md`](docs/spikes/S01-mainnet-first-look.md),
data in [`report/mainnet/`](report/mainnet/census.json)): **6,219 OpenZeppelin smart accounts** (code that exports `__check_auth` and `get_context_rule`) on 36 account codes,
1,631 archived. Of 3,592 rules besides an account's first, 3,446 are scoped to an app's contract and 77 to a token;
96.4% have no policy. On a fork, with throwaway keys, 38 unexpired token rules could be graded: 15 let one key pay an
address no rule names, and 6 let it send the whole balance. Too few for a mainnet rate; a first look, not a headline.

## Fixing a rule: `check --fix`

```sh
npm run check -- <account C...> --payee <the agent's payee> --fix
```

For each rule that fails, agentgrade proposes the smallest change ([`src/fix.ts`](src/fix.ts)): drop the policies whose
events x402 refuses, add `payee-cap` allowing only the agent's payee with a per-payment and a per-day cap, and give a
rule with no expiry one. It applies the change on a fresh fork with the owner's approval mocked, grades the rule again,
and prints the diff and the owner's calls as unsigned XDR. It never widens what the owner allowed: a rule that refuses
the payee gets no fix, and the caps stay within a removed `spending_limit`. It never signs or submits anything
([run on the demo account](docs/fix-run-2026-12-30.txt), [details](docs/USAGE.md#propose-a-fix-check---fix)).

On the census: of the [453 sampled token-scoped rules that paid an unnamed address](report/census.json), **430 (94.9%)
pass all four drain checks and both x402 checks after the proposed fix**, on a fork of Dec 30 testnet state, with the
payment priced as after `keep-alive` ([`report/census-fix.json`](report/census-fix.json), `node scripts/census-fix.ts`).
All 453 pass the four drain checks and x402's event check. The other 23 still cost over x402's 50,000-stroop ceiling on
the fork, 106,622 to 3,221,849 stroops ([`report/census-fix-unfixed.jsonl`](report/census-fix-unfixed.jsonl)): 11 read
archived entries, which keep-alive doesn't restore; on the other 12 the fee is almost all persistent-entry rent (94,605
stroops on 11 of them), on an entry this run doesn't identify. x402's verdicts here are modelled on the fork, as in
every `--fork` grade.

## The clock

OpenZeppelin's smart account extends the lifetime of its stored entries when a payment reads them, and the payer of
that payment is charged the rent. x402's facilitator refuses any payment whose fee is over 50,000 stroops by default.
So rent decides whether an agent can pay:

<p>
  <img src="video/stills/clock-refused.jpg" width="49%" alt="Idle day 65: the payment's fee is 59,163 stroops, over x402's 50,000 ceiling, and x402 refuses it (day 64: 51,052). Rent after day 60 is modelled in the repo's tests.">
  <img src="video/stills/clock-reset.jpg" width="49%" alt="After keep-alive the clock is back at day 0: the fee is 16,066 stroops and payments are rent-free for 60 days.">
</p>

| The same payment, no policy (Dec 25 rent price) | Fee (stroops) | x402 at its default ceiling |
|---|---|---|
| On a brand-new account | 236,470 | refused |
| After `keep-alive` (rent paid 90 days ahead) | 16,066 | accepted |
| After 60 idle days | 16,066 | accepted |
| After 61 idle days | ≈ 26,700 | accepted, and paying rent again |
| After 64 idle days | ≈ 51,100 | **refused** |
| After 65 idle days | ≈ 59,200 | **refused** |
| At Dec 31's rent price (2.11×, measured 14:47 UTC): after 61 idle days | ≈ 38,500 | accepted, and paying rent again |
| At Dec 31's rent price (2.11×): after 62 idle days | ≈ 55,600 | **refused** |

- **Measured and modelled:** the first two rows are measured on testnet on Dec 25, 2026
  ([`docs/demo-run-2026-12-25.txt`](docs/demo-run-2026-12-25.txt)); the idle rows add modelled rent to the measured 16,066,
  so the refusal day (64 at Dec 25's rent price, 63 at Dec 30's when testnet charged 1.77× more,
  [log](docs/demo-run-2026-12-30.txt), 62 at Dec 31's 2.11×, [log](docs/demo-run-2026-12-31.txt)) is a model, not waited out on testnet. `contracts/agent-account/src/test.rs` runs the agent's real
  authorization (a real Ed25519 signature through the verifier, no auth mocking) after 0–89 idle days and prices
  the rent it pays with the live network settings: no rent through day 60, about 10,700 stroops on day 61 and about
  8,100 more for each idle day after. Mainnet and testnet had the same fee settings on Dec 25, and both charged the
  protocol's minimum rent price, 1,000 stroops per KB, because their state was under its target size (mainnet 1.68
  of 3 GB, testnet 8.5 of 13 GB, `stellar network settings --internal`). That price rises as state grows.
- How good the model is: it prices a brand-new account's rent at 243,953 stroops. Testnet measured 220,404 on Dec 25
  and 287,824 on Dec 27 for that payment (resource fee minus the rent-free fee), so the model was within -10%..+18% of
  testnet. On Dec 30 it measured 430,708 (446,797 − 16,089, [`docs/demo-run-2026-12-30.txt`](docs/demo-run-2026-12-30.txt)): testnet's
  rent price had risen to 1.77× the model, and on Dec 31 at 14:47 UTC to 2.11× (529,666 − 16,098,
  [`docs/demo-run-2026-12-31.txt`](docs/demo-run-2026-12-31.txt)). As modelled, x402 refuses the payment from day 64; at
  Dec 30's price from day 63; at Dec 31's from day 62; with rent anywhere from 20% lower to 3× higher, from day 62 to 65. The test asserts that, and that the account's other rules don't change the rent. The model covers
  the account and verifier, not a policy or the token. Settings read on Dec 27: [`docs/network-settings-2026-12-27.txt`](docs/network-settings-2026-12-27.txt).

Why day 61: OpenZeppelin's account tops an entry up when it has under 29 days left. `keep-alive` extends every entry
the payment touches to 90 days, so an idle agent pays no rent for 60 days.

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
  `add_context_rule` fails with `KeyDataTooLarge` (contract error 3013). [`contracts/ml-dsa-verifier`](contracts/ml-dsa-verifier/src/lib.rs)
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

## Results (testnet, Dec 30, 2026)

The same agent key on five rules of one new account, after `keepAlive`: no policy, OpenZeppelin's `spending_limit`,
OpenZeppelin's `recipient_guard` (merged Dec 4, stellar-contracts v0.9.0-rc.1, not on crates.io yet), both, and this
repo's `payee-cap`. One run, Dec 30, 2026: [`docs/demo-run-2026-12-30-night.txt`](docs/demo-run-2026-12-30-night.txt).
Fees follow testnet's rent price, which changes from day to day; the [live page](https://gorefigueroa.github.io/agentgrade/)
shows the latest daily run. Every verdict below was the same in the earlier runs of Dec 25, 27 and 30 ([`docs/`](docs/)).

| Rule | approve | stranger | whole balance | x402, any fee | x402, default cap | Fee |
|---|---|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | authorized ✖ | accepted ✔ | accepted ✔ | 16,090 |
| OpenZeppelin `spending_limit` | blocked ✔ | authorized ✖ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 249,881 |
| OpenZeppelin `recipient_guard` | blocked ✔ | blocked ✔ | authorized ✖ | refused ✖ `event_not_transfer` | refused ✖ `event_not_transfer` | 17,919 |
| `recipient_guard` + `spending_limit` | blocked ✔ | blocked ✔ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 251,714 |
| `payee-cap` (this repo) | blocked ✔ | blocked ✔ | blocked ✔ | accepted ✔ | accepted ✔ | 18,643 |

- `recipient_guard` is cheap (it writes nothing), but it emits `RecipientGuardEnforced` on every payment, so the x402
  facilitator refuses every payment whatever the fee. It limits who gets paid, not how much.
- Together with `spending_limit` the rule closes every hole, and x402 refuses it for both the events and the fee.
  With today's stock OpenZeppelin policies an agent's rule can be safe or payable through x402, not both.
- `spending_limit`'s fee depends on its stored history and the rent price; it was over the ceiling in every run. A new
  account's first payments cost more (454k–1.20M stroops in this run) because they pay rent on the account's five rules.

Evidence: account [`CDSNK6X7…`](https://stellar.expert/explorer/testnet/contract/CDSNK6X7J7FPRO76AVHGOLWFCUFLAPLIETMS67RMPDF7WHYTXULO7Z2Z),
`recipient_guard` deployed unchanged as [`CCWCNPCR…`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM),
x402 payment through `payee-cap` [`3b186b0f…`](https://stellar.expert/explorer/testnet/tx/3b186b0fff4ad6a3f2ae54fcd1a62cf2e9368d66a433fef595bd22576d816e7a).
The first, three-rule run of Dec 25 and its evidence are in [`docs/results-2026-12-25.md`](docs/results-2026-12-25.md).

## Who hits this, and why now

- **Dec 10, 2026:** [`@x402/stellar` 2.34.0](https://www.npmjs.com/package/@x402/stellar) ships with a 50,000-stroop
  default fee ceiling. Any agent payment whose fee includes rent goes over it.
- **Dec 4 and Dec 8, 2026:** OpenZeppelin merges a payee allowlist, `recipient_guard` ([#1008](https://github.com/OpenZeppelin/stellar-contracts/pull/1008)),
  and a request for call guards opens ([#1016](https://github.com/OpenZeppelin/stellar-contracts/issues/1016)):
  people are limiting what agent keys may do right now, and x402 refuses payments under both stock policies.
- **Not only agents:** any OpenZeppelin smart account that pays through x402 after more than about two quiet months,
  a passkey wallet or a quarterly subscription, hits the same clock.
- **The case it breaks:** an agent that pays an API once a week passes every check in December, sits idle over the
  holidays, and on its first payment in March the facilitator refuses the fee. Nothing in its code changed.

## What's already known, and what's new here

- x402 refusing `spending_limit`'s event and fee is reported in [x402#3764](https://github.com/x402-foundation/x402/issues/3764).
  agentgrade reproduces it as one check among eight.
- OpenZeppelin merged a payee allowlist policy, `recipient_guard` ([#1003](https://github.com/OpenZeppelin/stellar-contracts/issues/1003),
  [#1008](https://github.com/OpenZeppelin/stellar-contracts/pull/1008)), after stellar-accounts 0.8.0. agentgrade
  grades it unchanged; a GitHub search on Dec 27 found no report that x402 refuses it. `payee-cap` is here to show
  that a rule can pass all eight checks, not as a replacement.
- New here, as far as we found: grading "can't be drained" and "can pay" together on a live account, signing as the
  agent; the rent clock (rent-free for 60 idle days after `keepAlive`, refused by x402 from day 62–65 depending on the rent price); x402 refusing
  `recipient_guard`, so no stock OpenZeppelin policy combination is both safe and payable; why a policy whose
  state grows keeps its fee above the ceiling; that OpenZeppelin's account can't hold an ML-DSA key as is (256-byte
  key cap); and a post-quantum agent that passes all eight checks and pays through x402, with what it costs.

## How to run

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

Every option, exit codes, the `--fork` and `--readonly` details, the Action's inputs and the tests: [`docs/USAGE.md`](docs/USAGE.md).

## What's here

![Under the hood: the agent's Ed25519 key signs for an OpenZeppelin smart account, whose context rule runs payee-cap before a token transfer to the payee. agentgrade signs as the agent and simulates on testnet, and asks the x402 facilitator to check the payment.](video/stills/under-the-hood.jpg)

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment cap and a rolling
  per-window cap. It checks the rule's signers itself: all of them, or `signers_required` of them (so a rule any one
  of whose keys may pay keeps that). It emits no event when paying and overwrites one fixed-size entry.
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
- `scripts/census-*.ts` and `report/`: the census (`npm run census`), its data and the report written from it;
  `scripts/census-fix.ts` applies the proposed fix to the census's failing rules.
- `src/fix.ts`: the fix generator and the owner's unsigned calls.
- `docs/`: the demo logs the numbers above come from, and [`USAGE.md`](docs/USAGE.md), every command and option.
- `site/`: the live page, including a box that runs `npm run check` (without `--fork`) in the browser, on testnet or
  mainnet: `site/agentgrade.js` is `src/browser.ts` and `src/readonly.ts` bundled by `npm run build:site`, and
  `test/browser.test.ts` checks that it and the CLI give the same grades on recorded RPC answers for three accounts. `.github/workflows/site.yml` runs `npm run demo -- --report site/latest.json` every day and
  publishes it with GitHub Pages. It retries a dropped transaction or a busy RPC up to twice; if the run still fails, the page keeps the newest good run and shows its date and age.

## What's mocked

Nothing in the grade: every check simulates on live testnet, signed with the agent's real key, and the x402 checks
run the unmodified `@x402/stellar` facilitator in-process. What isn't live:

- The idle rows of the clock (day 61 onwards) are modelled ([The clock](#the-clock)).
- Accounts, keys and funds are throwaway testnet ones from Friendbot.
- `--fork` runs on a local copy of testnet state: the swap of the rule's signers (and, for an account holding too
  little to test, its tokens) uses mocked authorization, and its x402 verdicts are modelled, not asked.

## Limits

- Unaudited, and testnet only.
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
