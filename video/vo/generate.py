"""agentgrade demo VO (v6, Dec 30). One narrator (Eric; Isabel voiced the Dec 28 v5 render), one file per scene; ElevenLabs text-to-speech, previous/next text for continuity.
Run from video/: zsh -ic 'python3 -I vo/generate.py [scene ...]' (reads ELEVENLABS_API_KEY; never prints it).
Text mirrors ../script.md; "x402" and "agentgrade" are spelled the way they should be spoken."""
import json, os, sys, urllib.request
H = os.path.dirname(os.path.abspath(__file__))
ERIC = "cjVigY5qzO86Huf0OWal"  # v4-v5 narrator
ISABEL = "rixsIpPlTphvsJd2mI03"
VOICE = ERIC  # v6: back to Eric, the brief's narrator
ORDER = [  # v8 (Dec 30): + fix, - rent; v7: census of 1,062 token rules
    ("hook", "Four in ten agent wallet rules we tested on Stellar let one key pay a stranger. Agent grade checks yours in one command. No keys needed."),
    ("modes", "An agent wallet fails in two ways. Drained: one key can approve a spender, or send the whole balance. Or it can't pay: x four-oh-two refuses the policy's event, and its fee."),
    ("fork", "Give it any account. It forks live testnet on your machine, swaps the signers for throwaway keys, and runs all eight checks. This rule fails three. On our own accounts, the fork matched the signed grade on all one hundred seventy-six checks."),
    ("census", "Then we ran it across testnet. We found ninety-seven thousand OpenZeppelin smart accounts, and graded a random sample of over a thousand token rules. Four in ten let one key pay an address no rule names. More than one in ten let it send everything. And most of those would still be refused by x four-oh-two."),
    ("pq", "It grades post-quantum agents too. An M L D S A forty-four key passes all eight. The fee rises forty-seven percent, and stays under x four-oh-two's ceiling."),
    ("fix", "And it proposes the fix, proven on the fork. Four hundred sixteen of four hundred fifty-three pass after it."),
    ("close", "Safe and payable aren't the same test. Grade yours. No keys needed."),
]
key = os.environ["ELEVENLABS_API_KEY"]
want = set(sys.argv[1:])
for i, (slot, text) in enumerate(ORDER):
    if want and slot not in want:
        continue
    body = {"text": text, "model_id": "eleven_v4", "language_code": "en",
            "previous_text": ORDER[i - 1][1] if i else None,
            "next_text": ORDER[i + 1][1] if i + 1 < len(ORDER) else None}
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}?output_format=mp3_44100_128",
        data=json.dumps(body).encode(), headers={"xi-api-key": key, "Content-Type": "application/json"})
    out = os.path.join(H, "..", "assets", "vo", f"{slot}.mp3")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            open(out, "wb").write(r.read())
        print("ok", out)
    except urllib.error.HTTPError as e:  # body has the reason; never the key
        print("fail", slot, e.code, e.read()[:300].decode(errors="replace"))
