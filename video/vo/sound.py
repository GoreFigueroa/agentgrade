"""Music bed and sound effects for the demo (Dec 26), generated with ElevenLabs. Run from video/:
zsh -ic 'python3 -I vo/sound.py [name ...]' (reads ELEVENLABS_API_KEY; never prints it). Writes assets/sfx/*.mp3."""
import json, os, sys, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(H, "..", "assets", "sfx")
key = os.environ["ELEVENLABS_API_KEY"]
MUSIC = ("Minimal, calm electronic instrumental for a developer product demo. Soft analog synth pads, a gentle "
         "pulsing arpeggio, light sub bass, no drums for the first 8 seconds, then a soft muted kick. Focused and "
         "precise, slightly tense in the middle, resolving warm at the end. No vocals. 96 BPM.")
SFX = {
    "whoosh": ("soft airy whoosh, quick clean transition swipe, subtle, UI motion graphics", 0.8),
    "rise": ("short soft synth swell rising into a gentle pop, clean UI reveal", 1.2),
    "tick": ("a single loud crisp mechanical clock tick, close-miked, dry", 0.6),
    "refuse": ("low soft digital error thud with a short muted buzz, UI rejection, not harsh", 0.9),
    "rewind": ("quick tape rewind whirr, short, clean, playful", 1.0),
    "click": ("single soft mouse click, close, clean", 0.5),
}
want = set(sys.argv[1:])
def post(url, body, out):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"xi-api-key": key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            open(out, "wb").write(r.read())
        print("ok", os.path.basename(out))
    except urllib.error.HTTPError as e:  # body has the reason; never the key
        print("fail", os.path.basename(out), e.code, e.read()[:300].decode(errors="replace"))
if not want or "music" in want:
    post("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
         {"prompt": MUSIC, "music_length_ms": 98000, "force_instrumental": True}, os.path.join(OUT, "music.mp3"))
for name, (text, secs) in SFX.items():
    if not want or name in want:
        post("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",
             {"text": text, "duration_seconds": secs, "prompt_influence": 0.6}, os.path.join(OUT, f"{name}.mp3"))
