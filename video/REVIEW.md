# Review, v2 motion cut (Dec 23, silent)

- Creative call: one consistent grammar (dotted floor, eyebrow + Space Grotesk title, hairline drawings drawn on,
  real surfaces in framed windows, handwritten notes, honesty chips), not a new style.
- Measured: `hyperframes check` passes with no warnings; `verify_text.py` asserts the 3 x 8 grade matrix and every fee,
  hash and reason on screen against the Dec 19 logs (it caught a wrong cell during the build). Looked at: the beat
  sheet and a contact sheet of the rendered MP4. Not done: sound (music, SFX) and the voice.
- Weakest shots: `title` opens on 0.5 s of near-empty frame; `hood` leaves the band between the diagram and the facts
  row empty. With more time: give the title card a carry-in from the grade's green box, and enlarge the hood diagram.
- Timing is a placeholder: after the voice is recorded, each scene is re-timed to its line.

## v3 restyle (Dec 24)
- New look: grainy drifting gradients per scene (dusk purple → ember → teal → charcoal dot grid → navy/pink → end glow),
  hairline crosshair frame with ⊕ markers on the opening and end card, Inter 400 titles that rise out of a mask, mono eyebrows with a ring,
  frosted-glass terminal/window/chips/notes, scanline wipes, and the card that grows into the next scene (into the title card; out of the 8 / 8 pill into the proof).
- Title card decodes "agentgrade" letter by letter; the end card is centred with a cursor that copies the command.
- Handwritten Caveat notes replaced by glass mono pills.
- Checked: `check` ok, `verify_text.py` ok, snapshots + contact sheet of the rendered MP4. Still silent.

## v4 voiceover (Dec 25)
- Jose approved the v3 motion. VO recorded per scene (`vo/generate.py`, Eric, eleven_v4) into `assets/vo/`; `vo/transcribe.py` (scribe_v1) read all 8 lines back verbatim, so "x402" and "agentgrade" are pronounced right. Word timings in `vo/words.json`.
- Re-timed: unpayable +2 s (its 12.8 s line), close +1 s (command readable); total 82 s. Grade notes moved to 7.3/8.0 s to land with "the stock policy".
- Lines placed so key words hit their visuals: "17 times" on the 16.9x figure, "Payee cap" on the boxed column, "sixty days" on the day-60 mark.
- check ok; verify_text ok. Remaining `line_unread` on 6 small notes and the end-card command: they are glance labels under the narration.
- Loudness: raw render -21.4 LUFS; `agentgrade-demo-v4-vo-norm.mp4` is loudnorm'd to -16.3 LUFS. No music or SFX yet.

## v5: the clock (Dec 26)
- New headline: "Passes every check today. Can't pay by day 65." Hook title, close line and four VO lines changed;
  new `clock` scene (idle-day counter 0 → 60 → 65, the fee bar against x402's 50,000 ceiling, refusal, keep-alive
  resets it). The proof scene keeps only the stellar.expert transaction.
- All numbers moved to the Dec 25 run (`../docs/demo-run-2026-12-25.txt`, `../docs/grade-run-2026-12-25.txt`): fees
  16,066 / 134,857 / 18,616, "2.7×", tx `991d00f1…` (new screenshot). Clock fees = 16,066 + the rent
  `contracts/agent-account/src/test.rs` measures at the live rent price. `verify_text.py` asserts all of it.
- "Unpayable" VO re-recorded in the picture's order (fee first, then the event).
- Sound: ElevenLabs music bed (`assets/sfx/music-bed.mp3`, 0.16, faded) and SFX on the sweeps, grows, clock ticks,
  refusals, reset and copy click (`vo/sound.py`). Final `agentgrade-demo-v5-web.mp4`, loudnorm −16.4 LUFS, 96.6 s;
  English captions `agentgrade-demo-v5.en.srt`.
- check ok (warnings: small mono labels, `line_unread` on glance notes). Frames reviewed at every clock beat. Not
  done: a human listen for tone and mix balance.
