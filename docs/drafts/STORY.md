# agentgrade: story (Dec 26 draft, for Jose to review)

Draft only. Nothing here is posted or submitted; Jose submits the DoraHacks page himself. Every claim matches the
code, the tests and the testnet runs in `docs/` (Dec 25–27, 2026).

## Positioning line

**Your agent's Stellar wallet passes every check today. Leave it idle, and by day 65 it can't pay.**

- **How (line 2):** agentgrade signs as your agent on a live testnet account, checks that it can't be drained and
  that x402 accepts its payments, and gives you the date its payments start paying rent. `keep-alive` resets the
  clock.
- **Primary CTA:** `npm ci && npm run demo`. A judge can run it in two minutes with no keys.
- **Secondary CTA:** `npm run grade -- <account> --rule N --payee G… --min-runway 14`, weekly in CI.
- **Close:** "Safe today isn't payable on day 65. Grade it every week."

## The arc (60–90 s)

1. **Problem:** a developer gives an agent a key on an OpenZeppelin smart account, scoped to one token. That key can
   also `approve` a spender, pay anyone and empty the account (OpenZeppelin #1016, Dec 8, 2026).
2. **Shift:** x402 has a Stellar package (`@x402/stellar`, 2.34.0 on Dec 10, 2026), so agents pay per request from
   these accounts.
3. **Known insight, cited:** a spending policy can make the wallet unable to pay. x402 refuses
   `spending_limit`'s event and fee (x402#3764).
4. **New insight:** rent is a clock. A new account's first payment costs 236,470 stroops, almost all of it rent;
   x402's ceiling is 50,000. `keepAlive` pays rent 90 days ahead, so payments are rent-free for 60 idle days. From
   day 61 rent comes back (about 10,700 stroops on day 61, then about 8,100 more each day), and x402 refuses the
   payment from day 64–65.
5. **Product:** `grade` (eight checks, the rent date, `--min-runway` for CI) and `keep-alive` (resets the clock;
   anyone can pay for it). `payee-cap` shows a rule can pass all eight checks.
6. **Proof:** the Dec 25 runs in `docs/` (XLM and USDC, real x402 payments) and the rent tests in
   `contracts/agent-account/src/test.rs`.
7. **CTA:** clone, `npm ci && npm run demo`.

## Video voiceover (v5)

Changed from v4: hook, unpayable, proof (now the clock) and close. Pronunciation: "x402" as "x four-oh-two",
"agentgrade" as "agent grade".

| Scene | Line |
|---|---|
| hook | Your agent's Stellar wallet passes every check today. By day sixty-five, it can't pay. |
| drain | With a token rule and no policy, the agent can approve a spender, pay a stranger, or send the whole balance. |
| unpayable | OpenZeppelin's stock spending limit is safer. But its fee is over x four-oh-two's ceiling, and it emits an event x four-oh-two won't accept. So every payment is refused. |
| title | So I built agent grade: a preflight for agent wallets. |
| grade | It signs as the agent and checks eight things on testnet. No policy: drainable. The stock policy: x four-oh-two refuses it. Payee cap passes all eight. |
| proof | Here's a real x four-oh-two payment on testnet. |
| clock | But rent is a clock. After keep alive, payments are rent-free for sixty idle days. On day sixty-one, rent comes back. By day sixty-five, the fee passes x four-oh-two's ceiling, and the agent can't pay. Agent grade gives you the date, and keep alive resets it. |
| hood | Under the hood: OpenZeppelin smart accounts, a Soroban policy with a rolling window, and the facilitator's own checks. |
| close | Safe today isn't payable on day sixty-five. Grade it every week. |

## DoraHacks description (draft)

**agentgrade: your agent's Stellar wallet passes every check today. Leave it idle, and by day 65 it can't pay.**

AI agents are getting OpenZeppelin smart accounts on Stellar to pay for APIs over x402. agentgrade grades the
agent's rule on a live testnet account, signing as the agent:
- **Can it be drained?** It simulates `approve`, a payment to a stranger and a transfer of the whole balance.
- **Can it pay?** It asks the unmodified x402 facilitator to verify a normal payment, at any fee and at its default
  50,000-stroop ceiling.
- **How long will it keep paying?** It reads the lifetime of every entry the payment touches and gives the date rent
  starts.

Rent is the part nobody checks. A new account's first payment costs 236,470 stroops, almost all of it rent, so x402
refuses it. `keep-alive` pays rent 90 days ahead and the fee drops to 16,066. From day 61 rent comes back, and by
day 65 the fee passes the ceiling again (modelled in the repo's tests at today's network rent price: day 64 as
priced, and still day 64 or 65 with rent 20% lower or 25% higher). `grade --min-runway 14` fails your CI two weeks
before that, and `keep-alive` resets the clock; anyone can pay for it.

Also on testnet: a rule with no policy pays but can be drained. OpenZeppelin's stock `spending_limit` lets the agent
pay anyone, and x402 refuses its event (as x402#3764 reports). OpenZeppelin's new payee allowlist, `recipient_guard`
(merged Dec 4), is cheap (17,903) but emits an event on every payment, so x402 refuses it too, and alone it doesn't
cap the amount. With both stock policies the rule is safe and x402 refuses it twice over (172,348 stroops, events).
`payee-cap`, our reference policy, passes all eight checks (18,626) and settled real x402 payments in XLM and USDC.

- **Run it:** `npm ci && npm run demo`. Testnet only, no keys needed.
- **Grade your own rule:** `AGENT_SECRET=S… npm run grade -- <account> --rule N --payee G… --min-runway 14`.
- **Unfinished:** grading needs the agent's key, the day-64–65 figure is modelled from the account's rent (not a policy's or the
  token's), the x402 facilitator runs in-process with default settings, and the code is unaudited.

## Sources

- OpenZeppelin #1016, opened Dec 8, 2026: https://github.com/OpenZeppelin/stellar-contracts/issues/1016
- OpenZeppelin `recipient_guard`: https://github.com/OpenZeppelin/stellar-contracts/issues/1003 and
  https://github.com/OpenZeppelin/stellar-contracts/pull/1008
- x402#3764 (`event_not_transfer`, fees over the ceiling): https://github.com/x402-foundation/x402/issues/3764
- `@x402/stellar` 2.34.0, Dec 10, 2026, with the 50,000-stroop default `maxTransactionFeeStroops`:
  https://www.npmjs.com/package/@x402/stellar
- `stellar-accounts` 0.8.0, Oct 20, 2026: https://crates.io/crates/stellar-accounts/0.8.0
- Rent price: `stellar network settings --internal` on mainnet and testnet, Dec 25, 2026 (both at the 1,000
  stroops/KB minimum).
- Fees, verdicts and transactions: `docs/demo-run-2026-12-25.txt`, `docs/demo-run-2026-12-25-usdc.txt`,
  `docs/demo-run-2026-12-27.txt` (`recipient_guard`). Rent price re-read Dec 27: unchanged (both under target).
