#!/usr/bin/env bash
# Rebuilds the contracts and checks they match wasm/ byte for byte (the code deployed on testnet).
# Needs the toolchain in rust-toolchain.toml and stellar CLI 30.0.1.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
log=$(stellar contract build --out-dir "$out" 2>&1) || { echo "$log"; exit 1; }
fail=0
for f in wasm/*.wasm; do
  if cmp -s "$f" "$out/$(basename "$f")"; then echo "ok    $f"; else echo "DIFF  $f"; fail=1; fi
done
exit $fail
