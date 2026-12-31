// Browser-safe: no node built-ins and no module-level network client, so site/agentgrade.js bundles this file as is.
import { Account, Address, Asset, BASE_FEE, Contract, Keypair, nativeToScVal, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import deployments from '../deployments.json' with { type: 'json' };
import mainnetPolicies from '../report/mainnet/policy-codes.json' with { type: 'json' };
import { UsageError } from './errors.ts';
import { idleRunway, runwayFrom, type Result } from './judge.ts';
import type { GradeTarget, RuleView } from './target.ts';

/** The network to read: an RPC client and its passphrase. The CLI passes testnet's (chain.ts); the page picks one. */
export interface Net { server: rpc.Server; passphrase: string }
const DAY = 17_280; // ledgers
const u32 = (n: number) => xdr.ScVal.scvU32(n);
const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' });
const bytes = (b: unknown) => Uint8Array.from(Object.values(b as Record<string, number>));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Simulate one call. Simulation checks no sequence number, so the source needn't be funded (or exist, on mainnet). */
async function simulate(net: Net, source: string, op: xdr.Operation) {
  const tx = new TransactionBuilder(new Account(source, '0'), { fee: BASE_FEE, networkPassphrase: net.passphrase }).addOperation(op).setTimeout(0).build();
  const sim = await net.server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(rpc.Api.isSimulationError(sim) ? sim.error : 'the simulation needs an archived entry restored first');
  return sim;
}
const read = async (net: Net, source: string, contract: string, fn: string, args: xdr.ScVal[]) =>
  scValToNative((await simulate(net, source, new Contract(contract).call(fn, ...args)).catch((e: Error) => { throw new Error(`${fn} on ${contract}: ${e.message}`); })).result!.retval);

/**
 * Policy code by wasm hash: graded live in this repo, with what x402 made of it (docs/demo-run-2026-12-27.txt), or
 * labelled by the mainnet census and not graded here (x402 undefined).
 */
export interface Known { name: string; x402?: boolean; note: string }
const { contracts: deployed, retired } = deployments;
const KNOWN: Record<string, Known> = {
  [deployed.ozSpendingLimit.hash]: { name: "OpenZeppelin's spending_limit", x402: false,
    note: 'x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone' },
  [deployed.ozRecipientGuard.hash]: { name: "OpenZeppelin's recipient_guard", x402: false,
    note: "x402 refuses its event; alone it doesn't cap the amount" },
  [deployed.payeeCap.hash]: { name: 'payee-cap', x402: true, note: 'emits no event; passed all eight checks live' },  // The same policy before signers_required, on the Dec 25-30 demo accounts.
  [retired.payeeCap.hash]: { name: 'payee-cap', x402: true, note: 'emits no event; passed all eight checks live' },
  ...Object.fromEntries(Object.keys(mainnetPolicies.codes).map((h) => [h, { name: 'spending_limit (a mainnet build)',
    note: "caps the amount, not the payee; x402 isn't graded on this build (report/mainnet/policy-codes.json)" }])),
};
export const knownCode = (wasmHash: string): Known | undefined => KNOWN[wasmHash];

/** The contracts a rule sends every call through: its External signers' verifiers, its policies and its token. */
export function ruleContracts(rule: RuleView) {
  const verifiers = rule.signers.filter(([kind]) => kind === 'External').map(([, v]) => v as string);
  const [kind, scoped] = rule.context_type;
  return { verifiers: [...new Set(verifiers)], policies: rule.policies ?? [], token: kind === 'CallContract' ? scoped as string : undefined };
}

const dataKey = (contract: string, key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(), key, durability: xdr.ContractDataDurability.persistent,
}));
const instanceKey = (contract: string) => dataKey(contract, xdr.ScVal.scvLedgerKeyContractInstance());

/**
 * Where a policy keeps this rule's state, at the key shapes of the policies graded here (payee-cap's Params and Window,
 * spending_limit's AccountContext, recipient_guard's Recipients). A policy that stores it elsewhere isn't counted.
 */
export const policyStateKeys = (policy: string, account: string, rule: number) =>
  ['Params', 'Window', 'AccountContext', 'Recipients'].map((name) =>
    dataKey(policy, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), addr(account), u32(rule)])));

interface ReadonlyObservations {
  expiresInDays: number | null;
  runwayDays: number | null;
  minRunwayDays: number;
  today: Date;
  policies: { address: string; known?: Known | undefined }[];
}

export function judgeReadonly({ expiresInDays, runwayDays, minRunwayDays, today, policies }: ReadonlyObservations): Result[] {
  const p = { id: 'policies', title: 'Policies on the rule' };
  const named = policies.map(({ address, known }) => known ? `${known.name}: ${known.note}` : `${address.slice(0, 8)}…: code not graded here`);
  const policyResult: Result = policies.length === 0
    ? { ...p, status: 'fail', detail: "no policy: the agent's key can approve, pay anyone and empty the account" }
    : policies.some(({ known }) => known?.x402 === false) ? { ...p, status: 'fail', detail: named.join('; ') }
      : policies.every(({ known }) => known?.x402 === true) ? { ...p, status: 'pass', detail: named.join('; ') }
        : { ...p, status: 'inconclusive', detail: named.join('; ') };
  return [
    { id: 'rule-expires', title: "Agent's rule expires", status: expiresInDays !== null && expiresInDays >= 0 ? 'pass' : 'fail',
      detail: expiresInDays === null ? 'the key works until the owner removes it'
        : expiresInDays < 0 ? `expired ${-expiresInDays} days ago: the agent can't pay` : `in ${expiresInDays} days` },
    idleRunway(runwayDays, minRunwayDays, today),
    policyResult,
    { id: 'needs-key', title: 'Drain and x402 checks', status: 'inconclusive',
      detail: 'not run: they sign as the agent; --fork runs all eight with throwaway keys (testnet only)' },
  ];
}

/** A contract instance ledger entry, as the SDK's toXdrObject() decodes it. */
interface InstanceEntry { contractData: { contract: { contractId?: unknown }; val: { instance?: { executable: { wasmHash?: unknown } } } } }

const footprint = (sim: rpc.Api.SimulateTransactionSuccessResponse) => [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];

/** What reading the chain shows about a rule: its expiry, its rent clock and its policies' code. */
export async function readFacts(t: GradeTarget, source: string, net: Net) {
  const rule: RuleView = await read(net, source, t.account, 'get_context_rule', [u32(t.rule)]).catch((e: Error) => {
    throw e.message.includes('Error(Contract, #3000)') ? new UsageError(`rule: ${t.account} has no context rule ${t.rule}`) : e;
  });
  const named = ruleContracts(rule);
  const token = t.token ?? named.token;
  if (!token) throw new UsageError('this rule is not scoped to one contract: name the token with --token');
  const contracts = [t.account, ...named.verifiers, ...named.policies];
  const transfer = footprint(await simulate(net, source, new Contract(token).call('transfer', addr(t.account), addr(t.payee), i128(t.amount))));
  const ruleRead = footprint(await simulate(net, source, new Contract(t.account).call('get_context_rule', u32(t.rule))));
  const instances = await net.server.getLedgerEntries(...contracts.map(instanceKey));
  const wasm = new Map<string, string>(); // contract -> wasm hash
  for (const e of instances.entries) {
    const d = (e.val.toXdrObject() as InstanceEntry).contractData;
    const hash = d.val.instance?.executable.wasmHash; // absent for a Stellar Asset Contract
    if (d.contract.contractId && hash) wasm.set(StrKey.encodeContract(bytes(d.contract.contractId) as Buffer), hex(bytes(hash)));
  }
  const codes = [...new Set(wasm.values())].map((h) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16)) as Buffer })));
  const state = named.policies.flatMap((p) => policyStateKeys(p, t.account, t.rule));
  const all = [...transfer, ...ruleRead, ...contracts.map(instanceKey), ...codes, ...state];
  const unique = [...new Map(all.map((k) => [k.toXDR('base64'), k])).values()]; // the RPC refuses a repeated key
  const { entries, latestLedger } = await net.server.getLedgerEntries(...unique);
  return {
    token,
    expiresInDays: rule.valid_until == null ? null : Math.floor((rule.valid_until - latestLedger) / DAY),
    runwayDays: runwayFrom(entries, latestLedger),
    policies: named.policies.map((address) => ({ address, known: wasm.has(address) ? knownCode(wasm.get(address)!) : undefined })),
  };
}

/**
 * Grade a rule without the agent's key, by reading the chain: the entries a payment through the rule touches, gathered
 * from an unsigned transfer, the rule itself, and every contract the rule names, then their lifetimes.
 */
export async function gradeReadonly(t: GradeTarget, source: string, net: Net): Promise<Result[]> {
  const { expiresInDays, runwayDays, policies } = await readFacts(t, source, net);
  return judgeReadonly({ expiresInDays, runwayDays, minRunwayDays: t.minRunwayDays, today: new Date(), policies });
}

/** Every context rule of an account, by id. Rule ids are never reused, so a removed rule leaves a gap. */
export async function contextRules(net: Net, account: string, source: string) {
  const count = Number(await read(net, source, account, 'get_context_rules_count', []).catch((e: Error) => {
    throw /MissingValue|non-existent|HostError/.test(e.message) ? new UsageError(`account: ${account} is not a live OpenZeppelin smart account on this network`) : e;
  }));
  const MAX_ID = 256; // shortcut: rule ids past 256 aren't read; raise it if an account reports fewer rules than its count
  const rules: { id: number; rule: RuleView }[] = [];
  for (let id = 0; rules.length < count && id < MAX_ID; id++) {
    const rule: RuleView | null = await read(net, source, account, 'get_context_rule', [u32(id)]).catch((e: Error) => {
      if (e.message.includes('Error(Contract, #3000)')) return null; // a removed rule's id
      throw e;
    });
    if (rule) rules.push({ id, rule });
  }
  return { count, rules };
}

export const ruleTitle = (id: number, rule: RuleView) => {
  const n = (rule.policies ?? []).length;
  return `Rule ${id} (${rule.context_type[0] === 'CallContract' ? `token ${String(rule.context_type[1]).slice(0, 8)}…` : 'any contract, graded with XLM'}, ${n} ${n === 1 ? 'policy' : 'policies'})`;
};

/** The target `check` grades a rule as: 1 unit to `payee`, in XLM when the rule isn't scoped to one contract. */
export const ruleTarget = (net: Net, account: string, id: number, rule: RuleView, payee: string, o: { amount?: bigint; fork?: boolean } = {}): GradeTarget => ({
  account, rule: id, payee, token: rule.context_type[0] === 'CallContract' ? undefined : Asset.native().contractId(net.passphrase),
  amount: o.amount ?? 1n, agent: undefined, readonly: true, fork: o.fork ?? false, minRunwayDays: 7,
});

/** A fresh contract address, the payee no rule names: a contract can always receive, in any token, with no trustline. */
export const unnamedPayee = () => StrKey.encodeContract(Keypair.random().rawPublicKey());

export type RuleGrade = { id: number; title: string } & ({ first: true } | { results: Result[] } | { error: string });

/**
 * `npm run check -- C…` without --fork, rule by rule: the CLI prints these, and the page (site/agentgrade.js) shows
 * them. The account's first rule, usually the owner's, isn't graded, as in the census.
 */
export async function* checkReadonly(net: Net, account: string, rules: { id: number; rule: RuleView }[], payee: string, source: string): AsyncGenerator<RuleGrade> {
  for (const [i, { id, rule }] of rules.entries()) {
    const title = ruleTitle(id, rule);
    if (i === 0) { yield { id, title, first: true }; continue; }
    try {
      yield { id, title, results: await gradeReadonly(ruleTarget(net, account, id, rule, payee), source, net) };
    } catch (e) {
      yield { id, title, error: (e instanceof Error ? e.message : String(e)).split('\n')[0]! };
    }
  }
}
