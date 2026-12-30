import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { hash } from '@stellar/stellar-sdk';
import type { SigningKey } from './account.ts';

/** Sizes NIST FIPS 204 fixes for ML-DSA-44; the verifier contract takes exactly these. */
export const ML_DSA_44 = { key: 1312, sig: 2420 } as const;

/**
 * An ML-DSA-44 agent key from a 32-byte seed, shaped for contracts/ml-dsa-verifier: the account stores the SHA-256
 * of the verifying key (OpenZeppelin caps key data at 256 bytes), and each signature carries the key followed by the
 * signature. Signing is deterministic (no extra entropy) with an empty context.
 */
export function mlDsa44Key(seed: Uint8Array): SigningKey & { seed: Uint8Array; publicKey: Uint8Array } {
  if (seed.length !== 32) throw new Error('an ML-DSA-44 seed is 32 bytes');
  const { publicKey, secretKey } = ml_dsa44.keygen(seed);
  const commitment = hash(Buffer.from(publicKey));
  return {
    seed,
    publicKey,
    rawPublicKey: () => commitment,
    sign: (digest) => Buffer.concat([publicKey, ml_dsa44.sign(digest, secretKey, { extraEntropy: false })]),
  };
}
