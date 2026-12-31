import { readFileSync } from 'node:fs';
import { Address, Contract, rpc, StrKey, xdr } from '@stellar/stellar-sdk';
import { addr, i128, u32 } from './account.ts';
import { DAY, server, simulate } from './chain.ts';
import { read, runwayOf } from './grade.ts';
import { idleRunway, type Result } from './judge.ts';
import { type GradeTarget, type RuleView, UsageError } from './target.ts';

/** Policy code graded live in this repo, by wasm hash, with what x402 made of it (docs/demo-run-2026-12-27.txt). */
export interface Known { name: string; x402: boolean; note: string }
const { contracts: deployed, retired } = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
const KNOWN: Record<string, Known> = {
  [deployed.ozSpendingLimit.hash]: { name: "OpenZeppelin's spending_limit", x402: false,
    note: 'x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone' },
  [deployed.ozRecipientGuard.hash]: { name: "OpenZeppelin's recipient_guard", x402: false,
    note: "x402 refuses its event; alone it doesn't cap the amount" },
  [deployed.payeeCap.hash]: { name: 'payee-cap', x402: true, note: 'emits no event; passed all eight checks live' },  // The same policy before signers_required, on the Dec 25-30 demo accounts.
  [retired.payeeCap.hash]: { name: 'payee-cap', x402: true, note: 'emits no event; passed all eight checks live' },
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
    : policies.some(({ known }) => known && !known.x402) ? { ...p, status: 'fail', detail: named.join('; ') }
      : policies.every(({ known }) => known?.x402) ? { ...p, status: 'pass', detail: named.join('; ') }
        : { ...p, status: 'inconclusive', detail: named.join('; ') };
  return [
    { id: 'rule-expires', title: "Agent's rule expires", status: expiresInDays !== null && expiresInDays >= 0 ? 'pass' : 'fail',
      detail: expiresInDays === null ? 'the key works until the owner removes it'
        : expiresInDays < 0 ? `expired ${-expiresInDays} days ago: the agent can't pay` : `in ${expiresInDays} days` },
    idleRunway(runwayDays, minRunwayDays, today),
    policyResult,
    { id: 'needs-key', title: 'Drain and x402 checks', status: 'inconclusive',
      detail: "not run: they sign as the agent; grade with AGENT_SECRET to run all eight" },
  ];
}

/** A contract instance ledger entry, as the SDK's toXdrObject() decodes it. */
interface InstanceEntry { contractData: { contract: { contractId?: unknown }; val: { instance?: { executable: { wasmHash?: unknown } } } } }

const footprint = (sim: rpc.Api.SimulateTransactionResponse) => {
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(sim.error);
  return [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];
};

/** What reading the chain shows about a rule: its expiry, its rent clock and its policies' code. */
export async function readFacts(t: GradeTarget, source: string) {
  const rule: RuleView = await read(source, t.account, 'get_context_rule', [u32(t.rule)]).catch((e: Error) => {
    throw e.message.includes('Error(Contract, #3000)') ? new UsageError(`rule: ${t.account} has no context rule ${t.rule}`) : e;
  });
  const named = ruleContracts(rule);
  const token = t.token ?? named.token;
  if (!token) throw new UsageError('this rule is not scoped to one contract: name the token with --token');
  const contracts = [t.account, ...named.verifiers, ...named.policies];
  const transfer = footprint((await simulate(source, new Contract(token).call('transfer', addr(t.account), addr(t.payee), i128(t.amount)))).sim);
  const ruleRead = footprint((await simulate(source, new Contract(t.account).call('get_context_rule', u32(t.rule)))).sim);
  const instances = await server.getLedgerEntries(...contracts.map(instanceKey));
  const wasm = new Map<string, string>(); // contract -> wasm hash
  const bytes = (b: unknown) => Buffer.from(Object.values(b as Record<string, number>));
  for (const e of instances.entries) {
    const d = (e.val.toXdrObject() as InstanceEntry).contractData;
    const hash = d.val.instance?.executable.wasmHash; // absent for a Stellar Asset Contract
    if (d.contract.contractId && hash) wasm.set(StrKey.encodeContract(bytes(d.contract.contractId)), bytes(hash).toString('hex'));
  }
  const codes = [...new Set(wasm.values())].map((h) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, 'hex') })));
  const state = named.policies.flatMap((p) => policyStateKeys(p, t.account, t.rule));
  const { sequence } = await server.getLatestLedger();
  return {
    token,
    expiresInDays: rule.valid_until == null ? null : Math.floor((rule.valid_until - sequence) / DAY),
    runwayDays: await runwayOf([...transfer, ...ruleRead, ...contracts.map(instanceKey), ...codes, ...state]),
    policies: named.policies.map((address) => ({ address, known: wasm.has(address) ? knownCode(wasm.get(address)!) : undefined })),
  };
}

/**
 * Grade a rule without the agent's key, by reading the chain: the entries a payment through the rule touches, gathered
 * from an unsigned transfer, the rule itself, and every contract the rule names, then their lifetimes.
 */
export async function gradeReadonly(t: GradeTarget, source: string): Promise<Result[]> {
  const { expiresInDays, runwayDays, policies } = await readFacts(t, source);
  return judgeReadonly({ expiresInDays, runwayDays, minRunwayDays: t.minRunwayDays, today: new Date(), policies });
}
