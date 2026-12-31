import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { judgeReadonly, knownCode } from '../src/readonly.ts';
// @ts-expect-error: plain JS for the browser, no types
import { KNOWN, verdicts } from '../site/check.js';

const { contracts: deployed, retired } = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));

test("the page's policy hashes are the deployed ones, with the CLI's verdicts", () => {
  for (const name of ['ozSpendingLimit', 'ozRecipientGuard', 'payeeCap']) {
    const h = deployed[name].hash;
    assert.deepEqual(KNOWN[h], knownCode(h), name);
  }
  assert.deepEqual(KNOWN[retired.payeeCap.hash], knownCode(retired.payeeCap.hash), 'retired payeeCap');
  assert.equal(Object.keys(KNOWN).length, 4);
});

test('the page words the four verdicts like the CLI', () => {
  const policy = StrKey.encodeContract(Buffer.alloc(32, 4));
  const today = new Date();
  const cases = [
    { expiresInDays: 29, runwayDays: 60, policies: [] },
    { expiresInDays: -2, runwayDays: 0, policies: [{ address: policy, known: knownCode(deployed.payeeCap.hash) }] },
    { expiresInDays: null, runwayDays: 3, policies: [{ address: policy }] },
    { expiresInDays: 29, runwayDays: null, policies: [{ address: policy, known: knownCode(deployed.ozRecipientGuard.hash) }] },
  ];
  for (const c of cases) {
    const page = verdicts(c, 7) as { title: string; status: string; detail: string }[];
    const cli = judgeReadonly({ ...c, minRunwayDays: 7, today });
    assert.deepEqual(page.map((v) => v.status), cli.map((r) => r.status), JSON.stringify(c));
    for (const i of [0, 1, 2]) assert.equal(page[i]!.detail, cli[i]!.detail, `${JSON.stringify(c)} #${i}`);
  }
});
