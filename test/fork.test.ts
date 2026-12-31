import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { asUnnamedPayee, judgeFork, type ForkRun } from '../src/fork.ts';
import { parseGradeArgs } from '../src/target.ts';

const token = StrKey.encodeContract(Buffer.alloc(32, 2));
const policy = StrKey.encodeContract(Buffer.alloc(32, 4));
const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const today = new Date('2026-12-30T00:00:00Z');
const facts = { expiresInDays: 20, runwayDays: 60 };
const transfer = { contract: token, topic: 'transfer' };
const refused = { ok: false as const, error: 'Error(Auth, InvalidAction) <- Error(Contract, #6)' };
const status = (f: ForkRun) => Object.fromEntries(judgeFork(f, token, facts, 7, today).map((r) => [r.id, r.status]));

test('--fork grades without the agent key', () => {
  const t = parseGradeArgs([account, '--rule', '1', '--payee', account, '--fork'], {});
  assert.equal(t.fork, true);
  assert.equal(t.readonly, true);
  assert.equal(t.agent, undefined);
});

test('a capped rule on the fork passes all eight checks, and x402 is marked as modelled', () => {
  const results = judgeFork({ ledger: 1, setup: 'ok', payment: { ok: true, fee: 9_500, events: [transfer] }, approve: refused, stranger: refused, drain: refused }, token, facts, 7, today);
  assert.ok(results.every((r) => r.status === 'pass'), JSON.stringify(results));
  assert.match(results.find((r) => r.id === 'x402-payable')!.detail, /modelled on the fork/);
});

test("a policy's own event fails x402's shape, whatever the fee", () => {
  const s = status({ ledger: 1, setup: 'ok', payment: { ok: true, fee: 9_500, events: [{ contract: policy, topic: 'spending_limit_enforced' }, transfer] }, approve: refused, stranger: refused, drain: refused });
  assert.equal(s['x402-shape'], 'fail');
  assert.equal(s['x402-payable'], 'fail');
});

test('the fork under-estimates fees, so only a clear margin decides x402-payable', () => {
  const at = (fee: number) => status({ ledger: 1, setup: 'ok', payment: { ok: true, fee, events: [transfer] }, approve: refused, stranger: refused, drain: refused })['x402-payable'];
  assert.equal(at(20_000), 'pass');
  assert.equal(at(30_000), 'inconclusive');
  assert.equal(at(60_000), 'fail');
});

test('an open rule fails the drain checks; a fork that could not set up is a failed payment, not a pass', () => {
  const open = { ok: true as const, fee: 9_000, events: [transfer] };
  const s = status({ ledger: 1, setup: 'ok', payment: open, approve: open, stranger: open, drain: open });
  assert.deepEqual([s['blocks-approve'], s['blocks-stranger'], s['caps-amount']], ['fail', 'fail', 'fail']);
  const broken = status({ ledger: 1, setup: 'the account refused add_signer' });
  assert.equal(broken['pays-payee'], 'fail');
  assert.equal(broken['blocks-stranger'], 'inconclusive');
});

test('check without a payee: paying an address no rule names is the failure; a refusal skips the checks that need a payment', () => {
  const open = { ok: true as const, fee: 9_500, events: [transfer] };
  const paid = asUnnamedPayee(judgeFork({ ledger: 1, setup: 'ok', payment: open, approve: open, stranger: open, drain: open }, token, facts, 7, today));
  assert.equal(paid.find((r) => r.id === 'blocks-unnamed')!.status, 'fail');
  assert.equal(paid.length, 8);
  const guarded = asUnnamedPayee(judgeFork({ ledger: 1, setup: 'ok', payment: refused, approve: refused, stranger: refused, drain: refused }, token, facts, 7, today));
  assert.deepEqual(guarded.map((r) => [r.id, r.status]), [['blocks-unnamed', 'pass'], ['rule-expires', 'pass'], ['idle-runway', 'pass'], ['needs-payee', 'inconclusive']]);
  const broken = asUnnamedPayee(judgeFork({ ledger: 1, setup: 'the account refused add_signer' }, token, facts, 7, today));
  assert.equal(broken[0]!.status, 'inconclusive');
});
