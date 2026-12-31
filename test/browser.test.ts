/**
 * The page's live check (site/agentgrade.js, the committed bundle) and the CLI's (`npm run check -- C…`, src/readonly.ts)
 * give the same grades, on recorded RPC answers for three accounts. Re-record from live RPC with RECORD_RPC=1.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import * as S from '@stellar/stellar-sdk';
import { checkReadonly, contextRules } from '../src/readonly.ts';

(globalThis as { StellarSdk?: unknown }).StellarSdk = S; // what the page's vendor/stellar-sdk.min.js provides
// @ts-expect-error: generated JS, no types
const page = await import('../site/agentgrade.js');

const record = process.env.RECORD_RPC === '1';
const source = S.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey(); // fixed, so requests match the recording
const payee = S.StrKey.encodeContract(S.hash(Buffer.from('agentgrade browser test payee'))); // an address no one uses
const FIXTURES = [
  // the demo account of docs/check-run-2026-12-30-readonly.txt: no policy, payee-cap, spending_limit, recipient_guard, both
  { account: 'CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL', network: 'testnet', url: 'https://soroban-testnet.stellar.org', passphrase: S.Networks.TESTNET },
  // report/mainnet/census-rules.csv: a token rule with a spending_limit build this repo hasn't graded, named from
  // report/mainnet/policy-codes.json rather than shown as unknown code
  { account: 'CAADMSFY7I3QSEGJA44VKXBNAVSJYYJ33MIRKEQHQVMOF46XDWKQSIR5', network: 'mainnet', url: 'https://mainnet.sorobanrpc.com', passphrase: S.Networks.PUBLIC, names: 'spending_limit (a mainnet build)' },
  // report/mainnet/census-rules.csv: a rule scoped to an app's contract, not a token, which read-only can't grade
  { account: 'CA23ULBRPG2ZWEMG7BRMCMZRAX474FGHXZ5UVIRFTQNKDDU7TWDHKUAF', network: 'mainnet', url: 'https://mainnet.sorobanrpc.com', passphrase: S.Networks.PUBLIC, notGraded: true },
];

/** A JSON-RPC server answering from the fixture file (or, recording, from the live RPC, once per request). */
async function replay(file: URL, upstream: string) {
  const answers: Record<string, unknown> = record ? {} : JSON.parse(readFileSync(file, 'utf8'));
  const missing: string[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { id, method, params } = JSON.parse(body);
    const key = `${method} ${JSON.stringify(params ?? null)}`;
    if (!(key in answers) && record) {
      const { result } = await (await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json() as { result: any };
      answers[key] = slim(method, result);
    }
    if (!(key in answers)) missing.push(key);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(key in answers ? { jsonrpc: '2.0', id, result: answers[key] } : { jsonrpc: '2.0', id, error: { code: -1, message: 'not in the recording' } }));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`, missing,
    close: () => { server.closeAllConnections(); server.close(); if (record) writeFileSync(file, JSON.stringify(answers, null, 1) + '\n'); },
  };
}

/** Keep recordings small: drop contract code bytes (their lifetimes stay). */
function slim(method: string, result: any) {
  if (method !== 'getLedgerEntries') return result;
  for (const e of result.entries ?? []) {
    const data = S.xdr.LedgerEntryData.fromXDR(e.xdr, 'base64') as any;
    if (!data.contractCode) continue;
    data.contractCode.code = Buffer.alloc(0);
    e.xdr = data.toXDR('base64');
  }
  return result;
}

const collect = async <T>(g: AsyncIterable<T>) => { const all: T[] = []; for await (const x of g) all.push(x); return all; };

for (const f of FIXTURES) {
  test(`the page and the CLI grade ${f.network} ${f.account.slice(0, 8)}… the same`, async () => {
    const rpc = await replay(new URL(`fixtures/rpc-${f.account}.json`, import.meta.url), f.url);
    try {
      const net = { server: new S.rpc.Server(rpc.url, { allowHttp: true }), passphrase: f.passphrase };
      const { rules } = await contextRules(net, f.account, source);
      const cli = await collect(checkReadonly(net, f.account, rules, payee, source));
      const shown = await page.check(f.account, { payee, source, networks: [{ name: f.network, url: rpc.url, passphrase: f.passphrase }] });
      assert.equal(shown.network, f.network);
      assert.deepEqual(await collect(shown.grades), cli);
      assert.deepEqual(rpc.missing, []);
      // the third account's rule isn't a token, so both say "not graded" with the same reason; the others grade
      assert.ok(cli.some((g) => ('notGraded' in f ? 'error' : 'results') in g), JSON.stringify(cli));
      if ('names' in f) assert.match(JSON.stringify(cli), new RegExp(`${f.names!.replace(/[()]/g, '\\$&')}: `));
      assert.doesNotMatch(JSON.stringify(cli), /code not graded here/);
    } finally { rpc.close(); }
  });
}

test("the page's grades of the demo account match the committed evidence's marks", async () => {
  const f = FIXTURES[0]!;
  const rpc = await replay(new URL(`fixtures/rpc-${f.account}.json`, import.meta.url), f.url);
  try {
    const shown = await page.check(f.account, { payee, source, networks: [{ name: f.network, url: rpc.url, passphrase: f.passphrase }] });
    const mark = { pass: '✔', fail: '✖', inconclusive: '?' } as const;
    const marks = (await collect(shown.grades) as { results?: { status: keyof typeof mark; title: string }[] }[])
      .flatMap((g) => g.results ?? []).map((r) => `${mark[r.status]} ${r.title}`);
    const evidence = readFileSync(new URL('../docs/check-run-2026-12-30-readonly.txt', import.meta.url), 'utf8')
      .split('\n').filter((l) => /^ {2}[✔✖?] /.test(l)).map((l) => l.trim().replace(/ {2,}.*$/, ''));
    assert.deepEqual(marks, evidence);
  } finally { rpc.close(); }
});
