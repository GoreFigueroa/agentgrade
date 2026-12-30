import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { ML_DSA_44, mlDsa44Key } from '../src/pq.ts';

const seed = new Uint8Array(32).fill(9);

test('the account stores the SHA-256 of the ML-DSA-44 key, which fits under OpenZeppelin\'s 256-byte cap', () => {
  const k = mlDsa44Key(seed);
  assert.equal(k.publicKey.length, ML_DSA_44.key);
  assert.deepEqual(Buffer.from(k.rawPublicKey()), createHash('sha256').update(k.publicKey).digest());
});

test('a signature carries the key, then an ML-DSA-44 signature of the digest that verifies', () => {
  const k = mlDsa44Key(seed);
  const digest = createHash('sha256').update('payload').digest();
  const sig = k.sign(digest);
  assert.equal(sig.length, ML_DSA_44.key + ML_DSA_44.sig);
  assert.ok(Buffer.from(sig.subarray(0, ML_DSA_44.key)).equals(Buffer.from(k.publicKey)));
  assert.ok(ml_dsa44.verify(sig.subarray(ML_DSA_44.key), digest, k.publicKey));
  assert.ok(!ml_dsa44.verify(sig.subarray(ML_DSA_44.key), createHash('sha256').update('other').digest(), k.publicKey));
});

test('the same seed gives the same key, so a saved seed grades the same rule again', () => {
  assert.deepEqual(mlDsa44Key(seed).rawPublicKey(), mlDsa44Key(new Uint8Array(32).fill(9)).rawPublicKey());
  assert.throws(() => mlDsa44Key(new Uint8Array(31)));
});
