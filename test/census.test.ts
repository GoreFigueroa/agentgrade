import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ci, wilson } from '../src/stats.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { summary: s } = JSON.parse(read('report/census.json'));
const n = (x: number) => x.toLocaleString('en-US');
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
const T = s.fork.CallContract;
const multi = s.accounts.withRules - s.accounts.rulesPerAccount['1'];

// The README, docs/CENSUS.md and the live page quote the census by hand; these are the numbers they quote, from the data.
const quoted = [
  n(s.accounts.found), n(s.accounts.archived), pct(s.accounts.archived, s.accounts.found), n(multi), n(s.rules.extra),
  pct(s.rules.extraNeverExpires, s.rules.extra), pct(s.rules.extraNoPolicy, s.rules.extra), n(s.rules.extraNoPolicyNeverExpires),
  n(T.ran), pct(T.paysAnAddressNoRuleNames, T.ran), pct(T.sendsWholeBalance, T.ran), `${T.nonTransferEvents} of the ${T.paysAnAddressNoRuleNames}`,
  pct(s.rules.ruleEntry.topUpDue + s.rules.ruleEntry.archived, s.rules.total),
  ci(T.paysAnAddressNoRuleNames, T.ran), ci(T.sendsWholeBalance, T.ran),
];

test('the README and docs/CENSUS.md quote the census data', () => {
  const readme = read('README.md') + read('docs/CENSUS.md');
  for (const q of quoted) assert.ok(readme.includes(q), q);
});

test('the live page quotes the census data', () => {
  const page = read('site/index.html');
  for (const q of [n(s.accounts.found), n(s.accounts.archived), pct(s.accounts.archived, s.accounts.found), n(s.rules.extra),
    pct(s.rules.extraNeverExpires, s.rules.extra), pct(T.paysAnAddressNoRuleNames, T.ran), pct(T.sendsWholeBalance, T.ran),
    pct(T.approvesASpender, T.ran), pct(T.ran - T.paysAnAddressNoRuleNames, T.ran), `${T.nonTransferEvents} of the ${T.paysAnAddressNoRuleNames}`,
    pct(s.rules.ruleEntry.topUpDue + s.rules.ruleEntry.archived, s.rules.total),
    ci(T.paysAnAddressNoRuleNames, T.ran), ci(T.sendsWholeBalance, T.ran)]) assert.ok(page.includes(q), q);
});

test('wilson intervals match known values', () => {
  const r = (xs: number[]) => xs.map((x) => Math.round(x * 1e4) / 1e4);
  assert.deepEqual(r(wilson(0, 10)), [0, 0.2775]);
  assert.deepEqual(r(wilson(10, 10)), [0.7225, 1]);
  assert.deepEqual(r(wilson(81, 263)), [0.2553, 0.3662]);
  assert.equal(ci(50, 121), '32.9–50.2%');
});
