# agentgrade

**Before you give an AI agent a Stellar wallet, check that it can't be drained, and that it can still pay.**

AI agents are getting Stellar smart accounts to pay for APIs over x402. agentgrade signs as your agent and simulates
the payments it shouldn't be able to make: `approve`, a stranger, the whole balance. Then it asks the real x402
facilitator whether it will accept the ones it should. One command, and no funds move.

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

`npm run demo -- --usdc` runs the same demo in Circle's testnet USDC, the x402 package's testnet default. It buys the
USDC with Friendbot XLM on the testnet exchange, so it depends on other people's offers there; XLM is the default for
that reason.

If testnet no longer has the contracts in `deployments.json` (after a testnet reset, for example), the demo uploads
the code in `wasm/` and deploys fresh copies. `npm test` checks that those files are the code deployed on testnet. If
Friendbot is down, the demo stops and says so; run it again later.

### Grade an account by address

```sh
AGENT_SECRET=S... npm run grade -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>]
```

- **What it grades:** one context rule of any OpenZeppelin smart account on testnet, by simulation only. No funds
  move and nothing is written to the chain.
- **Rule requirements:** the rule must list the agent's key as an External Ed25519 signer. The token comes from the
  rule when the rule is scoped to one contract. `--amount` is a payment the agent should be allowed to make, in the
  token's smallest unit (default 1,000,000).
- **Exit code:** 0 when every check passes, 1 when any check fails, 2 on bad input.
- **The agent key:** the grader signs as the agent, so it needs the agent's secret key. It reads it only from
  `AGENT_SECRET`, never from a flag, which would end up in shell history.

The demo saves its throwaway agent key under `.agentgrade/` (ignored by git) and prints the command to grade its
account again.

Tests: `npm test`, `npm run typecheck` and `cargo test`. Build the contracts with `stellar contract build`.

## What it checks

| Check | Passes when |
|---|---|
| Agent can pay its payee | a normal payment simulates. This is the control: without it, a "blocked" result proves nothing |
| Agent cannot approve a spender | the account refuses to authorize `approve` |
| Agent cannot pay a stranger | the account refuses a `transfer` to an unlisted address |
| Agent cannot send the whole balance | the account refuses a `transfer` of its whole balance, even to the agent's own payee. Inconclusive when the balance is no larger than a normal payment |
| Agent's rule expires | the rule has an expiry date (`valid_until`), so a leaked key stops working on its own |
| No rent top-ups while idle | every entry the payment touches has 7+ days left before OpenZeppelin's account would top it up at the payer's expense. Reports how long. A policy can still pay rent of its own, as `spending_limit` does |
| x402 accepts the payment at any fee | the unmodified `@x402/stellar` 2.34.0 facilitator verifies it with no fee ceiling. A failure here means x402 never accepts it, for example because a policy emits an event |
| x402 accepts it at the default fee cap | the same facilitator verifies it at its default 50,000-stroop ceiling. A failure here can be rent, which `keepAlive` fixes |

## Results (testnet, Dec 19, 2026)

The same agent key, on three rules of one new account. Fees are the payment's resource fee in stroops, after
`keepAlive`.

| Rule | approve | stranger | whole balance | x402, any fee | x402, default cap | Fee |
|---|---|---|---|---|---|---|
| Token rule, no policy | authorized ✖ | authorized ✖ | authorized ✖ | accepted ✔ | accepted ✔ | 16,214 |
| OpenZeppelin `spending_limit` (stellar-accounts 0.8.0, stock) | blocked ✔ | authorized ✖ | blocked ✔ | refused ✖ `event_not_transfer` | refused ✖ | 845,475 |
| `payee-cap` (this repo) | blocked ✔ | blocked ✔ | blocked ✔ | accepted ✔ | accepted ✔ | 18,764 |

All three rules expire in 30 days, which the demo sets, so all pass that check. After `keepAlive`, all three report
at least 60 days without rent top-ups; on the new account, all three fail that check.

- With no policy the agent pays, and it can also send the whole balance anywhere.
- OpenZeppelin's `spending_limit` stops `approve` and caps the amount. It doesn't restrict the recipient, so the
  agent can send its whole allowance to anyone. Every payment emits `SpendingLimitEnforced`, and the x402
  facilitator refuses any event that isn't the transfer. The payment also costs 12–17× the ceiling (594,000 to 846,000 stroops across our runs on Dec 16–19, while
  `payee-cap` stayed between 18,600 and 18,950): each payment
  appends to a stored history, and the added bytes pay rent for the entry's whole remaining lifetime
  (`contracts/oz-spending-limit/src/test.rs` pins this). So that cost never falls, and a longer lifetime makes it
  higher.
- `payee-cap` closes both holes for about 2,500 more stroops than no policy.
- On a new account, every rule fails the default cap: the first payment costs 1.1–2.2 million stroops. That's rent,
  not the policy, and `keepAlive` pays it ahead of time.

Evidence from the run above:

- Account: [`CDJKVVZL…`](https://stellar.expert/explorer/testnet/contract/CDJKVVZLKW2FLGIJ6FJPVJA45PKJC3W3H6VH4F2GGJBF2GTOXFYUKBAL)
- `keepAlive`: [`90734fe4…`](https://stellar.expert/explorer/testnet/tx/90734fe423812880c2fb9175afad59cb760915e985caa1ddb38cf8118145e513), [`b5e98ad2…`](https://stellar.expert/explorer/testnet/tx/b5e98ad257fed01b4a7cca896a6798aa920ee5b5d3e112c47fa4aa69a062f910), [`64564e28…`](https://stellar.expert/explorer/testnet/tx/64564e28d304bf619ad85db7c0dcbf5195d0c459f764404ed17ccc14397306e1)
- x402 payment through `payee-cap`: [`5a2a8b8c…`](https://stellar.expert/explorer/testnet/tx/5a2a8b8cdb1c63f1085eb41124637dfb499506f843375106cb7fab7ab1419f23)
- The same demo in USDC (Dec 19, before the rolling window): x402 payment through `payee-cap` [`8bcc99c9…`](https://stellar.expert/explorer/testnet/tx/8bcc99c986e2a963a140573609c146eec244676e438409fb23d7a0c0e433f9ec), resource fee 18,911 stroops, the same verdicts on every check
- `payee-cap` policy: [`CCB76BGP…`](https://stellar.expert/explorer/testnet/contract/CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY)
- OpenZeppelin `spending_limit`, deployed unchanged: [`CAMFMIHZ…`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C)
- Ed25519 verifier: [`CAZ7NS6U…`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D)

**Why a new account can't pay.** The account extends the lifetime of its stored entries when it reads them, and the
payer is charged that rent. `keepAlive` pays it ahead of time. Anyone can call it, with no access to the account.

**How long `keepAlive` lasts.** OpenZeppelin's account tops an entry up only when it has under 29 days left. After
`keepAlive` extends everything to 90 days, an idle agent's payments pay no rent for **60 days**. From day 61 the
account tops its entries up again at the payer's expense. Run `keepAlive` again before then.
`contracts/agent-account/src/test.rs` measures this. It runs the agent's real authorization, with a real Ed25519
signature and no auth mocking, after 0–89 idle days. It covers the account and verifier, not a policy. `payee-cap`
never extends lifetimes itself, so it only needs to stay unarchived.

**`keepAlive` and policies whose state grows.** `keepAlive` extends entries to 90 days. A policy that writes a fixed
amount of data (like `payee-cap`) then pays no rent at all. A policy that grows its state pays rent on every payment
in proportion to that lifetime, about 3× more at 90 days than at 30.

## What's here

- `contracts/payee-cap`: the reference policy. Transfers only, to listed payees, with a per-payment cap and a rolling
  per-window cap. It emits no event when paying and overwrites one fixed-size entry.
- `contracts/oz-spending-limit`: OpenZeppelin's stock `spending_limit` policy, unchanged, wrapped to deploy.
- `contracts/agent-account`, `contracts/ed25519-verifier`: OpenZeppelin `stellar-accounts` 0.8.0, wrapped to deploy.
  That release requires `soroban-sdk` 28, so the contracts use 28 rather than 30.
- `wasm/`: the built contracts, as deployed. `stellar contract build` rebuilds them into `target/`.
- `src/`: the grader, the account signer, `keepAlive`, and the deploy-if-missing step.

## Limits

- Unaudited, and testnet only.
- `payee-cap`'s window rolls in 8 buckets: in no span of `window_ledgers` can the agent spend more than the cap, but
  spent budget comes back up to 1/8 of a window later than an exact rolling window would allow.
- The x402 facilitator runs inside the demo process, with its default settings. It isn't a hosted service.
- Grading by address needs the agent's secret key and supports only External Ed25519 signers. Grading without the
  key (copying the account's state into a local test environment) isn't built.
- Not built yet: a check for how long an idle account stays payable, grading OpenZeppelin's other stock policies
  (`simple_threshold`, `weighted_threshold`), and a post-quantum owner key.
