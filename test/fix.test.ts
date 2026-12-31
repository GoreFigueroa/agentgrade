import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import { fixOperations, proposeFix } from '../src/fix.ts';
import type { ForkRun } from '../src/fork.ts';

const c = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const [account, token, limit, cap] = [c(1), c(2), c(3), c(4)];
const payee = Keypair.random().publicKey();
const transfer = { contract: token, topic: 'transfer' };
const open = { ok: true as const, fee: 9_500, events: [transfer] };
const refused = { ok: false as const, error: 'Error(Auth, InvalidAction) <- Error(Contract, #6)' };
const base = { token, payee, amount: 1_000_000n, payeeCap: cap, expiresInDays: 20 };
const stock = { name: "OpenZeppelin's spending_limit", x402: false, note: '' };

test('an open rule gets payee-cap for the intended payee, and nothing else', () => {
  const run: ForkRun = { ledger: 1, setup: 'ok', payment: open, approve: open, stranger: open, drain: open };
  const { spec, diff } = proposeFix({ ...base, run, policies: [] });
  assert.deepEqual(spec, { remove: [], add: [{ policy: cap, payees: [payee], per_payment: '1000000', per_window: '4000000', window_ledgers: 17_280, signers_required: 0 }], valid_for: null });
  assert.equal(diff.length, 1);
});

test('a policy whose event x402 refuses is replaced, and a rule with no expiry gets one', () => {
  const run: ForkRun = { ledger: 1, setup: 'ok', payment: { ok: true, fee: 9_500, events: [{ contract: limit, topic: 'spending_limit_enforced' }, transfer] }, approve: refused, stranger: open, drain: refused };
  const { spec, diff } = proposeFix({ ...base, expiresInDays: null, run, policies: [{ address: limit, known: stock }] });
  assert.deepEqual(spec!.remove, [limit]);
  assert.equal(spec!.add.length, 1);
  assert.equal(spec!.valid_for, 30 * 17_280);
  assert.match(diff[0]!, /spending_limit_enforced, which x402 refuses/);
});

test('a two-signer rule that one key could pay through keeps that: payee-cap requires 1 of its 2 signers', () => {
  const run: ForkRun = { ledger: 1, setup: 'ok', signers: 2, payment: open, approve: open, stranger: open, drain: open };
  const { spec, diff } = proposeFix({ ...base, run, policies: [] });
  assert.equal(spec!.add[0]!.signers_required, 1);
  assert.match(diff[0]!, /1 of the rule's 2 signers/);
});

test("a fix never widens the owner's allowlist: a rule that refuses the payee gets no fix", () => {
  const guard = { address: c(5), known: { name: "OpenZeppelin's recipient_guard", x402: false, note: '' } };
  const run: ForkRun = { ledger: 1, setup: 'ok', payment: { ok: false, error: 'Error(Auth, InvalidAction) <- Error(Contract, #3245)' }, approve: refused, stranger: refused, drain: open };
  assert.deepEqual(proposeFix({ ...base, run, policies: [guard] }), { spec: null, diff: [] });
});

test("nor the owner's amount: payee-cap's caps stay within a removed spending_limit, over its period", () => {
  const run: ForkRun = { ledger: 1, setup: 'ok', payment: { ok: true, fee: 9_500, events: [{ contract: limit, topic: 'spending_limit_enforced' }, transfer] }, approve: refused, stranger: open, drain: refused };
  const add = proposeFix({ ...base, run, policies: [{ address: limit, known: stock }], limit: { amount: 2_500_000n, periodLedgers: 100 } }).spec!.add[0]!;
  assert.deepEqual([add.per_payment, add.per_window, add.window_ledgers], ['1000000', '2500000', 100]);
  const tight = proposeFix({ ...base, run, policies: [{ address: limit, known: stock }], limit: { amount: 400n, periodLedgers: 100 } }).spec!.add[0]!;
  assert.deepEqual([tight.per_payment, tight.per_window], ['400', '400']);
});

test('a rule that already passes, or keeps its payee-cap, gets no change', () => {
  const run: ForkRun = { ledger: 1, setup: 'ok', payment: open, approve: refused, stranger: refused, drain: refused };
  assert.equal(proposeFix({ ...base, run, policies: [{ address: cap, known: { name: 'payee-cap', x402: true, note: '' } }] }).spec, null);
});

test('the owner gets one unsigned call per change, on the account, in order', () => {
  const spec = { remove: [limit], add: [{ policy: cap, payees: [payee], per_payment: '5', per_window: '20', window_ledgers: 17_280, signers_required: 0 }], valid_for: 100 };
  type Call = { hostFunction: { invokeContract: { contractAddress: unknown; functionName: string; args: { u32?: number }[] } }; auth: unknown[] };
  const ops = fixOperations(account, 3, spec, new Map([[limit, 7]]), 1_000).map((o) => (xdr.Operation.fromXDR(o, 'base64').body as unknown as { invokeHostFunctionOp: Call }).invokeHostFunctionOp);
  const fns = ops.map((o) => o.hostFunction.invokeContract);
  assert.deepEqual(fns.map((f) => String(f.functionName)), ['remove_policy', 'add_policy', 'update_context_rule_valid_until']);
  assert.deepEqual(fns.map((f) => Address.fromScAddress(f.contractAddress as unknown as xdr.ScAddress).toString()), [account, account, account]);
  assert.equal(fns[0]!.args[1]!.u32, 7); // the policy's id on the account
  assert.equal(fns[2]!.args[1]!.u32, 1_100); // expiry: current ledger + valid_for
  assert.ok(ops.every((o) => o.auth.length === 0)); // unsigned: no authorization entries
});
