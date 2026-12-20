# agentgrade demo video: spec (draft, Dec 19)

64 s, 1920×1080, 30 fps. English. Rebuild: `./make_vo.sh` (placeholder voice), `python3 -I build_scenes.py`,
`npx hyperframes check`, `npx hyperframes render`. Captions: `agentgrade-demo.en.srt`.

**Honesty:** every terminal line is generated from the logs of real testnet runs (`assets/*-run-2026-12-19.txt`), and
the video says once that the terminal is replayed from a real run. The x402 transaction is a live screenshot of
stellar.expert. The voice is a placeholder (macOS `say`) until the final voice is chosen.

| Time | Scene | Voice | What it proves | Criterion |
|---|---|---|---|---|
| 0–8 s | hook: the positioning line | VO1 | who it's for and why | Market fit |
| 8–15.5 s | problem: no policy, three drains authorized | VO2 | the risk is real, from the log | Market fit, Innovation |
| 15.5–26 s | cold: payee-cap is safe on a new account, but its fee is 2.1M vs the 50,000 ceiling | VO3 | the second, unobvious failure: rent | Innovation |
| 26–43 s | compare: three rules × eight checks after keepAlive | VO4 | the grader finds real problems, including OpenZeppelin's stock policy | Working, Innovation |
| 43–56 s | proof: keepAlive, the x402 payment, stellar.expert | VO5 | it works on Stellar for real | Working |
| 56–64 s | cta: `npm run grade` on the same account, 8 ✔, exit 0; close | VO6 | anyone can run it; one command | Working, Code quality |

Not done yet: final voice, music bed and SFX (sound pass), Spanish captions (not needed for this hackathon).
