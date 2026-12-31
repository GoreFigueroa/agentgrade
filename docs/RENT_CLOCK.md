# The rent clock

[Back to the README](../README.md)

## The clock

OpenZeppelin's smart account extends the lifetime of its stored entries when a payment reads them, and the payer of
that payment is charged the rent. x402's facilitator refuses any payment whose fee is over 50,000 stroops by default.
So rent decides whether an agent can pay:

<p>
  <img src="../video/stills/clock-refused.jpg" width="49%" alt="Idle day 65: the payment's fee is 59,163 stroops, over x402's 50,000 ceiling, and x402 refuses it (day 64: 51,052). Rent after day 60 is modelled in the repo's tests.">
  <img src="../video/stills/clock-reset.jpg" width="49%" alt="After keep-alive the clock is back at day 0: the fee is 16,066 stroops and payments are rent-free for 60 days.">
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
  ([`docs/demo-run-2026-12-25.txt`](demo-run-2026-12-25.txt)); the idle rows add modelled rent to the measured 16,066,
  so the refusal day (64 at Dec 25's rent price, 63 at Dec 30's when testnet charged 1.77× more,
  [log](demo-run-2026-12-30.txt), 62 at Dec 31's 2.11×, [log](demo-run-2026-12-31.txt)) is a model, not waited out on testnet. `contracts/agent-account/src/test.rs` runs the agent's real
  authorization (a real Ed25519 signature through the verifier, no auth mocking) after 0–89 idle days and prices
  the rent it pays with the live network settings: no rent through day 60, about 10,700 stroops on day 61 and about
  8,100 more for each idle day after. Mainnet and testnet had the same fee settings on Dec 25, and both charged the
  protocol's minimum rent price, 1,000 stroops per KB, because their state was under its target size (mainnet 1.68
  of 3 GB, testnet 8.5 of 13 GB, `stellar network settings --internal`). That price rises as state grows.
- How good the model is: it prices a brand-new account's rent at 243,953 stroops. Testnet measured 220,404 on Dec 25
  and 287,824 on Dec 27 for that payment (resource fee minus the rent-free fee), so the model was within -10%..+18% of
  testnet. On Dec 30 it measured 430,708 (446,797 − 16,089, [`docs/demo-run-2026-12-30.txt`](demo-run-2026-12-30.txt)): testnet's
  rent price had risen to 1.77× the model, and on Dec 31 at 14:47 UTC to 2.11× (529,666 − 16,098,
  [`docs/demo-run-2026-12-31.txt`](demo-run-2026-12-31.txt)). As modelled, x402 refuses the payment from day 64; at
  Dec 30's price from day 63; at Dec 31's from day 62; with rent anywhere from 20% lower to 3× higher, from day 62 to 65. The test asserts that, and that the account's other rules don't change the rent. The model covers
  the account and verifier, not a policy or the token. Settings read on Dec 27: [`docs/network-settings-2026-12-27.txt`](network-settings-2026-12-27.txt).

Why day 61: OpenZeppelin's account tops an entry up when it has under 29 days left. `keep-alive` extends every entry
the payment touches to 90 days, so an idle agent pays no rent for 60 days.
