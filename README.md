# agentgrade

**You handed an AI agent a key to your Stellar wallet. Can that key pay a stranger? In 1,062 token rules we sampled on
testnet, 4 in 10 let one key pay a stranger.** Some of those keys may be a second device or a recovery key rather than
an agent.

Not another guard: agentgrade audits the agent wallets already on chain. Paste any Stellar smart account and see what
its agent key can really do. No keys.

### → [Check any account now, in your browser](https://gorefigueroa.github.io/agentgrade/#check) (testnet or mainnet, about 10 s, nothing to install)

- **Measured, not asserted.** In a seeded random sample of 1,062 rules that let a key spend one token, 453 (42.7%,
  95% CI 39.7–45.7%) let one key pay an address the wallet never listed, and 123 (11.6%) let it empty the wallet. Some
  of those keys may be a second device or a recovery key rather than an agent ([census](docs/CENSUS.md) of 97,369
  OpenZeppelin smart accounts, Dec 30, 2026).
- **Keyless, on live state.** It reads public RPC; `--fork` runs all eight checks on a local fork of testnet with
  throwaway keys. All 176 fork verdicts matched the grade signed with the real key
  ([parity run](docs/fork-parity-2026-12-30.txt)).
- **Fixes, not just flags.** `check --fix` proposes the smallest change that passes, proved on the fork, as unsigned XDR
  the owner signs. It never widens what the owner allowed; 430 of the 453 pass every drain and x402 check after it
  ([fix](docs/FIX.md)).

**▶ [Watch the 90-second demo video](https://youtu.be/2Z-QgGpOwgA)** ·
**[Live results, re-run on testnet every day](https://gorefigueroa.github.io/agentgrade/)** ·
[![ci](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml/badge.svg)](https://github.com/GoreFigueroa/agentgrade/actions/workflows/ci.yml)  
112 tests (TypeScript + Rust) · all 6 contracts rebuilt from source and compared byte for byte in CI · Apache-2.0

## Who it's for

- **Teams building agent wallets** on OpenZeppelin `stellar-accounts`: the GitHub Action (`action.yml`) fails the
  build when an agent's rule fails a check, or when its rent comes due within 14 idle days.
- **Owners handing an agent a key:** paste the account, see what the key can do today, sign the proposed fix.
- **Auditors and ecosystem researchers:** the census scripts and data (`scripts/census-*.ts`, `report/`) re-run on
  testnet or mainnet.

## How it works

agentgrade reads every context rule of a smart account from public RPC and recognises each policy by its code. Read
only, it grades expiry, the rent clock and the policies. With `--fork` it copies live state locally, swaps in
throwaway keys and signs as the agent: can it pay a stranger, approve a spender, send the whole balance, and will the
unmodified x402 facilitator accept its payment? When a check fails, `--fix` proposes the smallest safe change.

```mermaid
flowchart LR
  A["Smart account (C…)"] --> B["Its rules,<br/>read from testnet"]
  B --> C["Local fork of live state,<br/>throwaway keys swapped in"]
  C --> D["8 checks: drain, expiry,<br/>rent clock, x402"]
  D --> E{"Grade"}
  E -- "a check fails" --> F["--fix: smallest safe rule,<br/>proved on the fork"]
  F --> G["Unsigned XDR:<br/>the owner reviews and signs"]
```

## How to run it yourself (5 minutes)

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

**3. `npm run verify`** (about 2–2.5 min the first time with Rust installed, most of it building the fork engine;
under a minute after that). Runs the TypeScript tests, the typecheck, the contract tests, the check above, and the
same check with all eight checks on a fork, paying the demo agent's own payee so every rule is fully graded. Without
Rust the two Rust steps print SKIP. It ends with:

```text
TypeScript tests (offline)                              PASS    73 passed, 0 failed; exit 0
Typecheck                                               PASS    exit 0
Contract tests (cargo test)                             PASS    39 passed; exit 0
Keyless check of the demo account (testnet, read-only)  PASS    5 rules read (expiry, rent, policies); .agentgrade/check-CDOKHZS2…-2026-12-31T191736.txt; exit 1 (some of its rules fail checks, as the README shows)
All eight checks on a fork, no keys (--fork)            PASS    5 rules: 5 fully graded; 2 pay a stranger; exit 1 (some of its rules fail checks, as the README shows)

PASS: 5 passed, 0 skipped, 0 failed
```

**No terminal?** The [live page](https://gorefigueroa.github.io/agentgrade/#check) runs step 2 in your browser with
the same code, on testnet or mainnet (the CLI also falls back to mainnet). Both leave the drain and x402 checks
ungraded, because they sign as the agent; `--fork` runs them with throwaway keys, on testnet only.

To see a real x402 payment as well, `npm run demo` (about 3 minutes) creates a throwaway account on testnet, grades five
rules and pays once ([what it prints](docs/HOW_IT_WORKS.md#try-it)).

![A terminal: npm run check --fork on a testnet smart account, with no keys. On a local fork with throwaway keys it grades 5 rules: the rule with no policy lets one key pay an unnamed address, approve a spender, pay a stranger and send the whole balance; the spending_limit rule lets it pay a stranger and x402 refuses its event; the payee-cap and recipient_guard rules refuse the unnamed address. Real output captured Dec 31, 2026 06:02 UTC (Dec 31, 00:02 CST), played 2x faster, opening on its final frame](docs/media/check-demo.gif)

Or open it in a GitHub Codespace (`.devcontainer/` installs Node 22 and the pinned Rust toolchain) and run `npm run verify`.

[![agentgrade demo video, opening frame: "4 in 10 agent-wallet rules we tested on Stellar let one key pay a stranger." agentgrade checks yours in one command, no keys needed. 453 of 1,062 token-scoped rules, seeded random sample, Stellar testnet, Dec 30, 2026. Click to watch the demo video.](video/stills/hero.jpg)](https://youtu.be/2Z-QgGpOwgA)


**Terms.** *Smart account*: a Stellar wallet that is a contract ([OpenZeppelin's](https://github.com/OpenZeppelin/stellar-contracts)).
*Rule*: a setting on it that says which key may spend which token; a *policy* adds limits (a cap, a payee list).
*x402*: an HTTP payment protocol; its *facilitator* refuses fees over 50,000 stroops (0.005 XLM) by default.
*Rent*: what Stellar charges to keep a stored entry alive. *Fork*: a local copy of live testnet state. *Unnamed address*:
one no rule of the wallet lists.

## What it found

Every number links to the committed file it comes from.

| Result | Number | Evidence |
|---|---|---|
| OpenZeppelin smart accounts on testnet (census, Dec 30, 2026) | 97,369 on 508 account codes | [`report/census-accounts.csv`](report/census-accounts.csv), [census](docs/CENSUS.md) |
| Sampled token-scoped rules where one key pays an address no rule names | 453 of 1,062 (42.7%, 95% CI 39.7–45.7%) | [`report/census.json`](report/census.json) |
| ... and where it sends the whole balance | 123 (11.6%, 95% CI 9.8–13.6%) | [`report/census.json`](report/census.json) |
| Of those 453, passing all drain and x402 checks after `check --fix` (on a fork) | 430 (94.9%) | [`report/census-fix.json`](report/census-fix.json), [fix](docs/FIX.md) |
| Keyless fork verdicts that matched the grade signed with the real key | all 176 (22 rules, 6 accounts) | [`docs/fork-parity-2026-12-30.txt`](docs/fork-parity-2026-12-30.txt) |
| Five ways to give one agent a token, graded live on one account: rules that pass all 8 checks | 1 of 5 (`payee-cap`) | [`docs/demo-run-2026-12-30-night.txt`](docs/demo-run-2026-12-30-night.txt), [results](docs/RESULTS.md) |
| Idle days before x402 refuses an agent's payment for rent (modelled) | 64 at Dec 25's rent price, 62 at Dec 31's | [`docs/demo-run-2026-12-31.txt`](docs/demo-run-2026-12-31.txt), [the clock](docs/RENT_CLOCK.md) |
| Post-quantum (ML-DSA-44) agent vs Ed25519, fee per payment | 27,453 vs 18,638 stroops (+47%), both 8/8 | [`docs/demo-run-2026-12-30-pq.txt`](docs/demo-run-2026-12-30-pq.txt), [post-quantum](docs/POST_QUANTUM.md) |
| Mainnet first look: OpenZeppelin smart accounts; graded token rules paying an unnamed address | 6,219; 15 of 38 (too few for a rate) | [`report/mainnet/census.json`](report/mainnet/census.json), [census](docs/CENSUS.md#mainnet-first-look-dec-30-2026-2347-cst-ledger-66280710) |

## Contract IDs & transactions

All on Stellar testnet; open any of them on the explorer. The contracts' wasm hashes are in
[`deployments.json`](deployments.json), and CI rebuilds all six from source and compares them byte for byte.

| What | ID or hash | Evidence |
|---|---|---|
| Demo smart account (the one `npm run check` reads above) | [`CDOKHZS2…UUMDL`](https://stellar.expert/explorer/testnet/contract/CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL) | [`docs/demo-run-2026-12-27.txt`](docs/demo-run-2026-12-27.txt) |
| Its agent paying 0.1 XLM through x402, Dec 28 04:33 UTC | [`a5c52549…8e5911`](https://stellar.expert/explorer/testnet/tx/a5c52549b8035017e40ee397bb396f009dff5062de04e061787f3167038e5911) | same file |
| Its `keep-alive` extending 7 entries' rent | [`71be7254…3b75e4`](https://stellar.expert/explorer/testnet/tx/71be7254ba286c0a8866d25ad45a9e500ae79f350c6d1ba4ab041c79ad3b75e4) | same file |
| Post-quantum agent paying through x402, signed with ML-DSA-44 | [`5b9cf4c9…874eb7`](https://stellar.expert/explorer/testnet/tx/5b9cf4c9f1a23a89137e38a5d70a3bdc7eed2302512b3e1614b3269267874eb7) | [`docs/demo-run-2026-12-30-pq.txt`](docs/demo-run-2026-12-30-pq.txt) |
| `payee-cap` policy (this repo) | [`CDDOVDMW…OFXM4`](https://stellar.expert/explorer/testnet/contract/CDDOVDMWJ2VFJGLEJPMXGNDGWKKJ36ZAZNEBLBKJGAY2EECCFIOOFXM4) | [`deployments.json`](deployments.json) |
| ML-DSA-44 verifier (this repo) | [`CBORUGBS…4BEAY`](https://stellar.expert/explorer/testnet/contract/CBORUGBSGBUEIRUJLQ4EWHCHP2N3LSLSTPXRDKTO26IR3AGIB4R4BEAY) | same |
| Ed25519 verifier (OpenZeppelin) | [`CAZ7NS6U…MRUM2D`](https://stellar.expert/explorer/testnet/contract/CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D) | same |
| OpenZeppelin `spending_limit` / `recipient_guard`, as graded | [`CAMFMIHZ…JNH3C`](https://stellar.expert/explorer/testnet/contract/CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C) / [`CCWCNPCR…LGPFGM`](https://stellar.expert/explorer/testnet/contract/CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM) | same |

## What's mocked / limits

- **Not mocked:** the full grade simulates on live testnet signed with the agent's real key, and the x402 checks run
  the unmodified `@x402/stellar` facilitator in-process.
- **Mocked or modelled:** `--fork` swaps the rule's signers with mocked authorization and models the x402 verdicts;
  the rent clock after idle day 60 is modelled from live fee settings; keys and funds are throwaway Friendbot ones.
- **Limits:** unaudited. The fork and the fix run on testnet only; mainnet is read-only. The facilitator runs with its
  default 50,000-stroop fee ceiling. Full list: [what's mocked and limits](docs/HOW_IT_WORKS.md#whats-mocked).

## Prior work

Built on OpenZeppelin [`stellar-accounts`](https://github.com/OpenZeppelin/stellar-contracts) (the smart account, its
`spending_limit` and `recipient_guard` policies and the Ed25519 verifier, unchanged inside thin deployable wrappers),
`@x402/stellar`, `@stellar/stellar-sdk`, `soroban-sdk`, `soroban-env-host` (under the fork engine) and
`@noble/post-quantum`. The rest (grader, fork engine, `--fix`, census, `payee-cap`, the ML-DSA-44 verifier, the site)
was written for this hackathon; the first commit is Dec 16, 2026 (`git log --reverse`).

## Go deeper

- [How it works](docs/HOW_IT_WORKS.md): the three questions, the eight checks, what's in the repo, what's mocked, limits
- [How to run](docs/USAGE.md): every command and option, `--fork`, `--readonly`, the GitHub Action, the tests
- [The census](docs/CENSUS.md): agent wallets on Stellar testnet, and the mainnet first look
- [Fixing a rule](docs/FIX.md): `check --fix` and its result on the census
- [The rent clock](docs/RENT_CLOCK.md): why an idle agent gets refused by x402, measured and modelled
- [Post-quantum agents](docs/POST_QUANTUM.md): an ML-DSA-44 agent that pays through x402
- [Results and context](docs/RESULTS.md): the five-rule results table, who hits this, what's known and what's new
- [Full census report](report/STATE_OF_AGENT_WALLETS.md)

## License

Apache-2.0 (`LICENSE`). The OpenZeppelin `stellar-accounts` code compiled into `wasm/` is MIT (`NOTICE`).
