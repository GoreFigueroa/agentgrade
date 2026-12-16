# agentgrade

Grades a Stellar agent account on two questions: **is it safe**, and **can it actually pay through x402?**

It is for developers who give an AI agent a key on an [OpenZeppelin smart account](https://github.com/OpenZeppelin/stellar-contracts).
Those two goals pull against each other. A token rule with no policy also lets the agent `approve` a spender. A policy
that guards the rule can make every payment fail at the x402 facilitator, because it emits an event or costs too much.

## How to run

Needs Node 22.18 or later. No keys, accounts or environment variables: the demo creates throwaway testnet accounts
and funds them with Friendbot.

```sh
npm ci
npm run demo
```

The demo deploys a fresh smart account, gives one agent key two rules, and grades each by simulation. It then makes
one real x402 payment and prints the explorer links.

Tests: `npm test`, `npm run typecheck` and `cargo test`. Build the contracts with `stellar contract build`.

## What it checks

| Check | Passes when |
|---|---|
| Agent can pay its payee | a normal payment simulates. This is the control: without it, a "blocked" result proves nothing |
| Agent cannot approve a spender | the account refuses to authorize `approve` |
| Agent cannot pay a stranger | the account refuses a `transfer` to an unlisted address |
| x402 facilitator accepts the payment | the unmodified `@x402/stellar` 2.34.0 facilitator verifies it at its default 50,000-stroop fee ceiling |

## Results (testnet, Dec 16, 2026)

| Rule | approve | stranger | x402 | Resource fee |
|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | refused ✖ | 1,062,110 |
| `payee-cap`, just created | blocked ✔ | blocked ✔ | refused ✖ | 1,411,354 |
| `payee-cap`, after `keepAlive` | blocked ✔ | blocked ✔ | accepted ✔ | 18,614 |

- Account: [`CAHEILB3…`](https://stellar.expert/explorer/testnet/contract/CAHEILB37IEIOOCDKX7E5PRYIA6PVOJC4ERZKCYBUN4R5SZHD6RBHWXZ)
- `keepAlive`: [`ac054df2…`](https://stellar.expert/explorer/testnet/tx/ac054df2f0d9915e039ead5f1b028b1ee615d92e0cb55f624a83f2bef2c6f9ae)
- x402 payment: [`e0cd6e78…`](https://stellar.expert/explorer/testnet/tx/e0cd6e7882223b4f2c5921df23b51a214bd36a85771ed67bd294f06775adb736)
- `payee-cap` policy: [`CAJ7CIOE…`](https://stellar.expert/explorer/testnet/contract/CAJ7CIOEOKB2JDPBSNA7WHCGGFTCPKMFFHFUD3KHZZEYUORIMZKS2HAB)
- Ed25519 verifier: [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D)

**Why a new account can't pay.** The account extends the lifetime of its stored entries when it reads them, and the
payer is charged that rent. `keepAlive` pays it ahead of time. Anyone can call it, with no access to the account.

## What's here

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment and a per-window
  cap. It emits no event when paying and overwrites one fixed-size entry.
- `contracts/agent-account`, `contracts/ed25519-verifier`: OpenZeppelin `stellar-accounts` 0.8.0, wrapped to deploy.
- `src/`: the grader, the account signer and `keepAlive`.

## Limits

- Unaudited, and testnet only.
- The cap window is fixed, not rolling. Around a window restart an agent can spend up to twice the window cap.
- The x402 facilitator runs inside the demo process, with its default settings. It isn't a hosted service.
- The CLI only grades the account the demo creates. Grading any account by address isn't built yet.
- Not built yet: checks for expired sessions, caps and idle accounts, grading OpenZeppelin's stock policies, and a
  post-quantum owner key.
