import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import { judgeReadonly, knownCode, policyStateKeys, ruleContracts } from '../src/readonly.ts';
import { parseGradeArgs, UsageError } from '../src/target.ts';

const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const verifier = StrKey.encodeContract(Buffer.alloc(32, 3));
const policy = StrKey.encodeContract(Buffer.alloc(32, 4));
const token = StrKey.encodeContract(Buffer.alloc(32, 2));
const payee = Keypair.random().publicKey();
const today = new Date('2026-12-29T00:00:00Z');

test('--readonly grades without the agent key', () => {
  const t = parseGradeArgs([account, '--rule', '2', '--payee', payee, '--readonly'], {});
  assert.equal(t.readonly, true);
  assert.equal(t.agent, undefined);
  assert.throws(() => parseGradeArgs([account, '--rule', '2', '--payee', payee], {}), UsageError);
});

test('reads the verifiers, policies and token a rule names', () => {
  const rule = {
    context_type: ['CallContract', token],
    signers: [['External', verifier, new Uint8Array(32)], ['Delegated', account]],
    policies: [policy],
  };
  assert.deepEqual(ruleContracts(rule), { verifiers: [verifier], policies: [policy], token });
});

test("a policy's per-account state is looked up at the key shapes of the policies graded here", () => {
  const keys = policyStateKeys(policy, account, 2);
  const names = keys.map((k) => {
    const d = (k.toXdrObject() as unknown as { contractData: { key: { vec: { sym: { bytes: Uint8Array } }[] }; durability: number } }).contractData;
    assert.equal(d.durability, xdr.ContractDataDurability.persistent.value);
    return Buffer.from(d.key.vec[0]!.sym.bytes).toString();
  });
  assert.deepEqual(names.sort(), ['AccountContext', 'Params', 'Recipients', 'Window']);
});

test('recognises policy code byte for byte, and nothing else', () => {
  assert.equal(knownCode('6389eacb347eb7c242c6a7f132d11639d59fe2fa13b148d6359fd7bf43e5df6c')?.name, "OpenZeppelin's spending_limit");
  assert.equal(knownCode('fd7628b3a5cf001facb8c7de1b7c3fa9fc82e9bdeedfb7e36edae717bad90f0d')?.x402, false);
  assert.equal(knownCode('f7181de28a26dcff70fc82fcdb03cb8238a2e0d5e6fdb01de0b2ecef4b1f25ee')?.x402, true);
  assert.equal(knownCode('00'.repeat(32)), undefined);
  // a mainnet build the census labels spending_limit: named, with no x402 verdict of its own
  const mainnet = knownCode('9bc17db0a804d6c82231a268c43bac1413650ea92cac0022e0d0a3b66ddc8189');
  assert.equal(mainnet?.name, 'spending_limit (a mainnet build)');
  assert.equal(mainnet?.x402, undefined);
  const r = judgeReadonly({ expiresInDays: null, runwayDays: 24, minRunwayDays: 7, today, policies: [{ address: 'CDB2CVES', known: mainnet }] });
  assert.equal(r.find((x) => x.id === 'policies')?.status, 'inconclusive');
});

test('a rule with no policy can be drained, even without the key to prove it', () => {
  const r = judgeReadonly({ expiresInDays: 29, runwayDays: 60, minRunwayDays: 7, today, policies: [] });
  assert.equal(r.find((x) => x.id === 'policies')?.status, 'fail');
  assert.equal(r.find((x) => x.id === 'idle-runway')?.status, 'pass');
  assert.equal(r.find((x) => x.id === 'needs-key')?.status, 'inconclusive');
});

test("a known policy carries the verdict it got live; an unknown one doesn't pass", () => {
  const guard = knownCode('fd7628b3a5cf001facb8c7de1b7c3fa9fc82e9bdeedfb7e36edae717bad90f0d');
  const cap = knownCode('f7181de28a26dcff70fc82fcdb03cb8238a2e0d5e6fdb01de0b2ecef4b1f25ee');
  const refused = judgeReadonly({ expiresInDays: 29, runwayDays: 60, minRunwayDays: 7, today, policies: [{ address: policy, known: guard }] });
  assert.equal(refused.find((x) => x.id === 'policies')?.status, 'fail');
  assert.match(refused.find((x) => x.id === 'policies')!.detail, /x402 refuses/);
  const payable = judgeReadonly({ expiresInDays: 29, runwayDays: 60, minRunwayDays: 7, today, policies: [{ address: policy, known: cap }] });
  assert.equal(payable.find((x) => x.id === 'policies')?.status, 'pass');
  const unknown = judgeReadonly({ expiresInDays: 29, runwayDays: 3, minRunwayDays: 7, today, policies: [{ address: policy }] });
  assert.equal(unknown.find((x) => x.id === 'policies')?.status, 'inconclusive');
  assert.equal(unknown.find((x) => x.id === 'idle-runway')?.status, 'fail');
});
