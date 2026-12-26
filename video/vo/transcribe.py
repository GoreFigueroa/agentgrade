"""Check the VO: ElevenLabs speech-to-text with word timings -> vo/words.json. Run from video/:
zsh -ic 'python3 -I vo/transcribe.py' (reads ELEVENLABS_API_KEY; never prints it)."""
import json, os, uuid, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); A = os.path.join(H, "..", "assets", "vo"); key = os.environ["ELEVENLABS_API_KEY"]; out = {}
for f in sorted(x for x in os.listdir(A) if x.endswith(".mp3")):
    b = uuid.uuid4().hex; audio = open(os.path.join(A, f), "rb").read()
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"model_id\"\r\n\r\nscribe_v1\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"language_code\"\r\n\r\nen\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{f}\"\r\nContent-Type: audio/mpeg\r\n\r\n").encode() + audio + f"\r\n--{b}--\r\n".encode()
    req = urllib.request.Request("https://api.elevenlabs.io/v1/speech-to-text", data=body,
          headers={"xi-api-key": key, "Content-Type": f"multipart/form-data; boundary={b}"})
    try:
        r = json.load(urllib.request.urlopen(req, timeout=120))
        out[f[:-4]] = [(w["text"], round(w["start"], 2)) for w in r["words"] if w.get("type") == "word"]
        print(f[:-4], "|", r["text"])
    except urllib.error.HTTPError as e:
        print("fail", f, e.code, e.read()[:300].decode(errors="replace"))
json.dump(out, open(os.path.join(H, "words.json"), "w"))
