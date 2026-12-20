#!/bin/sh
# Placeholder voiceover with macOS `say`, one WAV per line of script.md, for timing. Replace with the final voice.
set -e
cd "$(dirname "$0")"
mkdir -p assets/vo
grep -E "^VO[0-9]+:" script.md | while IFS= read -r line; do
  n=${line%%:*}; t=${line#*: }
  say -v Samantha -r 178 -o "assets/vo/$n.aiff" "$t"
  ffmpeg -loglevel error -y -i "assets/vo/$n.aiff" -ar 48000 "assets/vo/$n.wav" && rm "assets/vo/$n.aiff"
done
