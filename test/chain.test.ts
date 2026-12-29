import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bid, DAY, dueForKeepAlive } from '../src/chain.ts';
import { runwayFrom } from '../src/grade.ts';

const at = 1_000_000; // the latest ledger
const entry = (daysLeft: number | undefined, id = 'k') => ({ key: id, liveUntilLedgerSeq: daysLeft === undefined ? undefined : at + daysLeft * DAY });

test('the runway is the shortest lifetime, minus the 29 days below which the account tops entries up', () => {
  assert.equal(runwayFrom([entry(90), entry(120)], at), 61);
  assert.equal(runwayFrom([entry(90), entry(40)], at), 11);
  assert.equal(runwayFrom([entry(89.9)], at), 60); // whole days, rounded down
});

test('an entry already under the top-up threshold means payments pay rent now', () => {
  assert.equal(runwayFrom([entry(90), entry(12)], at), 0);
});

test('entries with no lifetime (none exist yet) give no runway rather than a wrong one', () => {
  assert.equal(runwayFrom([], at), null);
  assert.equal(runwayFrom([entry(undefined)], at), null);
  assert.equal(runwayFrom([entry(undefined), entry(90)], at), 61);
});

test('keep-alive extends only the entries with less than the lead left', () => {
  const due = dueForKeepAlive([entry(30, 'a'), entry(89, 'b'), entry(95, 'c'), entry(undefined, 'd')], at, 90);
  assert.deepEqual(due.map((e) => e.key), ['a', 'b']);
});

test('the inclusion fee bid follows the network but stays between the minimum and 0.01 XLM', () => {
  assert.equal(bid('37718'), '37718');
  assert.equal(bid('50'), '100');
  assert.equal(bid('900000'), '100000');
});
