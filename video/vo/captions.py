"""English captions from the VO word timings (vo/words.json) and each line's start in index.html. Run from video/:
python3 -I vo/captions.py > agentgrade-demo.en.srt. Breaks at sentence ends, and at commas past ~30 characters."""
import json, os, re
H = os.path.dirname(os.path.abspath(__file__))
words = json.load(open(os.path.join(H, "words.json")))
starts = dict(re.findall(r'id="vo-(\w+)" class="clip" src="[^"]+" data-start="([0-9.]+)"', open(os.path.join(H, "..", "index.html")).read()))
FIX = {"X402": "x402", "X402's": "x402's", "AgentGrade": "agentgrade", "AgentGrade,": "agentgrade,", "pre-flight": "preflight", "Keep": "keep", "Alive": "alive", "Alive,": "alive,", "Grade": "grade"}
cues = []
for scene, t0 in sorted(starts.items(), key=lambda kv: float(kv[1])):
    ws = [(FIX.get(w, w), float(t0) + s) for w, s in words[scene]]
    if scene == "clock":  # "Agent Grade gives you the date" is the product's name
        ws = [("agentgrade" if w == "agent" and i + 1 < len(ws) and ws[i + 1][0] == "grade" else w, s) for i, (w, s) in enumerate(ws)]
        ws = [x for i, x in enumerate(ws) if not (x[0] == "grade" and i and ws[i - 1][0] == "agentgrade")]
    cur = []
    for i, (w, s) in enumerate(ws):
        cur.append((w, s))
        text = " ".join(x for x, _ in cur)
        last = i == len(ws) - 1
        if last or w.endswith((".", "?", ":")) or (w.endswith(",") and len(text) > 30):
            end = ws[i + 1][1] - 0.05 if not last else s + 0.6
            cues.append((cur[0][1], end, text))
            cur = []
fmt = lambda t: f"{int(t // 3600):02}:{int(t % 3600 // 60):02}:{int(t % 60):02},{int(round(t % 1 * 1000)) % 1000:03}"
# Speech-to-text spells a few things its own way; the script (../script.md) is the reference.
TEXT = [(r"\bKeep ?Alive\b|\bkeep alive\b", "keep-alive"), (r"\bAgent [Gg]rade\b", "agentgrade"), (r"\bPayee cap\b", "payee-cap"),
        (r"^So, I built", "So I built"), (r"^No policy,", "No policy:"), (r"^The stock policy,", "The stock policy:"), (r"^Under the hood,", "Under the hood:"), (r"\bFour in 10\b", "4 in 10"), (r"ML-DSA44", "ML-DSA-44"), (r"^Drained, one", "Drained: one"), (r"\bX402", "x402")]
prev = "."
for n, (a, b, t) in enumerate(cues, 1):
    if prev.endswith((".", "?", ":")):
        t = t[0].upper() + t[1:]
    for a_, b_ in TEXT:
        t = re.sub(a_, b_, t)
    prev = t
    print(f"{n}\n{fmt(a)} --> {fmt(b)}\n{t}\n")
