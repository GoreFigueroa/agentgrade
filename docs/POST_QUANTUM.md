# Post-quantum agents

[Back to the README](../README.md)

## Post-quantum agents (new in protocol 30)

Protocol 30 (November 2026) let Soroban contracts verify ML-DSA signatures (NIST FIPS 204, [CAP-87](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)).
Can an agent sign its payments with a post-quantum key today, and still pay through x402?

```sh
npm run pq
```

It gives one account two agents with the same `payee-cap` rule, one signing with Ed25519 and one with ML-DSA-44,
grades both, resets the clock and pays through x402 with the post-quantum key ([full log](demo-run-2026-12-30-pq.txt)):

| After `keepAlive`, testnet, Dec 30, 2026 | Ed25519 agent | ML-DSA-44 agent |
|---|---|---|
| Resource fee per payment | 18,638 stroops | 27,453 stroops (+47%) |
| Eight checks (drain, expiry, rent clock, x402) | 8/8 | 8/8 |
| First idle day x402 refuses it (modelled) | 64 | 63 |

Post-quantum payment through the unmodified x402 facilitator: [`5b9cf4c9…`](https://stellar.expert/explorer/testnet/tx/5b9cf4c9f1a23a89137e38a5d70a3bdc7eed2302512b3e1614b3269267874eb7).

- **OpenZeppelin's account can't store an ML-DSA key.** It caps a signer's key data at 256 bytes
  (`MAX_EXTERNAL_KEY_SIZE`, in stellar-accounts 0.8.0 and v0.9.0-rc.1); an ML-DSA-44 key is 1,312 bytes, so
  `add_context_rule` fails with `KeyDataTooLarge` (contract error 3013). [`contracts/ml-dsa-verifier`](../contracts/ml-dsa-verifier/src/lib.rs)
  works within the cap: the account stores the key's SHA-256 (32 bytes), and each signature carries the key and the
  2,420-byte signature, which the verifier checks against the commitment, then with the protocol 30 host function.
- **So the cost moves from rent to bandwidth.** The account stores 32 bytes either way, so both agents pay the same
  rent; the 3,732 bytes the post-quantum signature adds cost about 8,800 stroops on every payment. That still fits
  under x402's 50,000-stroop ceiling, with less room for rent: the rent cliff comes at most a day earlier
  (`a_post_quantum_agent_is_refused_at_most_a_day_earlier` in `contracts/agent-account/src/test.rs`).
- Grade a post-quantum rule by address with `AGENT_SECRET=mldsa44:<seed hex>`; `npm run pq` saves the seed under
  `.agentgrade/` and prints the command. The keyless `--readonly` grade works on it unchanged.
- The owner key in the demo is still Ed25519, and transaction signatures on Stellar stay Ed25519: this makes the
  agent's authorization post-quantum, not the network.
