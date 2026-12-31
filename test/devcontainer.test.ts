import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the Codespaces config sets up what the README quickstart runs', () => {
  const dc = JSON.parse(read('.devcontainer/devcontainer.json'));
  const channel = /channel = "([\d.]+)"/.exec(read('rust-toolchain.toml'))![1]!;
  assert.match(dc.image, /javascript-node:22/); // package.json engines: node >= 22.18
  assert.equal(dc.features['ghcr.io/devcontainers/features/rust:1'].version, channel);
  assert.match(dc.postCreateCommand, new RegExp(`^npm ci && rustup toolchain install ${channel.replaceAll('.', '\\.')} .*--target wasm32v1-none`));
  const quick = /```sh\n([\s\S]*?)```/.exec(read('README.md'))![1]!;
  assert.match(quick, /^npm ci$/m);
  assert.match(quick, /^npm run verify/m);
  assert.match(dc.postAttachCommand, /npm run verify/);
});
