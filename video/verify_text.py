"""Assert that the v6 video shows only what the real runs and the census printed. Run: python3 -I verify_text.py
Every number, hash and address in the visible text of each scene must appear in a source; the terminal rows must be
real log lines; the chart's bars must be the census's own fractions. v5's checks are in git history (v5/). v7 (Dec 30): census re-run, 1,062 token rules."""
import html.parser, json, os, re
H = os.path.dirname(os.path.abspath(__file__))
rd = lambda *p: open(os.path.join(H, *p), encoding="utf-8").read()
C = json.loads(rd("../report/census.json"))
S = C["summary"]; CC, D = S["fork"]["CallContract"], S["rules"]
FORK1, FORK2 = rd("assets/runs/fork-grade-2026-12-30.txt"), rd("assets/runs/fork-grade-rule2-2026-12-30.txt")
PARITY, PQ, REPORT = rd("../docs/fork-parity-2026-12-30.txt"), rd("../docs/demo-run-2026-12-30-pq.txt"), rd("../report/STATE_OF_AGENT_WALLETS.md")
CORPUS = "\n".join([rd("../report/census.json"), FORK1, FORK2, PARITY, PQ, REPORT])
FLAT = CORPUS.replace(",", "")
SCENES = ["v6hook", "v6modes", "v6fork", "v6census", "v6rent", "v6pq", "v6close"]

class Text(html.parser.HTMLParser):
    """Visible text of a scene: everything outside <style> and <script>, plus data-target counters."""
    def __init__(self):
        super().__init__(); self.skip = 0; self.out = []
    def handle_starttag(self, tag, attrs):
        self.skip += tag in ("style", "script")
        self.out += [v for k, v in attrs if k == "data-target"]
    def handle_endtag(self, tag):
        self.skip -= tag in ("style", "script")
    def handle_data(self, d):
        if not self.skip: self.out.append(d)
def text(n):
    p = Text(); p.feed(rd("compositions", n + ".html")); return " ".join(p.out)

pct = lambda a, b: f"{100 * a / b:.1f}%"
# 1. Census numbers, computed from census.json rather than copied.
N = CC["ran"]; assert S["accounts"]["found"] == 97369 and N == 1062
assert (CC["paysAStranger"], CC["sendsWholeBalance"], CC["approvesASpender"], CC["nonTransferEvents"]) == (453, 123, 71, 388)
refused = CC["ran"] - CC["paysAStranger"]
assert pct(453, N) == "42.7%" and pct(123, N) == "11.6%" and pct(71, N) == "6.7%" and pct(refused, N) == "57.3%" and refused == 609
assert pct(388, 453) == "85.7%" and round(100 * 453 / N) / 10 >= 4  # "4 in 10" holds
e = D["ruleEntry"]; tot = sum(e.values())
assert tot == D["total"] == 73760
assert (pct(e["archived"], tot), pct(e["topUpDue"], tot), pct(e["over29Days"], tot), pct(e["archived"] + e["topUpDue"], tot)) == ("22.6%", "72.0%", "5.4%", "94.6%")
cs = rd("compositions", "v6census.html")
for k, v in [("cs-b1", 453), ("cs-b2", 123), ("cs-b3", 71), ("cs-b4", refused)]:  # bar widths: share of a 1040 px track
    w = int(re.search(rf'id="{k}" style="width:(\d+)px', cs)[1]); assert abs(w - 1040 * v / N) <= 0.5, (k, w)
assert abs(int(re.search(r'id="cs-sub" style="width:(\d+)px', cs)[1]) - 444 * 388 / 453) < 1
for k, v in [("rn-a", "22.6%"), ("rn-t", "72.0%"), ("rn-o", "5.4%")]:
    assert f"#{k} {{ width: {v};" in rd("compositions", "v6rent.html"), k
# 2. Hook and census copy never overclaim: the sample, not "every" wallet.
for n in SCENES:
    t = text(n).lower()
    assert not re.search(r"\bevery (agent )?wallet|\ball (agent )?wallets|graded (all|testnet)", t), n
    assert "day 65" not in t, n  # the refusal day depends on the rent price (README: day 63-64); never undated
assert "seeded random sample" in text("v6hook") and "not who holds it" in text("v6census")
# 3. Terminal rows: each shown row is a real line of the --fork run (shown up to a trailing "…").
fk = text("v6fork")
rows = [l for l in FORK1.splitlines() if l.startswith("  ✔") or l.startswith("  ✖")]
assert len(rows) == 8
fh = rd("compositions", "v6fork.html")
for i, l in enumerate(rows, 1):  # each row, tags stripped, is the log line exactly (cut only at a trailing "…")
    shown = re.sub(r"<[^>]+>", "", re.search(rf'<div id="fk-l{i}">(.*?)</div>', fh)[1]).replace("&lt;", "<").replace("&gt;", ">")
    assert l.startswith(shown.rstrip(" …")) and (shown == l or shown.endswith("…")), (i, shown, l)
assert "on a fork of testnet with throwaway keys" in FORK1 and "Rule 1 of CBSZHK" in FORK1
assert fk.count("✖") == FORK1.count("✖") == 3
assert PARITY.count("\n  same |") == 176 and " differ" not in PARITY and "all 176 checks of 22 rules" in REPORT
# 4. Post-quantum rows and fees.
pq = text("v6pq")
blk = PQ.split("After keepAlive: ML-DSA-44 agent (post-quantum), payee-cap\n", 1)[1].splitlines()[:8]
assert all(l.startswith("  ✔") and l[4:42].strip() in pq for l in blk)
assert "18638 → 27453 (+47%)" in PQ and "1,312-byte key + 2,420-byte signature" in PQ and "Paid 0.1 XLM through x402" in PQ
pqh = rd("compositions", "v6pq.html")
assert re.search(r'id="pq-b1" style="width:(\d+)px', pqh)[1] == str(round(870 * 18638 / 50000)) and re.search(r'id="pq-b2" style="width:(\d+)px', pqh)[1] == str(round(870 * 27453 / 50000))
# 5. Modes: the refusal codes and fee are the signed grade's (parity log, rule 3 of CBSZHK…).
md = text("v6modes").replace("\u200b", "")
for code in ["invalid_exact_stellar_payload_event_not_transfer", "invalid_exact_stellar_payload_fee_exceeds_maximum", "the account authorized it"]:
    assert code in md.replace(" ", "") or code in md, code
    assert code in PARITY, code
assert "fee 237967 stroops exceeds ceiling 50000" in PARITY
# 6. Sweep: every number, hash and (abbreviated) address on screen is in a source.
ADDR = set(re.findall(r"\b[CG][A-Z2-7]{55}\b", CORPUS)); HEX = set(re.findall(r"\b[0-9a-f]{64}\b", CORPUS))
ALLOW = {"2026", "30", "1", "8", "3", "10", "4", "0.1"}  # dates, rule ids, "8 / 8", "4 in 10" (= 453 of 1,062, asserted above)
for n in SCENES:
    t = text(n)
    for a, b in re.findall(r"\b([CG][A-Z2-7]{5})…([A-Z2-7]{4})\b", t):
        assert any(x.startswith(a) and x.endswith(b) for x in ADDR), (n, a, b)
    for a, b in re.findall(r"\b([0-9a-f]{8})…([0-9a-f]{5})\b", t):
        assert any(x.startswith(a) and x.endswith(b) for x in HEX), (n, a, b)
    t = re.sub(r"\b[CG][A-Z2-7]{5}…[A-Z2-7]{4}\b|\b[0-9a-f]{8}…[0-9a-f]{5}\b|ML-DSA-44|Ed25519|x402|Apache-2\.0|#\d+|-\d+-byte", " ", t)
    for num in re.findall(r"\d[\d,.]*%?", t):
        num = num.rstrip(".,")
        if num in ALLOW: continue
        assert num in CORPUS or num.replace(",", "") in FLAT, (n, num)
print("ok: v7 on-screen numbers, rows and codes match census.json, the --fork runs, the parity log and the PQ run")
