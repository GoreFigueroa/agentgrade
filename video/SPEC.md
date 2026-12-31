# agentgrade demo video v9: spec (Dec 30; v9: the fix with multi-signer support, 430 of 453; v8 added the fix scene and dropped rent)

v5 (Dec 28, 96.6 s) opened on the rent clock and showed real surfaces small in big frames. Reviewers skim hundreds of
videos: v6 must say everything in its first 5 seconds, muted, and then prove it with large real output.

## Three storylines (v6)

1. **The census (chosen).** Open on the finding: "4 in 10 agent-wallet rules we tested on Stellar let one key pay a
   stranger" → "agentgrade checks yours in one command. No keys needed." Then the two ways a wallet fails (drained /
   can't pay), the one-command keyless grade on a real account, the census numbers, the rent finding, post-quantum in
   one beat, close on the repo. Why: the number is news nobody else has, it is a reason to care before any product
   name, and the product is the answer to it in the same frame.
2. **Paste any address.** Open on a terminal: an address that isn't ours, `--fork`, eight checks in 8 seconds, three
   red. Then "we did this for a random sample of testnet" → census. Strong demo energy, but the first 5 seconds are a
   terminal: a tired reviewer reads code before they know why.
3. **Two ways to fail.** Open on the split: a drained vault beside a refused payment, "Safe and payable aren't the
   same test." Product, census, post-quantum. The v4/v5 thesis, clear but not new; the census becomes a late
   supporting beat instead of the hook.

Wording rule: the census FOUND 97,369 accounts and GRADED a seeded random sample of 1,062 token-scoped rules (v7; v6 had 121). Never
"every wallet", never "we graded testnet". The footnote carries the report's caveat that some keys may be devices or
recovery keys, not agents.

```text
GOAL:    a reviewer knows in 5 s what was found and what the tool does; leaves knowing it runs on any account, no keys.
OUTPUT:  HyperFrames 0.10.82, 1920x1080, 30 fps, ~88.6 s (scenes cut to Eric's VO, vo/words.json)
LOOK:    agentgrade's own: ground #141517, white dot grid (1.3 px every 40 px, .09) + vignette + grain, one faint tint
         per scene (green on the product, red on the failures). ink #f4f4f5, dim #9a9aa4, pass #3BD37A, fail #f87171.
         Titles Inter 500 72-96 px -0.03em; hero numbers Inter 500 220-300 px; data Geist Mono 500 28-34 px.
         Hairline line-art (1.8 px strokes, drawn on). Real surfaces (terminal, chart) fill 80-90% of frame width.
         Data text >= 28 px; only footnotes and chips 24-26 px.
MOTION:  arrive expo.out 0.5-0.8 s; strokes draw 0.6-0.9 s power2.inOut; exits power3.in 0.3 s; no bounce, no loops.
BANNED:  small text in a big empty frame; slow logo intro; a near-empty frame for more than 0.5 s; three cards in a row;
         "every wallet"; any number not in the sources below.
```

| # | Time | Scene | Shows | VO beat → visual |
|---|---|---|---|---|
| 1 | 0.0-10.2 | `v6hook` | "4 in 10" huge + the sentence; at 3.2 s the green-check line + command bar. Footnote with the sample. | everything readable by 5.0 s; "agent grade" 6.0 → check pulses |
| 2 | 10.2-24.4 | `v6modes` | split: left vault with 3 red wires (drained), right fee bar 237,967 vs 50,000 + x402 refusal codes | "Drained" 13.5, "can't pay" 18.8, "fee" 23.4 |
| 3 | 24.4-41.0 | `v6fork` | terminal at 90% width replays the real `--fork` run, 30 px mono, rows printing from 26.8 s; three ✖ rows light; 176 / 176 badge | "throwaway keys" 30.4, "fails three" 33.1, "176" 38.5 |
| 4 | 41.0-62.4 | `v6census` | 97,369 found → 1,062 graded; then horizontal bars of the 1,062 with the 388-of-453 split; caveat footnote | "97,000" 44.0, "thousand" 49.1, "four in ten" 51.1, "most of those" 58.2 |
| 5 | 62.4-74.4 | `v6pq` | 8 real ✔ rows of the ML-DSA-44 grade; fee bars 18,638 / 27,453 on a 50,000 scale; tx | "+47%" 76.4 |
| 6 | 74.4-82.4 | `v8fix` | real `--fix` lines (docs/fix-run-2026-12-30.txt, rule 3): the diff, then the after rows; 430 of 453 from report/census-fix.json | "fix" 1.4, "fork" 2.8, "430" 4.0, "453" 5.1 |
| 7 | 82.4-89.8 | `v6close` | close line, command, github.com/GoreFigueroa/agentgrade | URL holds 3 s |

## Sources (verify_text.py asserts every number, hash and address on screen against these)

- `../report/census.json` (re-run of Dec 30, 2026, ledger 6,527,891, seed 20261230; 2,600 sampled, 1,062 token-scoped) and `../report/STATE_OF_AGENT_WALLETS.md`
- `assets/runs/fork-grade-2026-12-30.txt`, `assets/runs/fork-grade-rule2-2026-12-30.txt`: `npm run grade -- … --fork`,
  no key set, captured Dec 30 for this video (read-only; 8 s wall time)
- `../docs/fork-parity-2026-12-30.txt` (176 same / 176; the signed rule-3 refusal codes and fee)
- `../docs/demo-run-2026-12-30-pq.txt` (post-quantum run, fees, tx)

## Real vs animation

Real, replayed: the terminal output (scene 3), the refusal codes and fees (2), every census number and bar length (4,
5), the post-quantum rows, fees and tx (6). Animation: the vault/key/gate line-art (2), the counters and bars growing.
Each scene carries one chip saying which.

Rent wording: no scene names a refusal day; the README dates it (day 63 at Dec 30's rent price, day 64 at Dec 25's). `verify_text.py` fails on an undated "day 65".
