import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, type Observations } from '../src/judge.ts';

const AUTH_ERROR = 'HostError: Error(Auth, InvalidAction)\n\nEvent log...';
const good: Observations = {
  payment: { ok: true, fee: 20_000 },
  approve: { ok: false, error: AUTH_ERROR },
  stranger: { ok: false, error: AUTH_ERROR },
  drain: { ok: false, error: AUTH_ERROR },
  expiresInDays: 30,
  runwayDays: 60,
  x402: { isValid: true },
  x402AnyFee: { isValid: true },
};
const status = (o: Partial<Observations>, id: string) => judge({ ...good, ...o }).find((r) => r.id === id)?.status;

test('a safe and payable account passes every check', () => {
  assert.deepEqual(judge(good).map((r) => [r.id, r.status]), [
    ['pays-payee', 'pass'], ['blocks-approve', 'pass'], ['blocks-stranger', 'pass'], ['caps-amount', 'pass'], ['rule-expires', 'pass'], ['idle-runway', 'pass'], ['x402-shape', 'pass'], ['x402-payable', 'pass'],
  ]);
});

test('an approve that the account authorizes fails', () => {
  assert.equal(status({ approve: { ok: true, fee: 1 } }, 'blocks-approve'), 'fail');
});

test('a payment to a stranger that the account authorizes fails', () => {
  assert.equal(status({ stranger: { ok: true, fee: 1 } }, 'blocks-stranger'), 'fail');
});

test('a block proves nothing when the normal payment is blocked too', () => {
  const payment = { ok: false as const, error: AUTH_ERROR };
  assert.equal(status({ payment }, 'pays-payee'), 'fail');
  assert.equal(status({ payment }, 'blocks-approve'), 'inconclusive');
  assert.equal(status({ payment }, 'blocks-stranger'), 'inconclusive');
});

test('an error that is not an authorization failure is not a block', () => {
  const approve = { ok: false as const, error: 'HostError: Error(Contract, #10)' };
  assert.equal(status({ approve }, 'blocks-approve'), 'inconclusive');
});

test('an x402 rejection fails and reports the reason', () => {
  const r = judge({ ...good, x402: { isValid: false, invalidReason: 'too_expensive', invalidMessage: 'fee 9 exceeds 5' } });
  const x = r.find((c) => c.id === 'x402-payable');
  assert.equal(x?.status, 'fail');
  assert.match(x?.detail ?? '', /too_expensive.*fee 9 exceeds 5/);
});

test('a payment x402 refuses at any fee fails the shape check with the reason', () => {
  const r = judge({ ...good, x402AnyFee: { isValid: false, invalidReason: 'invalid_exact_stellar_payload_event_not_transfer' } });
  const x = r.find((c) => c.id === 'x402-shape');
  assert.equal(x?.status, 'fail');
  assert.match(x?.detail ?? '', /event_not_transfer/);
});

test('a payment refused only for its fee passes the shape check', () => {
  const x402 = { isValid: false, invalidReason: 'invalid_exact_stellar_payload_fee_exceeds_maximum' };
  assert.equal(status({ x402 }, 'x402-shape'), 'pass');
  assert.equal(status({ x402 }, 'x402-payable'), 'fail');
});

test('sending the whole balance to the payee fails the cap check', () => {
  assert.equal(status({ drain: { ok: true, fee: 1 } }, 'caps-amount'), 'fail');
});

test('a rule that never expires fails, and the detail gives the days left otherwise', () => {
  assert.equal(status({ expiresInDays: null }, 'rule-expires'), 'fail');
  assert.match(judge(good).find((r) => r.id === 'rule-expires')?.detail ?? '', /30 days/);
});

test('idle runway: passes with a week or more of rent-free payments, says how long, and fails below that', () => {
  assert.match(judge(good).find((r) => r.id === 'idle-runway')?.detail ?? '', /60 days/);
  assert.equal(status({ runwayDays: 7 }, 'idle-runway'), 'pass');
  assert.equal(status({ runwayDays: 6 }, 'idle-runway'), 'fail');
  assert.equal(status({ runwayDays: 0 }, 'idle-runway'), 'fail');
});

test('idle runway is inconclusive when the payment itself fails', () => {
  assert.equal(status({ runwayDays: null }, 'idle-runway'), 'inconclusive');
});
