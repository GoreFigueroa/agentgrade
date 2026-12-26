"""Assert that the video shows only what the real testnet runs printed. Run: python3 -I verify_text.py"""
import os, re
H = os.path.dirname(os.path.abspath(__file__))
LOG = open(os.path.join(H, "assets/demo-run-2026-12-19.txt")).read() + open(os.path.join(H, "assets/grade-run-2026-12-19.txt")).read()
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
for n in ["16214", "18764", "845475", "50000", "5a2a8b8c", "1419f23", "CDJKVV", "KBAL", "GCZL3D", "RLYS", "CDLZFC", "CYSC",
          "the account authorized it", "invalid_exact_stellar_payload_event_not_transfer", "Error(Auth, InvalidAction)", "in 29 days",
          "for at least 60 days", "only a transfer event", "stellar-accounts 0.8.0"]:
    assert n in LOG.replace(",", "") or n in LOG, n
# The hook's eight rows are the grade run's eight rows, all passing.
h = comp("hook")
for mark, check in block(next(l for l in LOG.splitlines() if l.startswith("Rule 2 of"))):
    assert mark == "✔" and check in h, check
print("ok: on-screen results match the Dec 19 logs")
