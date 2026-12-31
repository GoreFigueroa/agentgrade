/**
 * The wasm hashes behind the mainnet policies the census labels spending_limit (report/mainnet/census-rules.csv), found
 * the census's way: the policy's code contains `get_spending_limit_data`. Read-only, from mainnet's public RPC; writes
 * report/mainnet/policy-codes.json, which src/readonly.ts reads so the check names these builds.
 *   node scripts/mainnet-policy-codes.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Address, Keypair, Networks, rpc, StrKey, xdr } from '@stellar/stellar-sdk';
import { contextRules } from '../src/readonly.ts';

const URL_ = 'https://mainnet.sorobanrpc.com';
const net = { server: new rpc.Server(URL_), passphrase: Networks.PUBLIC };
const source = Keypair.random().publicKey();
const csv = readFileSync(new URL('../report/mainnet/census-rules.csv', import.meta.url), 'utf8').trim().split('\n').slice(1);
const accounts = [...new Set(csv.map((l) => l.split(',')).filter((c) => c[6]!.includes('spending_limit')).map((c) => c[0]!))].sort();

const policies = new Set<string>();
for (const a of accounts) for (const { rule } of (await contextRules(net, a, source)).rules) for (const p of rule.policies ?? []) policies.add(p);

const instanceKey = (c: string) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(c).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent,
}));
const hashOf = new Map<string, string>();
const bytes = (b: unknown) => Buffer.from(Object.values(b as Record<string, number>));
for (const e of (await net.server.getLedgerEntries(...[...policies].map(instanceKey))).entries) {
  const d = (e.val.toXdrObject() as any).contractData;
  const hash = d.val.instance?.executable.wasmHash; // absent for a Stellar Asset Contract
  if (hash) hashOf.set(StrKey.encodeContract(bytes(d.contract.contractId)), bytes(hash).toString('hex'));
}
const codes: Record<string, { kind: string; policies: string[] }> = {};
for (const h of new Set(hashOf.values())) {
  const [code] = (await net.server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, 'hex') })))).entries;
  if (!code || !bytes((code.val.toXdrObject() as any).contractCode.code).includes('get_spending_limit_data')) continue;
  codes[h] = { kind: 'spending_limit', policies: [...hashOf].filter(([, x]) => x === h).map(([p]) => p).sort() };
}
const out = {
  ranAt: new Date().toISOString(), rpc: URL_,
  method: `The policies of the ${accounts.length} mainnet accounts whose rules report/mainnet/census-rules.csv labels spending_limit; a code counts when it contains get_spending_limit_data, as in scripts/census-grade.ts.`,
  codes,
};
writeFileSync(new URL('../report/mainnet/policy-codes.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${policies.size} policies on ${accounts.length} accounts; ${Object.keys(codes).length} spending_limit code(s): report/mainnet/policy-codes.json`);
