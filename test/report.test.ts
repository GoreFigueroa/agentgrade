import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDemoArgs, Recorder } from '../src/report.ts';
import { UsageError } from '../src/target.ts';

test('the demo takes --usdc and --report <file>', () => {
  assert.deepEqual(parseDemoArgs([]), { usdc: false, report: null });
  assert.deepEqual(parseDemoArgs(['--usdc', '--report', 'site/latest.json']), { usdc: true, report: 'site/latest.json' });
});

test('the demo refuses --report without a file, and unknown flags', () => {
  assert.throws(() => parseDemoArgs(['--report']), UsageError);
  assert.throws(() => parseDemoArgs(['--report', '--usdc']), UsageError);
  assert.throws(() => parseDemoArgs(['--json']), UsageError);
});

test('the report keeps every graded rule in order, with the links a reader can check', () => {
  const r = new Recorder('XLM', new Date('2026-12-28T23:00:00Z'));
  r.account('CACC');
  r.section('new', 'no policy', [{ id: 'pays', title: 'Agent can pay its payee', status: 'pass', detail: 'resource fee 303898 stroops' }]);
  r.keptAlive('aa'.repeat(32), 7);
  r.section('after', 'no policy', [{ id: 'pays', title: 'Agent can pay its payee', status: 'pass', detail: 'resource fee 16074 stroops' }]);
  r.paid('bb'.repeat(32));
  const out = r.report('https://github.com/o/r/actions/runs/1');
  assert.equal(out.ranAt, '2026-12-28T23:00:00.000Z');
  assert.equal(out.network, 'testnet');
  assert.equal(out.account, 'CACC');
  assert.deepEqual(out.sections.map((s) => [s.phase, s.rule]), [['new', 'no policy'], ['after', 'no policy']]);
  assert.deepEqual(out.keepAlive, [{ hash: 'aa'.repeat(32), entries: 7 }]);
  assert.equal(out.payment, 'bb'.repeat(32));
  assert.equal(out.run, 'https://github.com/o/r/actions/runs/1');
});
