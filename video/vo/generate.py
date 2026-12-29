"""agentgrade demo VO (v5, Dec 26). One narrator (Isabel, from Dec 28; Eric before), one file per scene; ElevenLabs text-to-speech, previous/next text for continuity.
Run from video/: zsh -ic 'python3 -I vo/generate.py [scene ...]' (reads ELEVENLABS_API_KEY; never prints it).
Text mirrors ../script.md; "x402" and "agentgrade" are spelled the way they should be spoken."""
import json, os, sys, urllib.request
H = os.path.dirname(os.path.abspath(__file__))
ERIC = "cjVigY5qzO86Huf0OWal"  # v4-v5 narrator
ISABEL = "rixsIpPlTphvsJd2mI03"
VOICE = ISABEL
ORDER = [
    ("hook", "Your agent's Stellar wallet passes every check today. By day sixty-five, it can't pay."),
    ("drain", "With a token rule and no policy, the agent can approve a spender, pay a stranger, or send the whole balance."),
    ("unpayable", "OpenZeppelin's stock spending limit is safer. But its fee is over x four-oh-two's ceiling, and it emits an event x four-oh-two won't accept. So every payment is refused."),
    ("title", "So I built agent grade: a preflight for agent wallets."),
    ("grade", "It signs as the agent and checks eight things on testnet. No policy: drainable. The stock policy: x four-oh-two refuses it. Payee cap passes all eight."),
    ("proof", "Here's a real x four-oh-two payment on testnet."),
    ("clock", "But rent is a clock. After keep alive, payments are rent-free for sixty idle days. On day sixty-one, rent comes back. By day sixty-five, the fee passes x four-oh-two's ceiling, and the agent can't pay. Agent grade gives you the date, and keep alive resets it."),
    ("hood", "Under the hood: OpenZeppelin smart accounts, a Soroban policy with a rolling window, and the facilitator's own checks."),
    ("close", "Safe today isn't payable on day sixty-five. Grade it every week."),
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
