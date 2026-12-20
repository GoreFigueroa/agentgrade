# agentgrade: story draft (Dec 19, for Jose to review)

Draft only. Nothing here is posted or submitted. Every claim about the product matches the code and the testnet runs
in the README on Dec 16–19.

## Positioning line

**Before you give an AI agent a Stellar wallet, check that it can't be drained, and that it can still pay.**

## Hero (README opener, video title card, DoraHacks title and first sentence)

- **Line 1 (audience + shift):** AI agents are getting Stellar smart accounts to pay for APIs over x402. Check
  your agent's wallet before it spends.
- **Line 2 (how):** agentgrade signs as your agent and simulates the payments it shouldn't be able to make
  (`approve`, a stranger, the whole balance), then asks the real x402 facilitator whether it will accept the ones
  it should. One command, no funds move.
- **Primary CTA:** `npm run demo`. It's what a judge can do in one minute with no keys.
- **Secondary CTA:** `npm run grade -- <your account>`, the action for a developer with a real account.
- **Close:** "Safe and payable aren't the same test. Run both."

## The obvious entry, and how we differ

Most agent-payment entries build an agent wallet with spending limits, or an x402 paywall. We build neither. We
build the check that tells you whether a wallet like that is safe and can actually pay. We name only
OpenZeppelin's stock policies, factually. Other teams' products stay unnamed.

## The 60-second arc

1. **Problem:** a developer gives an agent a key on a smart account, scoped to one token. That key can also
   `approve` a spender, pay anyone, and empty the account. OpenZeppelin tracks this as an open feature request
   (#1016, Dec 8, 2026).
2. **Shift:** x402 now has a Stellar package (`@x402/stellar`, first release Mar 10, 2026; 2.34.0 on Dec 10, 2026),
   so agents can pay per request from these accounts.
3. **Insight:** the usual fix, a spending policy, can make the wallet unable to pay. The x402 facilitator refuses
   any payment that emits an event besides the transfer, and any payment over 50,000 stroops in resource fees. A
   new account is also over that ceiling, because of rent.
4. **Product:** agentgrade grades one agent rule on eight checks by simulation. It also ships `keepAlive`, which
   pays the rent ahead of time, and `payee-cap`, a reference policy that passes every check.
5. **Proof (testnet, README links):**

   | Rule | Safe? | x402? | Fee |
   |---|---|---|---|
   | No policy | ✖ approve, stranger, whole balance | ✔ | 16,161 |
   | OpenZeppelin `spending_limit` 0.8.0 | ✖ stranger | ✖ at any fee (`event_not_transfer`) | 594k–823k |
   | `payee-cap` | ✔ | ✔, settled in XLM and USDC | 18,618–18,911 |

   After `keepAlive`, an idle account pays no rent for 60 days, which a test measures.
6. **Why now:** `stellar-accounts` 0.8.0 shipped on Oct 20, 2026 and `@x402/stellar` 2.34.0 on Dec 10, 2026. Agent
   wallets are being set up on these two releases right now.
7. **CTA:** clone, `npm ci && npm run demo`.

## Video script (about 75 s, terminal plus captions; optional for the entry)

| Time | Screen | Voiceover |
|---|---|---|
| 0–8 s | Title card: the positioning line | "Before you give an AI agent a Stellar wallet, check two things: it can't be drained, and it can still pay." |
| 8–20 s | A smart account with an agent rule; the `approve` call | "A token rule with no policy lets the agent approve a spender, pay a stranger, or send everything." |
| 20–35 s | `npm run demo`, the "New account" block, x402 refused | "Add a policy, and x402 may refuse every payment. A new account fails too: rent pushes it past the 50,000-stroop ceiling." |
| 35–55 s | The "After keepAlive" block, three rules | "agentgrade signs as the agent and simulates. With no policy it pays but can be drained. OpenZeppelin's stock spending limit lets it pay a stranger, and x402 refuses its event at any fee. payee-cap passes all eight checks." |
| 55–65 s | "Paid 0.1 USDC through x402" plus the explorer page | "keepAlive pays the rent ahead of time. Then a real x402 payment settles for 18,911 stroops, and the account stays rent-free for 60 idle days." |
| 65–75 s | `npm run grade -- <account>`, exit code 0; closing card | "Grade your own agent's rule in one command. Safe and payable aren't the same test. Run both." |

## DoraHacks description (draft)

**agentgrade: check that an agent's Stellar wallet is safe and can pay through x402**

Before you give an AI agent a Stellar wallet, check that it can't be drained and that it can still pay. agentgrade
grades one agent rule of an OpenZeppelin smart account by simulation:
- **Safety checks:** can the agent `approve` a spender, pay a stranger, or send the whole balance?
- **x402 checks:** does the rule expire, and will the unmodified x402 facilitator accept the agent's payment, both
  at any fee and at its default ceiling?

On testnet, a rule with no policy pays but can be drained. OpenZeppelin's stock `spending_limit` (0.8.0) lets the
agent pay any recipient, and x402 refuses its payments at any fee because the policy emits an event. Our reference
policy, `payee-cap`, passes all eight checks and settles x402 payments in XLM and USDC for under 19,000 stroops.
`keepAlive` pays an account's rent ahead of time, so a new or idle account can pay at all. A test measures that this
lasts 60 idle days.

- **Run it:** `npm ci && npm run demo`. Testnet only, no keys needed.
- **Grade your own rule:** `npm run grade -- <account> --rule N --payee G…`.
- **Unfinished:** grading needs the agent's key; the cap window is fixed, not rolling; the code is unaudited.

## Consistency check

These still need to match once Jose approves the line:
- **README:** the opener still says "Grades a Stellar agent account on two questions". Replace it with Line 1 and
  Line 2 above.
- **Not written yet:** the video, and the DoraHacks page, which Jose submits himself.

## Sources

- OpenZeppelin issue #1016, "call guard policy, function allowlist and argument pinning for `CallContract` rules",
  opened Dec 8, 2026: https://github.com/OpenZeppelin/stellar-contracts/issues/1016
- `@x402/stellar` on npm: first release Mar 10, 2026; 2.34.0 on Dec 10, 2026. The 50,000-stroop default
  (`maxTransactionFeeStroops`) and the testnet USDC address are in the package source:
  https://www.npmjs.com/package/@x402/stellar
- `stellar-accounts` 0.8.0 on crates.io, Oct 20, 2026: https://crates.io/crates/stellar-accounts/0.8.0
- Every fee, verdict and transaction: the README results section (testnet runs, Dec 16–19, 2026).
