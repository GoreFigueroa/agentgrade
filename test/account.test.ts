import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, hash, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import { addr, signEntry, struct, u32, vec } from '../src/account.ts';
import { NETWORK } from '../src/chain.ts';

const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const token = StrKey.encodeContract(Buffer.alloc(32, 2));
const verifier = StrKey.encodeContract(Buffer.alloc(32, 3));
const key = Keypair.random();

/** The SDK decodes to plain objects (toXdrObject); symbols and bytes come back as byte arrays. */
type Obj = Record<string, unknown>;
const bytes = (b: unknown) => Buffer.from(Object.values(b as Record<string, number>));
const field = (map: Obj[], name: string) => (map.find((e) => bytes(((e.key as Obj).sym as Obj).bytes).toString() === name) as Obj).val as Obj;

test("signEntry signs what OpenZeppelin's account checks: the payload bound to the account and the rule", async () => {
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
      contractAddress: new Address(token).toScAddress(), functionName: 'transfer', args: [] })),
    subInvocations: [],
  });
  const nonce = xdr.Int64.fromString('7');
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: new Address(account).toScAddress(), nonce, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: invocation,
  });

  const signed = await signEntry({ account, rule: 3, verifier, key }, entry, 1_000);

  // Recompute, independently, the payload the host hands __check_auth and the digest OpenZeppelin verifies.
  const payload = hash(xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(new xdr.HashIdPreimageSorobanAuthorization({
    networkId: hash(Buffer.from(NETWORK)), nonce, signatureExpirationLedger: 1_000, invocation })).toXDR());
  const digest = hash(struct({ account: addr(account), context_rule_ids: vec([u32(3)]), signature_payload: xdr.ScVal.scvBytes(payload) }).toXDR());

  const creds = ((signed.toXdrObject() as unknown as Obj).credentials as Obj).address as Obj;
  assert.equal(Number(creds.signatureExpirationLedger), 1_000);
  const sig = (creds.signature as Obj).map as Obj[];
  const rules = field(sig, 'context_rule_ids').vec as Obj[];
  assert.deepEqual(rules.map((r) => Number(r.u32)), [3]);
  const signers = field(sig, 'signers').map as Obj[];
  assert.equal(signers.length, 1);
  assert.ok(key.verify(digest, bytes((signers[0]!.val as Obj).bytes)), 'the signature verifies over the account-and-rule digest');
});
