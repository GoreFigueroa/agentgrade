/**
 * Grade every live OpenZeppelin smart account found by census-discover.ts, without keys.
 *
 * 1. Every rule of every live account, read straight from its storage (stellar-accounts 0.5-0.6 and 0.7-0.8 layouts):
 *    context, expiry, signers, policies and the rent clock of the rule's entry.
 * 2. A seeded random sample of the rules after each account's first, graded on a fork of testnet (fork/src/main.rs):
 *    the rule's signers are swapped for throwaway keys and the rule's own policies decide.
 *
 *   node scripts/census-grade.ts [--sample N] [--workers N (parallel fork runs, default 4)] [--limit N (accounts, for a quick try)]   writes report/census.json, report/census-rules.csv, report/census-grade.log
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Address, scValToNative, StrKey, xdr } from '@stellar/stellar-sdk';
import { DAY, RPC_URL } from '../src/chain.ts';
import { runFork, type ForkRun } from '../src/fork.ts';

const { values } = parseArgs({ options: { sample: { type: 'string', default: '2600' }, limit: { type: 'string' }, workers: { type: 'string', default: '4' } } });
const REPORT = process.env.REPORT_DIR || new URL('../report/', import.meta.url).pathname;
const deployed = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
const codes = JSON.parse(readFileSync(`${REPORT}census-codes.json`, 'utf8'));
const [, ...lines] = readFileSync(`${REPORT}census-accounts.csv`, 'utf8').trim().split('\n');
const found = { archiveLedger: codes.archiveLedger, accounts: lines.map((l) => {
  const [address = '', wasmHash, getContextRule, own, archived] = l.split(',');
  return { address, wasmHash, getContextRule: getContextRule === 'true', own: own === 'true', archived: archived === 'true' };
}) };
const started = Date.now();
const logLines: string[] = [];
const log = (s: string) => { const l = `[${((Date.now() - started) / 1000).toFixed(0)}s] ${s}`; console.log(l); logLines.push(l); };

async function rpc(method: string, params: unknown) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await (await fetch(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json() as { result?: any; error?: unknown };
      if (r.result) return r.result;
      throw new Error(JSON.stringify(r.error));
    } catch (e) {
      if (attempt === 6) throw e;
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
}

type Got = { val: any; liveUntil: number | undefined };
/** Ledger entries by key (base64), 200 per request (the RPC's limit), four requests at a time. */
async function entries(keys: string[]): Promise<Map<string, Got>> {
  const out = new Map<string, Got>();
  const unique = [...new Set(keys)];
  const batches = Array.from({ length: Math.ceil(unique.length / 200) }, (_, i) => unique.slice(i * 200, i * 200 + 200));
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < batches.length) {
      const r = await rpc('getLedgerEntries', { keys: batches[next++] });
      latest = r.latestLedger;
      for (const e of r.entries ?? []) out.set(e.key, { val: xdr.LedgerEntryData.fromXDR(e.xdr, 'base64'), liveUntil: e.liveUntilLedgerSeq });
    }
  }));
  return out;
}
let latest = 0;

const dataKey = (contract: string, key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(), key, durability: xdr.ContractDataDurability.persistent })).toXDR('base64');
const instanceKey = (c: string) => dataKey(c, xdr.ScVal.scvLedgerKeyContractInstance());
const sym = (name: string, ...args: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...args]);
const u32 = (n: number) => xdr.ScVal.scvU32(n);
const native = (g: Got | undefined) => (g ? scValToNative(g.val.contractData.val) : undefined);
const instance = (g: Got | undefined) => g?.val.contractData.val.instance as { executable: any; storage?: { key: xdr.ScVal; val: xdr.ScVal }[] } | undefined;

// 1. Every rule, from storage.
const accounts = found.accounts.filter((a: any) => !a.archived && a.getContextRule).slice(0, values.limit ? Number(values.limit) : undefined);
log(`${found.accounts.length} accounts found; ${accounts.length} live with get_context_rule (${found.accounts.filter((a: any) => a.archived).length} archived, not graded)`);
const inst = await entries(accounts.map((a: any) => instanceKey(a.address)));
type Layout = 'v07' | 'v05' | 'other';
const meta = new Map<string, { layout: Layout; nextId: number }>();
for (const a of accounts) {
  const storage = new Map((instance(inst.get(instanceKey(a.address)))?.storage ?? []).map((m) => [String([scValToNative(m.key)].flat()[0]), scValToNative(m.val)]));
  const nextId = Number(storage.get('NextId') ?? 0);
  meta.set(a.address, { layout: storage.has('NextSignerId') ? 'v07' : storage.has('NextId') ? 'v05' : 'other', nextId });
}
const MAX_RULES = 64; // shortcut: rule ids past 64 aren't read; raise it if the log reports accounts with more
const ruleKeys = (a: string, id: number, layout: Layout) => layout === 'v07' ? [dataKey(a, sym('ContextRuleData', u32(id)))]
  : [dataKey(a, sym('Meta', u32(id))), dataKey(a, sym('Signers', u32(id))), dataKey(a, sym('Policies', u32(id)))];
const keys: string[] = [];
for (const [a, m] of meta) for (let id = 0; id < Math.min(m.nextId, MAX_RULES); id++) if (m.layout !== 'other') keys.push(...ruleKeys(a, id, m.layout));
log(`layouts: ${[...meta.values()].filter((m) => m.layout === 'v07').length} stellar-accounts 0.7-0.8, ${[...meta.values()].filter((m) => m.layout === 'v05').length} 0.5-0.6, `
  + `${[...meta.values()].filter((m) => m.layout === 'other').length} other (not read); ${[...meta.values()].filter((m) => m.nextId > MAX_RULES).length} accounts with over ${MAX_RULES} rule ids`);
const ruleData = await entries(keys);

type Signer = ['External', string, Uint8Array] | ['Delegated', string];
interface Rule { account: string; id: number; context: string; target?: string; validUntil: number | null; signers: Signer[]; signerIds?: number[]; policyIds?: number[]; policies: string[]; liveUntil?: number }
const rules: Rule[] = [];
for (const [account, m] of meta) {
  for (let id = 0; id < Math.min(m.nextId, MAX_RULES); id++) {
    if (m.layout === 'other') break;
    const [k0, k1, k2] = ruleKeys(account, id, m.layout);
    const head = ruleData.get(k0!);
    if (!head) continue; // removed, or archived
    const r = native(head) as { context_type: unknown[]; valid_until?: number | null; signer_ids?: number[]; policy_ids?: number[] };
    const [context, target] = r.context_type as [string, unknown];
    rules.push({ account, id, context, target: typeof target === 'string' ? target : undefined, validUntil: r.valid_until ?? null,
      signers: m.layout === 'v05' ? (native(ruleData.get(k1!)) ?? []) : [], policies: m.layout === 'v05' ? (native(ruleData.get(k2!)) ?? []) : [],
      signerIds: r.signer_ids?.map(Number), policyIds: r.policy_ids?.map(Number), liveUntil: head.liveUntil });
  }
}
// 0.7-0.8 keep signers and policies in account-wide registries.
const reg = await entries(rules.flatMap((r) => [...(r.signerIds ?? []).map((i) => dataKey(r.account, sym('SignerData', u32(i)))), ...(r.policyIds ?? []).map((i) => dataKey(r.account, sym('PolicyData', u32(i))))]));
for (const r of rules) {
  if (r.signerIds) r.signers = r.signerIds.map((i) => (native(reg.get(dataKey(r.account, sym('SignerData', u32(i))))) as { signer: Signer } | undefined)?.signer).filter(Boolean) as Signer[];
  if (r.policyIds) r.policies = r.policyIds.map((i) => (native(reg.get(dataKey(r.account, sym('PolicyData', u32(i))))) as { policy: string } | undefined)?.policy).filter(Boolean) as string[];
}
log(`${rules.length} rules read on ${new Set(rules.map((r) => r.account)).size} accounts; ledger ${latest}`);

// What runs behind each policy and each scoped target: wasm exports for policies, asset contract or not for targets.
const targets = [...new Set([...rules.flatMap((r) => r.policies), ...rules.flatMap((r) => (r.target ? [r.target] : []))])];
const tInst = await entries(targets.map(instanceKey));
const execOf = (c: string) => instance(tInst.get(instanceKey(c)))?.executable;
/** The bytes inside the SDK's XDR wrappers (Hash and friends keep them in `value`). */
const bytesOf = (x: any): Uint8Array => (x instanceof Uint8Array ? x : bytesOf(x.value));
const wasmOf = (c: string): string | undefined => { const h = execOf(c)?.wasmHash; return h ? Buffer.from(bytesOf(h)).toString('hex') : undefined; };
const codeKey = (h: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, 'hex') })).toXDR('base64');
const policyCodes = await entries([...new Set(rules.flatMap((r) => r.policies).map(wasmOf).filter(Boolean) as string[])].map(codeKey));
const known = Object.fromEntries(Object.entries(deployed.contracts as Record<string, { hash: string }>).map(([n, c]) => [c.hash, n]));
/** A policy by its code: OpenZeppelin's stock policies by their exported functions, this repo's by hash. */
function policyKind(p: string) {
  const h = wasmOf(p);
  if (!h) return execOf(p)?.type === 'contractExecutableExternalRef' ? 'other (external-ref code)' : 'unreadable';
  if (known[h]) return known[h] === 'payeeCap' ? 'payee-cap (this project)' : known[h] === 'ozRecipientGuard' ? 'recipient_guard (this project\'s build)' : 'spending_limit (this project\'s build)';
  const code = policyCodes.get(codeKey(h))?.val.contractCode.code as Uint8Array | undefined;
  const has = (name: string) => !!code && Buffer.from(code).includes(name);
  return has('get_spending_limit_data') ? 'spending_limit' : has('get_signer_weights') ? 'weighted_threshold' : has('get_threshold') ? 'simple_threshold' : 'other';
}
const isAsset = (c: string) => execOf(c)?.type === 'contractExecutableStellarAsset';
const signerKind = (s: Signer) => s[0] === 'Delegated' ? (StrKey.isValidEd25519PublicKey(s[1]) ? 'delegated G account' : 'delegated contract')
  : s[2].length === 32 ? 'external 32-byte key (Ed25519)' : s[2].length >= 65 ? 'external key of 65 bytes or more (secp256r1 passkey)' : `external ${s[2].length}-byte key`;
const own = new Set(found.accounts.filter((a: any) => a.own).map((a: any) => a.address));
const first = new Map<string, number>();
for (const r of rules) first.set(r.account, Math.min(first.get(r.account) ?? Infinity, r.id));
const days = (ledger: number) => Math.floor((ledger - latest) / DAY);
const rows = rules.map((r) => ({
  account: r.account, rule: r.id, own: own.has(r.account), first: first.get(r.account) === r.id, context: r.context,
  target: r.target ? (isAsset(r.target) ? 'asset contract' : 'contract') : '',
  policies: r.policies.map(policyKind).sort().join('+'), signers: r.signers.map(signerKind).sort().join('+'),
  expires: r.validUntil === null ? 'never' : r.validUntil < latest ? 'expired' : `in ${days(r.validUntil)} days`,
  ttlDays: r.liveUntil === undefined ? '' : days(r.liveUntil),
}));

// 2. A fork grade of a seeded sample of the rules after each account's first, on accounts this project didn't deploy.
let seed = 20261230;
const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const pool = rules.filter((r) => first.get(r.account) !== r.id && !own.has(r.account) && meta.get(r.account)!.layout === 'v07'
  && r.signers.length > 0 && (r.context === 'Default' || (r.target && isAsset(r.target))) && (r.validUntil === null || r.validUntil >= latest));
const sample = pool.map((r) => [rand(), r] as const).sort((a, b) => a[0] - b[0]).slice(0, Number(values.sample)).map(([, r]) => r);
log(`fork sample: ${sample.length} of ${pool.length} eligible rules (not an account's first rule, unexpired, on an asset contract or any contract, 0.7-0.8)`);
const PAYEE = StrKey.encodeContract(Buffer.alloc(32, 9)); // an address no rule names
const graded: { account: string; rule: number; context: string; policies: string; asset: string; run: ForkRun | { setup: string } }[] = [];
let next = 0;
const forkStarted = Date.now();
/** One fork run; a run the public RPC dropped (the runner gave up after its own retries) is tried again, so it isn't counted as a grade. */
async function forkWithRetry(account: string, rule: number, token: string): Promise<ForkRun | { setup: string }> {
  for (let attempt = 1; ; attempt++) {
    try { return await runFork(account, rule, token, PAYEE, 1n); } catch (e) {
      const err = e as Error & { stderr?: string };
      if (/RPC \w+ failed/.test(err.stderr ?? '') && attempt < 4) { log(`RPC dropped ${account} rule ${rule}; retry ${attempt}`); await new Promise((r) => setTimeout(r, 15_000 * attempt)); continue; }
      return { setup: `the fork stopped: ${/HostError: (.*)/.exec(err.stderr ?? '')?.[1] ?? err.message.split('\n')[0]}` };
    }
  }
}
await Promise.all(Array.from({ length: Number(values.workers) }, async () => {
  while (next < sample.length) {
    const r = sample[next++]!;
    const token = r.context === 'Default' ? (process.env.XLM_SAC || deployed.xlm) : r.target!;
    const run = await forkWithRetry(r.account, r.id, token);
    graded.push({ account: r.account, rule: r.id, context: r.context, policies: r.policies.map(policyKind).sort().join('+'), asset: token, run });
    if (graded.length % 100 === 0) log(`fork: ${graded.length}/${sample.length}`);
  }
}));
graded.sort((a, b) => a.account.localeCompare(b.account) || a.rule - b.rule);

const count = <T>(xs: T[], f: (x: T) => string) => Object.fromEntries([...xs.reduce((m, x) => m.set(f(x), (m.get(f(x)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]));
const others = rows.filter((r) => !r.own);
const extra = others.filter((r) => !r.first);
/** What the sampled rules let a throwaway key do on the fork, overall and by context type. */
function forkTally(gs: typeof graded) {
  const ran = gs.filter((g) => (g.run as ForkRun).setup === 'ok').map((g) => g.run as ForkRun);
  const ok = (k: 'payment' | 'approve' | 'stranger' | 'drain') => ran.filter((r) => r[k]?.ok).length;
  return { sampled: gs.length, ran: ran.length, funded: ran.filter((r) => (r as { funded?: boolean }).funded).length,
    paysAnAddressNoRuleNames: ok('payment'), approvesASpender: ok('approve'), paysAStranger: ok('stranger'), sendsWholeBalance: ok('drain'),
    paysAndNoPolicy: gs.filter((g) => (g.run as ForkRun).payment?.ok && !g.policies).length,
    nonTransferEvents: ran.filter((r) => r.payment?.ok && r.payment.events.some((e) => e.topic !== 'transfer')).length,
    examples: { sendsWholeBalance: gs.filter((g) => (g.run as ForkRun).drain?.ok).slice(0, 3).map((g) => `${g.account} rule ${g.rule}`),
      paysButCapped: gs.filter((g) => (g.run as ForkRun).payment?.ok && !(g.run as ForkRun).drain?.ok).slice(0, 3).map((g) => `${g.account} rule ${g.rule}`),
      refusesOneKey: gs.filter((g) => (g.run as ForkRun).setup === 'ok' && !(g.run as ForkRun).payment?.ok).slice(0, 3).map((g) => `${g.account} rule ${g.rule}`) } };
}
const summary = {
  ranAt: new Date().toISOString(), ledger: latest, forkSeconds: Math.round((Date.now() - forkStarted) / 1000), archiveLedger: found.archiveLedger,
  accounts: { found: found.accounts.length, own: own.size, archived: found.accounts.filter((a: any) => a.archived).length, liveRead: accounts.length,
    layouts: count([...meta.values()], (m) => m.layout), withRules: Object.keys(count(others, (r) => r.account)).length,
    rulesPerAccount: count(Object.values(count(others, (r) => r.account)), String) },
  rules: { total: others.length, first: others.length - extra.length, extra: extra.length,
    extraContext: count(extra, (r) => r.context + (r.target ? ` (${r.target})` : '')),
    extraNoPolicy: extra.filter((r) => !r.policies).length, extraNeverExpires: extra.filter((r) => r.expires === 'never').length,
    extraNoPolicyNeverExpires: extra.filter((r) => !r.policies && r.expires === 'never').length,
    extraExpired: extra.filter((r) => r.expires === 'expired').length,
    extraDefaultNoPolicy: extra.filter((r) => r.context === 'Default' && !r.policies).length,
    policies: count(others.filter((r) => r.policies), (r) => r.policies), signers: count(others, (r) => r.signers || 'none'),
    // The rule's own entry: archived (the next call must restore it), under OpenZeppelin's 29-day threshold (the next
    // call pays to extend it), or not.
    ruleEntry: { archived: others.filter((r) => r.ttlDays !== '' && Number(r.ttlDays) < 0).length,
      topUpDue: others.filter((r) => r.ttlDays !== '' && Number(r.ttlDays) >= 0 && Number(r.ttlDays) < 29).length,
      over29Days: others.filter((r) => r.ttlDays !== '' && Number(r.ttlDays) >= 29).length } },
  fork: { eligible: pool.length, ...forkTally(graded), setupFailed: count(graded.filter((g) => (g.run as ForkRun).setup !== 'ok'), (g) => (g.run as ForkRun).setup.slice(0, 80)),
    Default: forkTally(graded.filter((g) => g.context === 'Default')), CallContract: forkTally(graded.filter((g) => g.context !== 'Default')) },
  method: 'scripts/census-grade.ts; fork/src/main.rs for the sample',
};
writeFileSync(`${REPORT}census.json`, JSON.stringify({ summary, fork: graded }, null, 1));
const cols = ['account', 'rule', 'own', 'first', 'context', 'target', 'policies', 'signers', 'expires', 'ttlDays'] as const;
writeFileSync(`${REPORT}census-rules.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => String(r[c])).join(','))].join('\n') + '\n');
log(JSON.stringify(summary));
writeFileSync(`${REPORT}census-grade.log`, logLines.join('\n') + '\n');
