# How agentgrade works

[Back to the README](../README.md)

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
UTC, on the account the demo created on Dec 27 ([full output](check-run-2026-12-31-readonly.txt)):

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
matched the grade signed with the agent's real key ([log](fork-parity-2026-12-30.txt)). Without `--payee` it pays
an unnamed address, the census's question ([full output](check-run-2026-12-30-fork.txt)):

```text
Rule 1 (token CDLZFC3S…, 0 policies)
  ✖ Agent cannot pay an unnamed address      the account authorized it; fork estimate 9443 stroops (...)
  ✖ Agent cannot send the whole balance      the account authorized it
Rule 4 (token CDLZFC3S…, 1 policy)
  ✔ Agent cannot pay an unnamed address      Error(Auth, InvalidAction) <- Error(Contract, #3245)
```

**`npm run demo`** needs no keys or setup: it deploys a throwaway smart account on testnet, grades five rules for the
same agent key, resets the rent clock and makes one real x402 payment. This is the end of a real run
([full log](demo-run-2026-12-30-night.txt)):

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

**Deployed on testnet** (IDs in [`deployments.json`](../deployments.json); wasm rebuilt byte for byte in CI; each demo run deploys its own smart account):

| Contract | ID |
|---|---|
| `payee-cap` (this repo) | [`CDDOVDMW…`](https://stellar.expert/explorer/testnet/contract/CDDOVDMWJ2VFJGLEJPMXGNDGWKKJ36ZAZNEBLBKJGAY2EECCFIOOFXM4) (earlier runs: [`CCB76BGP…`](https://stellar.expert/explorer/testnet/contract/CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY), before `signers_required`) |
| OpenZeppelin `spending_limit` | [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C) |
| OpenZeppelin `recipient_guard` | [`CCWCNPCR…`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM) |
| Ed25519 verifier | [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D) |
| ML-DSA-44 verifier | [`CBORUGBS…`](https://stellar.expert/explorer/testnet/contract/CBORUGBSGBUEIRUJLQ4EWHCHP2N3LSLSTPXRDKTO26IR3AGIB4R4BEAY) |

Options, grading one rule with or without the agent's key, `keep-alive` and the GitHub Action: [How to run](USAGE.md#at-a-glance).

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

## What's here

![Under the hood: the agent's Ed25519 key signs for an OpenZeppelin smart account, whose context rule runs payee-cap before a token transfer to the payee. agentgrade signs as the agent and simulates on testnet, and asks the x402 facilitator to check the payment.](../video/stills/under-the-hood.jpg)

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
- `docs/`: the demo logs the numbers above come from, and [`USAGE.md`](USAGE.md), every command and option.
- `site/`: the live page, including a box that runs `npm run check` (without `--fork`) in the browser, on testnet or
  mainnet: `site/agentgrade.js` is `src/browser.ts` and `src/readonly.ts` bundled by `npm run build:site`, and
  `test/browser.test.ts` checks that it and the CLI give the same grades on recorded RPC answers for three accounts. `.github/workflows/site.yml` runs `npm run demo -- --report site/latest.json` every day and
  publishes it with GitHub Pages. It retries a dropped transaction or a busy RPC up to twice; if the run still fails, the page keeps the newest good run and shows its date and age.

## What's mocked

Nothing in the grade: every check simulates on live testnet, signed with the agent's real key, and the x402 checks
run the unmodified `@x402/stellar` facilitator in-process. What isn't live:

- The idle rows of the clock (day 61 onwards) are modelled ([The clock](RENT_CLOCK.md#the-clock)).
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
