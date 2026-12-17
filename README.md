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

The demo deploys a fresh smart account, gives one agent key three rules, and grades each by simulation. It then makes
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
| x402 accepts the payment at any fee | the unmodified `@x402/stellar` 2.34.0 facilitator verifies it with no fee ceiling. A failure here means x402 never accepts it, for example because a policy emits an event |
| x402 accepts it at the default fee cap | the same facilitator verifies it at its default 50,000-stroop ceiling. A failure here can be rent, which `keepAlive` fixes |

## Results (testnet, Dec 16, 2026)

The same agent key, on three rules of one new account. Fees are the payment's resource fee in stroops, after
`keepAlive`.

| Rule | approve | stranger | x402, any fee | x402, default cap | Fee |
|---|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | accepted ✔ | accepted ✔ | 16,161 |
| OpenZeppelin `spending_limit` (stellar-accounts 0.8.0, stock) | blocked ✔ | authorized ✖ | refused ✖ `event_not_transfer` | refused ✖ | 591,617 |
| `payee-cap` (this repo) | blocked ✔ | blocked ✔ | accepted ✔ | accepted ✔ | 18,618 |

- With no policy the agent pays, and it can also drain the account.
- OpenZeppelin's `spending_limit` stops `approve` and caps the amount. It doesn't restrict the recipient, so the
  agent can send its whole allowance to anyone. Every payment emits `SpendingLimitEnforced`, and the x402
  facilitator refuses any event that isn't the transfer. The payment also costs about 12× the ceiling: each payment
  appends to a stored history, and the added bytes pay rent for the entry's whole remaining lifetime
  (`contracts/oz-spending-limit/src/test.rs` pins this). So that cost never falls, and a longer lifetime makes it
  higher.
- `payee-cap` closes both holes for about 2,500 more stroops than no policy.
- On a new account, every rule fails the default cap: the first payment costs 1.1–2.2 million stroops. That's rent,
  not the policy, and `keepAlive` pays it ahead of time.

Evidence from the run above:

- Account: [`CBMZUPDQ…`](https://stellar.expert/explorer/testnet/contract/CBMZUPDQOWBQNK4MALIWLK36YKRPAWSSRSRZM52NMBJX33F7W4BEMHKE)
- `keepAlive`: [`e90944ed…`](https://stellar.expert/explorer/testnet/tx/e90944edda1e2cfa14dc1f65b76313c0143ab631964d797742fe3f7169fc9a72), [`5702e6bb…`](https://stellar.expert/explorer/testnet/tx/5702e6bb32db0f8acd2354fc6c9086379d7a24de0f1a2bc09427c59b32c342d8), [`c6dd8686…`](https://stellar.expert/explorer/testnet/tx/c6dd86864c60ed712326f036066375e04d4d8a956c2818945879cf426d6d5a86)
- x402 payment through `payee-cap`: [`692e5ca4…`](https://stellar.expert/explorer/testnet/tx/692e5ca46fed35447ef4b581c830136fe468ae134bb31beb75779f0790d98757)
- `payee-cap` policy: [`CAJ7CIOE…`](https://stellar.expert/explorer/testnet/contract/CAJ7CIOEOKB2JDPBSNA7WHCGGFTCPKMFFHFUD3KHZZEYUORIMZKS2HAB)
- OpenZeppelin `spending_limit`, deployed unchanged: [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C)
- Ed25519 verifier: [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D)

**Why a new account can't pay.** The account extends the lifetime of its stored entries when it reads them, and the
payer is charged that rent. `keepAlive` pays it ahead of time. Anyone can call it, with no access to the account.

**`keepAlive` and policies whose state grows.** `keepAlive` extends entries to 90 days. A policy that writes a fixed
amount of data (like `payee-cap`) then pays no rent at all. A policy that grows its state pays rent on every payment
in proportion to that lifetime, about 3× more at 90 days than at 30.

## What's here

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment and a per-window
  cap. It emits no event when paying and overwrites one fixed-size entry.
- `contracts/oz-spending-limit`: OpenZeppelin's stock `spending_limit` policy, unchanged, wrapped to deploy.
- `contracts/agent-account`, `contracts/ed25519-verifier`: OpenZeppelin `stellar-accounts` 0.8.0, wrapped to deploy.
  That release requires `soroban-sdk` 28, so the contracts use 28 rather than 30.
- `wasm/`: the built contracts, as deployed. `stellar contract build` rebuilds them into `target/`.
- `src/`: the grader, the account signer, `keepAlive`, and the deploy-if-missing step.

## Limits

- Unaudited, and testnet only.
- The cap window is fixed, not rolling. Around a window restart an agent can spend up to twice the window cap.
- The x402 facilitator runs inside the demo process, with its default settings. It isn't a hosted service.
- The CLI only grades the account the demo creates. Grading any account by address isn't built yet.
- Not built yet: checks for expired sessions, caps and idle accounts, grading OpenZeppelin's other stock policies
  (`simple_threshold`, `weighted_threshold`), and a post-quantum owner key.
