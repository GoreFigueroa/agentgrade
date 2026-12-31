/**
 * Find OpenZeppelin smart accounts on testnet. Each deployer compiles their own account, so there is no single
 * wasm hash: a code counts when it exports both `__check_auth` and `get_context_rule` (every stellar-accounts version
 * from 0.5 to 0.8 does). The history archive's buckets hold every live and archived ledger entry, so scanning them
 * finds every code and every contract instance; RPC events add accounts created since the archive's last checkpoint.
 *
 *   node scripts/census-discover.ts   writes report/census-accounts.csv, census-codes.json and census-discover.log
 *
 * Buckets are cached in .agentgrade/buckets (about 8 GB on testnet in Dec 2026, content-addressed, checked against their sha256).
 */
import { createHash } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { Address, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import { server } from '../src/chain.ts';

const ARCHIVE = process.env.ARCHIVE_URL || 'https://history.stellar.org/prd/core-testnet/core_testnet_001';
const CACHE = new URL('../.agentgrade/buckets/', import.meta.url).pathname;
const REPORT = process.env.REPORT_DIR || new URL('../report/', import.meta.url).pathname;
const OWN = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8')).contracts.account.hash as string;
const started = Date.now();
mkdirSync(CACHE, { recursive: true });
mkdirSync(REPORT, { recursive: true });
const logLines: string[] = [];
const log = (s: string) => { const line = `[${((Date.now() - started) / 1000).toFixed(0)}s] ${s}`; console.log(line); logLines.push(line); };

/** A bucket file, downloaded once and verified: its name is the sha256 of its uncompressed bytes. */
async function bucket(hash: string) {
  const file = `${CACHE}bucket-${hash}.xdr`;
  if (existsSync(file)) return file;
  const res = await fetch(`${ARCHIVE}/bucket/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash.slice(4, 6)}/bucket-${hash}.xdr.gz`);
  if (!res.ok || !res.body) throw new Error(`bucket ${hash}: HTTP ${res.status}`);
  const sha = createHash('sha256');
  await pipeline(Readable.fromWeb(res.body as never), createGunzip(),
    async function* (src) { for await (const c of src) { sha.update(c); yield c; } }, createWriteStream(`${file}.part`));
  if (sha.digest('hex') !== hash) throw new Error(`bucket ${hash}: sha256 mismatch`);
  renameSync(`${file}.part`, file);
  return file;
}

/** XDR record-marked frames, read in 16 MB chunks: the large buckets are over 1 GB. */
function* frames(file: string) {
  const fd = openSync(file, 'r');
  const chunk = Buffer.alloc(1 << 24);
  let buf = Buffer.alloc(0);
  for (let n = 1; n;) {
    n = readSync(fd, chunk, 0, chunk.length, null);
    buf = Buffer.concat([buf, chunk.subarray(0, n)]);
    let o = 0;
    for (let len; o + 4 <= buf.length && o + 4 + (len = buf.readUInt32BE(o) & 0x7fffffff) <= buf.length; o += 4 + len) yield buf.subarray(o + 4, o + 4 + len);
    buf = buf.subarray(o);
  }
  closeSync(fd);
  if (buf.length) throw new Error(`${file}: ${buf.length} trailing bytes`);
}

/** The exported function names of a wasm module (section 7), or [] if it doesn't parse. */
function wasmExports(wasm: Buffer): string[] {
  let o = 8;
  const leb = () => { let r = 0, s = 0, b; do { b = wasm[o++] ?? 0; r += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80); return r; };
  while (o < wasm.length) {
    const id = wasm[o++], size = leb(), end = o + size;
    if (id === 7) {
      const names: string[] = [];
      for (let n = leb(); n > 0; n--) { const l = leb(); const name = wasm.toString('utf8', o, o + l); o += l; if (wasm[o++] === 0) names.push(name); leb(); }
      return names;
    }
    o = end;
  }
  return [];
}
type Code = { exports: string[]; getContextRule: boolean };
/**
 * An OpenZeppelin smart account code: a custom account (`__check_auth`) that exports `get_context_rule`, or that carries
 * the library's `context_rule_added` event name without exporting the rule getters (custom accounts built on its storage).
 */
function classify(wasm: Buffer): Code | null {
  const exports = wasmExports(wasm), getContextRule = exports.includes('get_context_rule');
  return exports.includes('__check_auth') && (getContextRule || wasm.includes('context_rule_added')) ? { exports, getContextRule } : null;
}
const wasmFile = (name: string) => readFileSync(new URL(`../wasm/${name}`, import.meta.url));
if (!classify(wasmFile('agent_account.wasm'))?.getContextRule || classify(wasmFile('payee_cap.wasm'))) throw new Error('wasm classifier self-check failed');

// Byte offsets below follow the XDR of LedgerEntry / LedgerKey (protocol 30). A contract instance entry is
// ContractData { ext, contract: ScAddress::Contract(id), key: LedgerKeyContractInstance, durability, val: Instance }.
// Protocol 30 adds external-ref executables: the instance names an owner contract and a tag, and the owner holds a
// ContractData entry keyed SCV_EXECUTABLE_TAG(tag) whose value is the wasm hash (as SCV_BYTES).
const CONTRACT_DATA = 6, CONTRACT_CODE = 7, SC_ADDRESS_CONTRACT = 1, SCV_INSTANCE_KEY = 20, SCV_EXECUTABLE_TAG = 22, SCV_BYTES = 13;
/** The contract id at ScAddress offset `a`, when the key that follows it is the instance key. */
const instanceId = (f: Buffer, a: number) =>
  f.readInt32BE(a) === SC_ADDRESS_CONTRACT && f.readInt32BE(a + 36) === SCV_INSTANCE_KEY ? f.toString('hex', a + 4, a + 36) : undefined;
/** The contract id of a ledger key at `o` (LedgerKey has no ext before the address), when it is an instance key. */
const instanceKeyAt = (f: Buffer, o: number) => f.readInt32BE(o) === CONTRACT_DATA ? instanceId(f, o + 4) : undefined;

// contract id hex -> wasm hash, or `ref:<owner hex>:<tag>` for an external ref; null if deleted or not wasm
const instances = new Map<string, { wasm: string | null; archived: boolean }>();
const codes = new Map<string, Code | null>(); // wasm hash -> account code, or null
const tags = new Map<string, string>(); // `ref:<owner hex>:<tag>` -> wasm hash

/** A ledger entry at `o` (after lastModifiedLedgerSeq): records instances and codes; returns the instance id if any. */
function entryAt(f: Buffer, o: number, archived: boolean, seen: Set<string> | undefined) {
  const type = f.readInt32BE(o);
  if (type === CONTRACT_CODE) {
    const h = f.readInt32BE(o + 4) === 0 ? o + 8 : o + 56; // ext v1 adds ExtensionPoint + 11 u32 cost inputs
    const hash = f.toString('hex', h, h + 32);
    if (!codes.has(hash)) { const len = f.readUInt32BE(h + 32); codes.set(hash, classify(f.subarray(h + 36, h + 36 + len))); }
    return;
  }
  if (type === CONTRACT_DATA && f.readInt32BE(o + 8) === SC_ADDRESS_CONTRACT && f.readInt32BE(o + 44) === SCV_EXECUTABLE_TAG) {
    const len = f.readUInt32BE(o + 48), v = o + 52 + Math.ceil(len / 4) * 4; // durability, then the value
    const ref = `ref:${f.toString('hex', o + 12, o + 44)}:${f.toString('utf8', o + 52, o + 52 + len)}`;
    // shortcut: first version seen wins, without DEADENTRY shadowing; fine unless an owner deletes and re-adds a tag
    if (f.readInt32BE(v + 4) === SCV_BYTES && f.readUInt32BE(v + 8) === 32 && !tags.has(ref)) tags.set(ref, f.toString('hex', v + 12, v + 44));
    return;
  }
  const id = type === CONTRACT_DATA ? instanceId(f, o + 8) : undefined;
  if (!id || seen?.has(id)) return;
  seen?.add(id);
  if (instances.get(id)?.wasm) return; // newer (or live) version already recorded
  const exec = f.readInt32BE(o + 56); // after key, durability and the ScVal tag of the instance
  const wasm = exec === 0 ? f.toString('hex', o + 60, o + 92) : exec === 2 && f.readInt32BE(o + 60) === SC_ADDRESS_CONTRACT
    ? `ref:${f.toString('hex', o + 64, o + 96)}:${f.toString('utf8', o + 100, o + 100 + f.readUInt32BE(o + 96))}` : null;
  instances.set(id, { wasm, archived });
}

const has = await (await fetch(`${ARCHIVE}/.well-known/stellar-history.json`)).json() as
  { currentLedger: number; currentBuckets: { curr: string; snap: string }[]; hotArchiveBuckets?: { curr: string; snap: string }[] };
const hashes = (levels: { curr: string; snap: string }[] = []) => [...new Set(levels.flatMap((l) => [l.curr, l.snap]))].filter((h) => !/^0+$/.test(h));
log(`archive checkpoint ledger ${has.currentLedger}: ${hashes(has.currentBuckets).length} live buckets, ${hashes(has.hotArchiveBuckets).length} hot-archive buckets`);

// Live buckets newest first: the first version of an entry seen is current; a DEADENTRY hides older versions.
for (const h of hashes(has.currentBuckets)) {
  const file = await bucket(h);
  for (const f of frames(file)) {
    const t = f.readInt32BE(0);
    if (t === 0 || t === 2) entryAt(f, 8, false, undefined);
    else if (t === 1) { const id = instanceKeyAt(f, 4); if (id && !instances.has(id)) instances.set(id, { wasm: null, archived: false }); }
  }
  log(`live bucket ${h.slice(0, 8)}: ${instances.size} instances, ${codes.size} codes so far`);
}
// Hot archive: entries evicted from the live list. ARCHIVED holds the entry, LIVE marks one restored since.
const hotSeen = new Set<string>();
for (const h of hashes(has.hotArchiveBuckets)) {
  for (const f of frames(await bucket(h))) {
    const t = f.readInt32BE(0);
    if (t === 0) entryAt(f, 8, true, hotSeen);
    else if (t === 1) { const id = instanceKeyAt(f, 4); if (id) hotSeen.add(id); }
  }
  log(`hot-archive bucket ${h.slice(0, 8)}: ${hotSeen.size} instance keys seen, ${codes.size} codes so far`);
}

// Buckets from older checkpoints are never read again: drop them so the cache holds one bucket list.
const current = new Set([...hashes(has.currentBuckets), ...hashes(has.hotArchiveBuckets)].map((h) => `bucket-${h}.xdr`));
for (const name of readdirSync(CACHE)) if (name.startsWith('bucket-') && !current.has(name)) unlinkSync(CACHE + name);

type Account = { address: string; wasmHash: string; getContextRule: boolean; own: boolean; archived: boolean; foundBy: string[] };
const accounts = new Map<string, Account>();
let refs = 0, unresolved = 0;
for (const [id, instance] of instances) {
  if (instance.wasm?.startsWith('ref:')) { refs++; instance.wasm = tags.get(instance.wasm) ?? (unresolved++, null); }
  const { wasm, archived } = instance;
  if (wasm && codes.get(wasm)) {
    const address = StrKey.encodeContract(Buffer.from(id, 'hex'));
    accounts.set(address, { address, wasmHash: wasm, getContextRule: codes.get(wasm)!.getContextRule, own: wasm === OWN, archived, foundBy: ['archive'] });
  }
}
log(`archive: ${[...codes.values()].filter(Boolean).length} account codes of ${codes.size}; ${accounts.size} accounts of ${instances.size} instances; `
  + `${refs} external-ref instances, ${unresolved} of them with no executable tag found`);

// RPC events: every stellar-accounts version emits context_rule_added (topic[0]) when a rule is added, including the
// default rule at construction. The RPC keeps about 7 days, which covers the gap since the archive checkpoint.
const { sequence: latest } = await server.getLatestLedger();
const filters = [{ type: 'contract' as const, topics: [[nativeToScVal('context_rule_added', { type: 'symbol' }).toXDR('base64'), '**']] }];
const emitters = new Set<string>();
let cursor: string | undefined, startLedger: number | undefined = latest - 120_960 + 100, events = 0;
for (;;) {
  const page = await (startLedger ? server.getEvents({ startLedger, filters, limit: 1000 }) : server.getEvents({ cursor: cursor!, filters, limit: 1000 }))
    .catch((e) => { if (startLedger && /startLedger/.test(String(e?.message ?? e))) return undefined; throw e; });
  if (!page) { startLedger! += 1000; continue; } // retention edge moved: start a little later
  events += page.events.length;
  for (const e of page.events) if (e.contractId) emitters.add(e.contractId.contractId());
  if (page.events.length < 1000) { log(`events: ${events} context_rule_added from ledger ${startLedger ?? page.oldestLedger} to ${page.latestLedger}, ${emitters.size} contracts`); break; }
  cursor = page.cursor; startLedger = undefined;
}
const missing = [...emitters].filter((c) => !accounts.has(c));
let notAccountCode = 0;
for (let i = 0; i < missing.length; i += 200) {
  const keys = missing.slice(i, i + 200).map((c) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(c).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent })));
  const { entries } = await server.getLedgerEntries(...keys);
  for (const e of entries) {
    const d = (e.val.toXdrObject() as { contractData: { contract: { contractId: Uint8Array }; val: { instance?: { executable: {
      wasmHash?: Uint8Array; externalRef?: { executableOwner: { contractId?: Uint8Array }; tag: string | Uint8Array } } } } } }).contractData;
    const { wasmHash, externalRef: ref } = d.val.instance?.executable ?? {};
    const wasm = wasmHash ? Buffer.from(wasmHash).toString('hex')
      : ref?.executableOwner.contractId && tags.get(`ref:${Buffer.from(ref.executableOwner.contractId).toString('hex')}:${Buffer.from(ref.tag).toString()}`);
    if (!wasm) { notAccountCode++; log(`events: ${StrKey.encodeContract(Buffer.from(d.contract.contractId))} has no resolvable wasm`); continue; }
    if (!codes.has(wasm)) {
      const { entries: [code] } = await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasm, 'hex') })));
      const bytes = code && (code.val.toXdrObject() as { contractCode: { code: Uint8Array } }).contractCode.code;
      if (!bytes) log(`events: code ${wasm} of ${StrKey.encodeContract(Buffer.from(d.contract.contractId))} is not readable over RPC`);
      codes.set(wasm, bytes ? classify(Buffer.from(bytes)) : null);
    }
    if (!codes.get(wasm)) { notAccountCode++; continue; }
    const address = StrKey.encodeContract(Buffer.from(d.contract.contractId));
    accounts.set(address, { address, wasmHash: wasm, getContextRule: codes.get(wasm)!.getContextRule, own: wasm === OWN, archived: false, foundBy: ['events'] });
  }
}
for (const c of emitters) accounts.get(c)?.foundBy.includes('events') || accounts.get(c)?.foundBy.push('events');
log(`events: ${missing.length} emitters not in the archive scan, ${missing.length - notAccountCode} added; ${notAccountCode} not an account code by the wasm test`);

const byHash = new Map<string, number>();
for (const a of accounts.values()) byHash.set(a.wasmHash, (byHash.get(a.wasmHash) ?? 0) + 1);
const list = [...accounts.values()].sort((a, b) => a.address.localeCompare(b.address));
writeFileSync(`${REPORT}census-codes.json`, JSON.stringify({
  ranAt: new Date().toISOString(),
  method: `Scanned every live and hot-archive bucket of the history archive at checkpoint ledger ${has.currentLedger} `
    + `(${ARCHIVE}) for contract code entries and contract instances; a code is an OpenZeppelin-style smart account when its wasm `
    + `exports __check_auth and either exports get_context_rule (getContextRule: true) or embeds the library's context_rule_added `
    + `event name (custom accounts on OpenZeppelin's storage). External-ref instances are resolved through their owner's `
    + `executable tag (${refs - unresolved} of ${refs}). Then added the contracts that emitted context_rule_added in the RPC's `
    + `retention window (ledgers ${latest - 120_960}-${latest}) and run such a code.`,
  archiveLedger: has.currentLedger,
  wasmHashes: [...byHash].sort((a, b) => b[1] - a[1]).map(([hash, contracts]) => ({ hash, ...codes.get(hash), contracts })),
}, null, 1));
// One account per line: the full list is too large for indented JSON.
writeFileSync(`${REPORT}census-accounts.csv`, ['address,wasmHash,getContextRule,own,archived,foundBy',
  ...list.map((a) => [a.address, a.wasmHash, a.getContextRule, a.own, a.archived, a.foundBy.join('+')].join(','))].join('\n') + '\n');
log(`wrote report/census-accounts.csv and census-codes.json: ${list.length} accounts (${list.filter((a) => a.own).length} own, ${list.filter((a) => a.archived).length} archived) on ${byHash.size} codes`);
writeFileSync(`${REPORT}census-discover.log`, logLines.join('\n') + '\n');
