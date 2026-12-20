"""Build the agentgrade demo video's HyperFrames scenes from the logs of real testnet runs.

Every terminal line on screen is copied from assets/demo-run-2026-12-19.txt or assets/grade-run-2026-12-19.txt, so
the video can't show a result the tool didn't print. Run: python3 -I build_scenes.py (then `npx hyperframes check`).
"""
import html
import json
import os
import re
import subprocess

H = os.path.dirname(os.path.abspath(__file__))
DEMO = open(os.path.join(H, "assets/demo-run-2026-12-19.txt")).read()
GRADE = open(os.path.join(H, "assets/grade-run-2026-12-19.txt")).read()

# (scene id, start, duration) and (voice file, start). Scenes are cut to the voice, not the other way round.
SCENES = [("hook", 0, 8), ("problem", 8, 7.5), ("cold", 15.5, 10.5), ("compare", 26, 17), ("proof", 43, 13), ("cta", 56, 8)]
VO = [("VO1", 0.8), ("VO2", 8.6), ("VO3", 16.0), ("VO4", 26.6), ("VO5", 43.6), ("VO6", 56.6)]
TOTAL = 64

INK, DIM, OK, BAD, ACCENT, GROUND = "#e8edf2", "#7d8a99", "#3ddc84", "#ff5d5d", "#f5c451", "#0b0f14"


def blocks(log):
    """{header: [(mark, title, detail)]} for every block of check results in a log."""
    out, header = {}, None
    for line in log.splitlines():
        m = re.match(r"^  ([✔✖?]) (.{40})(.*)$", line)
        if m and header:
            out[header].append((m[1], m[2].strip(), m[3].strip()))
        elif line and not line.startswith(" ") and not line.startswith(">"):
            header = line.strip()
            out[header] = []
    return {k: v for k, v in out.items() if v}


def find(log, pattern):
    m = re.search(pattern, log)
    if not m:
        raise SystemExit(f"not in the log: {pattern}")
    return m


DB = blocks(DEMO)
COLD_CAP = DB["New account: The same rule with the payee-cap policy"]
WARM = {
    "No policy": DB["After keepAlive: Token rule without a policy"],
    "OpenZeppelin spending_limit": DB["After keepAlive: The same rule with OpenZeppelin's stock spending_limit (stellar-accounts 0.8.0)"],
    "payee-cap": DB["After keepAlive: The same rule with the payee-cap policy"],
}
GB = blocks(GRADE)
GRADE_ROWS = next(iter(GB.values()))
PAID = find(DEMO, r"Paid 0\.1 XLM through x402: \S+/tx/([0-9a-f]{64})")[1]
KEPT = find(DEMO, r"keepAlive extended 12 entries: \S+/tx/([0-9a-f]{64})")[1]
ACCOUNT = find(GRADE, r"Rule 2 of (C[A-Z2-7]{55})")[1]
assert len(WARM["payee-cap"]) == 8 and all(r[0] == "✔" for r in WARM["payee-cap"])
assert all(r[0] == "✔" for r in GRADE_ROWS)

e = html.escape
short = lambda a: f"{a[:6]}…{a[-4:]}"

BASE_CSS = f"""
#root {{ position: absolute; inset: 0; background: {GROUND}; color: {INK}; font-family: Inter, sans-serif; }}
.mono {{ font-family: 'JetBrains Mono', monospace; }}
.ok {{ color: {OK}; }} .bad {{ color: {BAD}; }} .dim {{ color: {DIM}; }} .accent {{ color: {ACCENT}; }}
.term {{ position: absolute; left: 160px; top: 150px; width: 1600px; background: #11161d; border: 1px solid #222a35;
  border-radius: 14px; padding: 34px 40px; font-family: 'JetBrains Mono', monospace; font-size: 26px; line-height: 1.6; }}
.row {{ white-space: pre; opacity: 0; }}
.note {{ position: absolute; left: 160px; bottom: 96px; font-size: 28px; color: {DIM}; }}
.hl {{ position: absolute; border: 3px solid {ACCENT}; border-radius: 10px; opacity: 0; }}
"""


def scene(sid, body, script, css=""):
    return f"""<template>
  <style>{BASE_CSS}{css}</style>
  <div id="root" data-composition-id="{sid}" data-width="1920" data-height="1080">
{body}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
{script}
    window.__timelines["{sid}"] = tl;
  </script>
</template>
"""


def rows_html(prefix, rows, detail=True, width=40):
    out = []
    for i, (mark, title, d) in enumerate(rows):
        cls = "ok" if mark == "✔" else "bad"
        dd = f' <span class="dim">{e(d)}</span>' if detail else ""
        out.append(f'    <div id="{prefix}-r{i}" class="row"><span class="{cls}">{mark}</span> {e(title.ljust(width))}{dd}</div>')
    return "\n".join(out)


def reveal(prefix, n, start, step):
    return "\n".join(
        f'    tl.fromTo("#{prefix}-r{i}", {{ opacity: 0, x: -12 }}, {{ opacity: 1, x: 0, duration: 0.25, ease: "power2.out" }}, {start + i * step:.2f});'
        for i in range(n))


def fade(sel, at, y=16, d=0.5):
    return f'    tl.fromTo("{sel}", {{ opacity: 0, y: {y} }}, {{ opacity: 1, y: 0, duration: {d}, ease: "power3.out" }}, {at});'


scenes = {}

scenes["hook"] = scene("hook", f"""
    <div id="hook-l1" style="position:absolute;left:160px;top:330px;font-size:76px;font-weight:700;letter-spacing:-0.02em;line-height:1.15;width:1600px;opacity:0">
      Before you give an AI agent a Stellar wallet,</div>
    <div id="hook-l2" style="position:absolute;left:160px;top:440px;font-size:76px;font-weight:700;letter-spacing:-0.02em;line-height:1.15;width:1600px;opacity:0">
      check that it <span class="bad">can't be drained</span>,<br>and that it <span class="ok">can still pay</span>.</div>
    <div id="hook-brand" class="mono dim" style="position:absolute;left:160px;top:240px;font-size:30px">agentgrade</div>
    <div id="hook-ul" style="position:absolute;left:160px;top:640px;height:8px;width:760px;background:{OK};transform-origin:left;opacity:0"></div>""",
    "\n".join(['    tl.set("#hook-l1", { opacity: 1 }, 0);', '    tl.fromTo(["#hook-l1", "#hook-l2", "#hook-brand", "#hook-ul"], { x: 0 }, { x: 24, duration: 8, ease: "none" }, 0);', fade("#hook-l2", 3.4), '    tl.fromTo("#hook-ul", { opacity: 1, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: 0.9, ease: "power2.inOut" }, 5.4);']))

nopol = WARM["No policy"]
drain_rows = [r for r in nopol if r[1] in ("Agent cannot approve a spender", "Agent cannot pay a stranger", "Agent cannot send the whole balance")]
scenes["problem"] = scene("problem", f"""
    <div id="problem-h" style="position:absolute;left:160px;top:150px;font-size:52px;font-weight:700;opacity:0">A token rule with no policy</div>
    <div class="term" style="top:290px">
{rows_html("problem", drain_rows, detail=True)}
    </div>
    <div id="problem-n" class="note" style="opacity:0">From the demo's log: the account authorized each one.</div>""",
    "\n".join([fade("#problem-h", 0.2), reveal("problem", len(drain_rows), 1.4, 1.2), fade("#problem-n", 4.6)]))

fee_row = COLD_CAP[-1]
fee = find(fee_row[2], r"simulation-derived fee (\d+) stroops")[1]
scenes["cold"] = scene("cold", f"""
    <div id="cold-h" style="position:absolute;left:160px;top:120px;font-size:48px;font-weight:700;opacity:0">
      New account, <span class="mono">payee-cap</span> policy: safe, but x402 refuses it</div>
    <div class="term" style="top:240px;font-size:23px">
{rows_html("cold", COLD_CAP, detail=False)}
    </div>
    <div id="cold-fee" style="position:absolute;left:160px;top:820px;font-size:44px;font-weight:700;opacity:0">
      Fee <span class="bad mono">{int(fee):,}</span> stroops <span class="dim">vs. x402's ceiling</span> <span class="mono">50,000</span>: that's rent</div>
    <div id="cold-n" class="note" style="opacity:0">Terminal text replayed from a real testnet run, Dec 19, 2026. Every transaction is linked in the README.</div>""",
    "\n".join([fade("#cold-h", 0.2), fade("#cold-n", 0.6), reveal("cold", len(COLD_CAP), 1.0, 0.35), fade("#cold-fee", 5.6),
               '    tl.fromTo("#cold-r7", { color: "'+INK+'" }, { color: "'+ACCENT+'", duration: 0.3 }, 7.4);']))

cols, script = [], [fade("#compare-h", 0.1), fade("#compare-n", 0.4)]
col_starts = {"No policy": 1.6, "OpenZeppelin spending_limit": 5.0, "payee-cap": 12.2}
for ci, (name, rows) in enumerate(WARM.items()):
    p = f"compare-c{ci}"
    fee_c = find(rows[0][2], r"resource fee (\d+) stroops")[1]
    items = "\n".join(
        f'        <div id="{p}-r{i}" class="row" style="font-size:28px;line-height:1.75"><span class="{"ok" if m == "✔" else "bad"}">{m}</span> {e(t)}</div>'
        for i, (m, t, _) in enumerate(rows))
    cols.append(f"""
    <div id="{p}" style="position:absolute;left:{110 + ci * 580}px;top:240px;width:560px;background:#11161d;border:1px solid #222a35;border-radius:14px;padding:26px 26px;opacity:0">
      <div class="mono" style="font-size:28px;font-weight:700;margin-bottom:14px">{e(name)}</div>
{items}
      <div id="{p}-fee" class="mono" style="margin-top:20px;font-size:30px;opacity:0">fee <span class="{"bad" if int(fee_c) > 50000 else "ok"}">{int(fee_c):,}</span> stroops</div>
    </div>""")
    t0 = col_starts[name]
    script += [fade(f"#{p}", t0, d=0.4), reveal(p, len(rows), t0 + 0.3, 0.22), fade(f"#{p}-fee", t0 + 0.3 + 8 * 0.22)]
script += [f'    tl.to("#compare-c1-r{i}", {{ backgroundColor: "rgba(245,196,81,0.22)", duration: 0.3 }}, {t});' for i, t in ((2, 8.4), (6, 10.6))]
scenes["compare"] = scene("compare", f"""
    <div id="compare-h" style="position:absolute;left:110px;top:110px;font-size:48px;font-weight:700;opacity:0">After <span class="mono">keepAlive</span>: one agent key, three rules, eight checks</div>
{"".join(cols)}
    <div id="compare-n" class="note" style="left:110px;opacity:0">Replayed from the same testnet run.</div>""", "\n".join(script))

scenes["proof"] = scene("proof", f"""
    <div class="term" style="top:110px;font-size:24px;padding:24px 34px">
      <div id="proof-r0" class="row">keepAlive extended 12 entries: <span class="dim">tx {KEPT[:8]}…</span></div>
      <div id="proof-r1" class="row"><span class="ok">Paid 0.1 XLM through x402:</span> <span class="dim">tx {PAID[:8]}…</span></div>
    </div>
    <img id="proof-shot" src="assets/x402-tx.png" style="position:absolute;left:460px;top:270px;width:1000px;border-radius:12px;border:1px solid #222a35;opacity:0" />
    <div id="proof-n" class="note" style="opacity:0">The x402 payment on stellar.expert (testnet). An idle account then stays rent-free for 60 days, measured in the repo's tests.</div>""",
    "\n".join([reveal("proof", 2, 0.3, 2.2), fade("#proof-shot", 3.4, y=30, d=0.7), fade("#proof-n", 5.0), '    tl.fromTo("#proof-shot", { scale: 1 }, { scale: 1.05, duration: 8.5, ease: "none" }, 4.1);']))

scenes["cta"] = scene("cta", f"""
    <div class="term" style="top:110px;font-size:21px;padding:24px 34px">
      <div id="cta-cmd" class="row">$ npm run grade -- {short(ACCOUNT)} --rule 2 --payee …</div>
{rows_html("cta", GRADE_ROWS, detail=False)}
      <div id="cta-exit" class="row dim">exit 0</div>
    </div>
    <div id="cta-l1" style="position:absolute;left:160px;top:720px;font-size:60px;font-weight:700;opacity:0">Safe and payable aren't the same test. <span class="ok">Run both.</span></div>
    <div id="cta-l2" class="mono" style="position:absolute;left:160px;top:830px;font-size:34px;opacity:0">npm ci &amp;&amp; npm run demo <span class="dim">· agentgrade · testnet</span></div>""",
    "\n".join([fade("#cta-cmd", 0.2), reveal("cta", len(GRADE_ROWS), 0.7, 0.18), fade("#cta-exit", 2.3), fade("#cta-l1", 3.0), fade("#cta-l2", 4.4)]))

for sid, body in scenes.items():
    open(os.path.join(H, "compositions", f"{sid}.html"), "w").write(body)

hosts = "\n".join(
    f'      <div id="{sid}" data-composition-id="{sid}" data-composition-src="compositions/{sid}.html" data-start="{s}" '
    f'data-duration="{d}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>'
    for sid, s, d in SCENES)
dur = lambda f: float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f],
                                     capture_output=True, text=True, check=True).stdout)
audio = "\n".join(
    f'      <audio id="{v.lower()}" class="clip" src="assets/vo/{v}.wav" data-start="{t}" '
    f'data-duration="{dur(os.path.join(H, "assets/vo", v + ".wav")):.2f}" data-track-index="2" data-volume="1"></audio>'
    for v, t in VO)
for (v, t), (_, s, d) in zip(VO, SCENES):
    assert t + dur(os.path.join(H, "assets/vo", v + ".wav")) <= s + d, f"{v} overruns its scene"

open(os.path.join(H, "index.html"), "w").write(f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ width: 1920px; height: 1080px; overflow: hidden; background: {GROUND}; }}
      #bg {{ position: absolute; inset: 0; background: {GROUND}; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{TOTAL}" data-width="1920" data-height="1080">
      <div id="bg"></div>
{hosts}
{audio}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
""")
json.dump({"scenes": SCENES, "vo": VO, "total": TOTAL}, open(os.path.join(H, "timeline.json"), "w"), indent=1)
print("built", len(scenes), "scenes;", "account", short(ACCOUNT), "x402 tx", PAID[:8])
