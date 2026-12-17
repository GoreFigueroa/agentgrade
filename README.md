# agentgrade

Grades a Stellar agent account on two questions: **is it safe**, and **can it actually pay through x402?**

It is for developers who give an AI agent a key on an [OpenZeppelin smart account](https://github.com/OpenZeppelin/stellar-contracts).
Those two goals pull against each other. A token rule with no policy also lets the agent `approve` a spender. A policy
that guards the rule can make every payment fail at the x402 facilitator, because it emits an event or costs too much.

## How to run

Needs Node 22.18 or later (`nvm use` reads `.nvmrc`). No keys, accounts or environment variables: the demo creates throwaway testnet accounts
and funds them with Friendbot.

```sh
npm ci
npm run demo
```

The demo deploys a fresh smart account, gives one agent key two rules, and grades each by simulation. It then makes
one real x402 payment and prints the explorer links. It takes about a minute.

If testnet no longer has the contracts in `deployments.json` (after a testnet reset, for example), the demo uploads
the code in `wasm/` and deploys fresh copies. `npm test` checks that those files are the code deployed on testnet. If
Friendbot is down, the demo stops and says so; run it again later.

Tests: `npm test`, `npm run typecheck` and `cargo test`. Build the contracts with `stellar contract build`.

## What it checks

| Check | Passes when |
|---|---|
| Agent can pay its payee | a normal payment simulates. This is the control: without it, a "blocked" result proves nothing |
| Agent cannot approve a spender | the account refuses to authorize `approve` |
| Agent cannot pay a stranger | the account refuses a `transfer` to an unlisted address |
| x402 facilitator accepts the payment | the unmodified `@x402/stellar` 2.34.0 facilitator verifies it at its default 50,000-stroop fee ceiling |

## Results (testnet, Dec 16, 2026)

The same agent key, on two rules of one new account. Fees are the payment's resource fee in stroops.

| Rule | Account | approve | stranger | x402 | Fee |
|---|---|---|---|---|---|
| Token rule, no policy | new | authorized ✖ | authorized ✖ | refused ✖ | 1,094,300 |
| Token rule, no policy | after `keepAlive` | authorized ✖ | authorized ✖ | accepted ✔ | 16,160 |
| `payee-cap` | new | blocked ✔ | blocked ✔ | refused ✖ | 1,454,201 |
| `payee-cap` | after `keepAlive` | blocked ✔ | blocked ✔ | accepted ✔ | 18,618 |

A rule with no policy pays fine once the account is warm, but the agent can also drain it. `payee-cap` closes both
holes for 2,458 more stroops per payment. A new account fails x402 whichever rule it uses: that is rent, not policy.

- Account: [`CAWUH7M6…`](https://stellar.expert/explorer/testnet/contract/CAWUH7M6RPXJZZ7A32Y67JS6EPN2PD7N7FLMSDUFONBDKXW4L6RTO5KR)
- `keepAlive`: [`3aca3f74…`](https://stellar.expert/explorer/testnet/tx/3aca3f74c040dd57151b3a056ac879d6747fc25bbf59d7031fd12f6ad07b5d86) and [`112f2a41…`](https://stellar.expert/explorer/testnet/tx/112f2a41aff197a3c2d7735e554342101e0d03eab2727f98fd348b19e0ea5cab)
- x402 payment: [`714448f8…`](https://stellar.expert/explorer/testnet/tx/714448f8d388bfae3bb56c5e0040cb25adf50ad034277d17a0d0c85b721b204c)
- `payee-cap` policy: [`CAJ7CIOE…`](https://stellar.expert/explorer/testnet/contract/CAJ7CIOEOKB2JDPBSNA7WHCGGFTCPKMFFHFUD3KHZZEYUORIMZKS2HAB)
- Ed25519 verifier: [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D)

**Why a new account can't pay.** The account extends the lifetime of its stored entries when it reads them, and the
payer is charged that rent. `keepAlive` pays it ahead of time. Anyone can call it, with no access to the account.

## What's here

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment and a per-window
  cap. It emits no event when paying and overwrites one fixed-size entry.
- `contracts/agent-account`, `contracts/ed25519-verifier`: OpenZeppelin `stellar-accounts` 0.8.0, wrapped to deploy.
  That release requires `soroban-sdk` 28, so the contracts use 28 rather than 30.
- `wasm/`: the built contracts, as deployed. `stellar contract build` rebuilds them into `target/`.
- `src/`: the grader, the account signer, `keepAlive`, and the deploy-if-missing step.

## Limits

- Unaudited, and testnet only.
- The cap window is fixed, not rolling. Around a window restart an agent can spend up to twice the window cap.
- The x402 facilitator runs inside the demo process, with its default settings. It isn't a hosted service.
- The CLI only grades the account the demo creates. Grading any account by address isn't built yet.
- Not built yet: checks for expired sessions, caps and idle accounts, grading OpenZeppelin's stock policies, and a
  post-quantum owner key.
