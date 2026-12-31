# Results and context

[Back to the README](../README.md)

## Results (testnet, Dec 30, 2026)

The same agent key on five rules of one new account, after `keepAlive`: no policy, OpenZeppelin's `spending_limit`,
OpenZeppelin's `recipient_guard` (merged Dec 4, stellar-contracts v0.9.0-rc.1, not on crates.io yet), both, and this
repo's `payee-cap`. One run, Dec 30, 2026: [`docs/demo-run-2026-12-30-night.txt`](demo-run-2026-12-30-night.txt).
Fees follow testnet's rent price, which changes from day to day; the [live page](https://gorefigueroa.github.io/agentgrade/)
shows the latest daily run. Every verdict below was the same in the earlier runs of Dec 25, 27 and 30 ([`docs/`](./)).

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
The first, three-rule run of Dec 25 and its evidence are in [`docs/results-2026-12-25.md`](results-2026-12-25.md).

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
