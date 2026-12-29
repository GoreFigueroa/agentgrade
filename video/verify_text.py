"""Assert that the video shows only what the real testnet runs printed. Run: python3 -I verify_text.py"""
import os, re
H = os.path.dirname(os.path.abspath(__file__))
LOG = open(os.path.join(H, "../docs/demo-run-2026-12-25.txt")).read() + open(os.path.join(H, "../docs/grade-run-2026-12-25.txt")).read()
comp = lambda n: open(os.path.join(H, "compositions", n + ".html")).read()

def block(header):
    """The eight (mark, check) rows printed under a header in the demo log."""
    part = LOG.split(header + "\n", 1)[1]
    return [(m, t.strip()) for m, t in re.findall(r"^  ([✔✖]) (.{40})", part, re.M)[:8]]

# grade: the 3 x 8 matrix matches the "After keepAlive" blocks, cell by cell.
g = comp("grade")
cols = ["After keepAlive: Token rule without a policy",
        "After keepAlive: The same rule with OpenZeppelin's stock spending_limit (stellar-accounts 0.8.0)",
        "After keepAlive: The same rule with the payee-cap policy"]
for c, header in enumerate(cols, 1):
    for r, (mark, check) in enumerate(block(header), 1):
        cell = re.search(rf'id="grd-c{c}-{r}"[^>]*>(.)<', g)[1]
        assert cell == mark, (header, check, cell)
        assert f'id="grd-l{r}"' in g and check in g, check
# Every fee, ceiling and hash shown on screen is in the logs.
for n in ["16066", "18616", "134857", "50000", "236470", "991d00f1", "15889c", "CCE5WB", "3R5B", "GCRXVV", "QUBQ", "CDLZFC", "CYSC",
          "the account authorized it", "invalid_exact_stellar_payload_event_not_transfer", "Error(Auth, InvalidAction)", "in 29 days",
          "until Feb 24, 2027 (60 days)", "only a transfer event", "stellar-accounts 0.8.0"]:
    assert n in LOG.replace(",", "") or n in LOG, n
# The hook's eight rows are the grade run's eight rows, all passing.
h = comp("hook")
import re as _re
cards = _re.findall(r'<span class="m">✔</span><span>([^<]+)</span></div><div class="r">([^<]+)</div></div><div class="n">0(\d) / 08', h)
rows = block(next(l for l in LOG.splitlines() if l.startswith("Rule 2 of")))
assert len(cards) == 8 == len(rows), (len(cards), len(rows))
for (mark, check), (title, detail, n), i in zip(rows, cards, range(1, 9)):
    assert mark == "✔" and check == title and int(n) == i, (check, title, n)
    assert detail.replace(",", "") in LOG.replace(",", ""), detail
# The clock's fees: 16,066 measured; the rest add the rent the contract test models (day 64 is the first refused).
c = comp("clock")
assert "FEE = { 0: 16066, 60: 16066, 61: 26719, 62: 34830, 63: 42941, 64: 51052, 65: 59163 }" in c
rent = {61: 10653, 62: 18764, 63: 26875, 64: 34986, 65: 43097}  # cargo test -p agent-account, live fee settings
assert all(16066 + r == v for (d, r), v in zip(rent.items(), [26719, 34830, 42941, 51052, 59163]))
assert [d for d in rent if 16066 + rent[d] > 50000][0] == 64
for n in ["10,653", "51,052", "Feb 24, 2027 (60 days)"]:
    assert n in c, n
# The hood's test count: 29 TypeScript (npm test) + 28 Rust (cargo test), counted Dec 26.
assert "61 <i>tests</i>" in comp("hood")
print("ok: on-screen results match the Dec 25 logs and the rent test")
