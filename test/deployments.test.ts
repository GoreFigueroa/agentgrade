import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const deployed = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));

// The demo uploads these files if testnet no longer has them, so they must be the code the README's links point at.
for (const [name, c] of Object.entries<{ wasm: string; hash: string }>(deployed.contracts)) {
  test(`wasm/${c.wasm} is the ${name} code deployed on testnet`, () => {
    const wasm = readFileSync(new URL(`../wasm/${c.wasm}`, import.meta.url));
    assert.equal(createHash('sha256').update(wasm).digest('hex'), c.hash);
  });
}
