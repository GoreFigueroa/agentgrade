# agentgrade demo video v2: spec (Dec 23)

v1 (Dec 19) read as generated: small text floating in a dark void, terminal dumps as the picture, nothing moving,
no identity. v2 gives it one consistent grammar: a ground that persists, real surfaces in framed windows, drawn line-art.
Motion and picture first; the voice is recorded after the cut is approved, then each scene is re-timed to it.

```text
GOAL:    a developer leaves knowing that a "safe" agent wallet can still be unable to pay, and that one command checks both.
OUTPUT:  HyperFrames 0.10.55, 1920x1080, 30 fps
TIME:    79 s x 30 = 2370 frames (scenes are timed to the recorded voiceover)
LOOK:    ground #141517 with a dotted perspective floor (dots rgba(255,255,255,.12) 1.6 px every 48 px, rotateX 62deg,
         masked to the lower 55%) and a 55% vignette; the ground never cuts between scenes.
         ink #f4f4f5, soft #b4b4bc, dim #9a9aa4, pass #3BD37A (only on passing checks and the one success per scene),
         fail #f87171 (only on failing checks), notes #a7ecc3 (Caveat 600, 38 px, -1deg).
         titles Space Grotesk 600 64 px, -0.03em, left 100 px; eyebrow Geist Mono 500 24 px, 0.14em caps with the green
         hairline square; body Geist 30-38 px; data Geist Mono 500 22-30 px.
         medium: hairline line-art (1.6 px strokes, drawn on with stroke-dashoffset) and real product surfaces
         (the terminal, stellar.expert) in framed windows with a 0 40px 80px -30px rgba(0,0,0,.8) shadow.
OBJECTS: the agent's key (a key glyph), the smart account (a vault door with a dial), the payee and a stranger
         (an address card each), the x402 facilitator (a gate), a fee bar against a ceiling line, the terminal window.
MOTION:  arrive expo.out 0.7-0.9 s; camera power2.inOut 1.2-1.6 s; exit power3.in 0.35 s; strokes draw 0.6-0.9 s
         power2.inOut; list stagger 0.07 s; per-word title blur-in 0.13 s, 0.07 s apart. No bounce, no loops.
SHOTS:   see the table below.
BANNED:  small text in the middle of an empty frame; terminal text as the whole picture; three cards in a row;
         every element fading and sliding up; titles that move after they land; glow orbs; logo in a corner.
QA:      2.0 (8 checks green), 12.0 (three red wires), 21.0 (fee bar at 845,475), 29.5 (wordmark), 44.0 (matrix done),
         53.5 (tx zoom), 66.5 (diagram complete), 76.0 (close line).
```

Honesty: every check, reason, fee and hash on screen is copied from `assets/demo-run-2026-12-19.txt` or
`assets/grade-run-2026-12-19.txt` (`verify_text.py` asserts it). Each scene carries one chip: "Real testnet run · Dec 19,
2026" over replayed terminal output and real results, "stellar.expert · testnet" over the screenshot, "Animation"
over the drawings, "Measured in the repo's tests" over the idle-rent timeline.

| # | Time | Scene | Hero move | Reads |
|---|---|---|---|---|
| 1 | 0.0-7.5 | `hook` | terminal types `npm run grade`, 8 checks land green, camera pushes onto them, "exit 0"; terminal blurs back, title per word | "Can't be drained. Can still pay." |
| 2 | 7.5-16.0 | `drain` | key → vault drawn; one green wire to the payee, then three red wires fire out (stranger, spender, whole balance) | "No policy: the agent can drain it." |
| 3 | 16.0-27.0 | `unpayable` | fee bar grows past the 50,000 ceiling to 845,475 (16.9x); the x402 gate stamps the error code; handwritten note | "The stock policy: x402 won't take the payment." |
| 4 | 27.0-32.0 | `title` | the check glyph draws, wordmark letters land | "agentgrade · a preflight for agent wallets" |
| 5 | 32.0-50.0 | `grade` | 8 x 3 matrix fills column by column; camera to OZ's red x402 rows with a note; pull back; payee-cap column lights | verdict pills, fees |
| 6 | 50.0-62.0 | `proof` | stellar.expert tx in a browser, push to Successful, then to the transfer call; carry across into the 90-day timeline | "Paid through x402." "No rent for 60 idle days." |
| 7 | 62.0-72.0 | `hood` | the diagram builds node by node with travelling packets; facts row | "Under the hood" |
| 8 | 72.0-79.0 | `close` | close line per word; command types; wordmark | "Safe and payable aren't the same test. Run both." |
