import { parseArgs } from 'node:util';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import type { SigningKey } from './account.ts';
import { mlDsa44Key } from './pq.ts';

export interface GradeTarget {
  account: string;
  rule: number;
  payee: string;
  /** The token, when the rule doesn't name one. */
  token: string | undefined;
  /** A payment the agent should be allowed to make, in the token's smallest unit. */
  amount: bigint;
  /** The agent's key, Ed25519 or ML-DSA-44; absent with --readonly. */
  agent: SigningKey | undefined;
  /** Grade without the agent's key: only what reading the chain can show. */
  readonly: boolean;
  /** Grade without the agent's key, every check: the signing ones run on a local fork of testnet with throwaway keys. */
  fork: boolean;
  /** The fewest rent-free idle days that pass. */
  minRunwayDays: number;
}

/** Bad input from the user: the CLI prints usage and exits 2. Anything else is the network or the chain. */
export class UsageError extends Error {}
const U32_MAX = 4_294_967_295;

const isAddress = (a: string) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a) || StrKey.isValidMed25519PublicKey(a);

/**
 * `<account> --rule N --payee ADDR [--token C…] [--amount N] [--min-runway DAYS] [--readonly | --fork]`; the agent's key
 * comes only from AGENT_SECRET, and --readonly and --fork grade without it.
 */
export function parseGradeArgs(args: string[], env: Record<string, string | undefined>): GradeTarget {
  let parsed;
  try {
    parsed = parseArgs({
      args, allowPositionals: true, strict: true,
      options: { rule: { type: 'string' }, payee: { type: 'string' }, token: { type: 'string' }, amount: { type: 'string' }, 'min-runway': { type: 'string' }, readonly: { type: 'boolean' }, fork: { type: 'boolean' } },
    });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  const fail = (m: string): never => { throw new UsageError(m); };
  const [account] = positionals;
  if (positionals.length !== 1 || !StrKey.isValidContract(account!)) fail('account: give the smart account\'s C… address');
  if (!/^\d+$/.test(values.rule ?? '') || Number(values.rule) > U32_MAX) fail('rule: give the agent\'s context rule id, a whole number (--rule 3)');
  if (!values.payee || !isAddress(values.payee)) fail('payee: give an address the agent may pay (--payee G…)');
  if (values.token !== undefined && !StrKey.isValidContract(values.token)) fail('token: give the token contract\'s C… address');
  if (values.amount !== undefined && !/^[1-9]\d*$/.test(values.amount)) fail('amount: give a positive whole number in the token\'s smallest unit');
  const minRunway = values['min-runway'] ?? '7';
  if (!/^\d+$/.test(minRunway)) fail('min-runway: give whole days (--min-runway 14)');
  const fork = values.fork === true;
  const readonly = values.readonly === true || fork;
  const secret = env.AGENT_SECRET;
  const pq = /^mldsa44:([0-9a-f]{64})$/.exec(secret ?? '');
  if (!readonly && !pq && (!secret || !StrKey.isValidEd25519SecretSeed(secret))) fail('AGENT_SECRET: set it to the agent key\'s S… secret, or mldsa44:<64 hex> for a post-quantum key (testnet only), or grade without it with --fork or --readonly');
  const agent = readonly ? undefined : pq ? mlDsa44Key(Buffer.from(pq[1]!, 'hex')) : Keypair.fromSecret(secret!);
  return {
    account: account!, rule: Number(values.rule), payee: values.payee!, token: values.token,
    amount: BigInt(values.amount ?? 1_000_000), agent, readonly, fork,
    minRunwayDays: Number(minRunway),
  };
}

/** A context rule as `get_context_rule` returns it, decoded with scValToNative. */
export interface RuleView {
  context_type: unknown[];
  signers: unknown[][];
  /** The policy contracts every call through this rule must pass. */
  policies?: string[];
  valid_until?: number | null;
}

/** The verifier of the agent's External signer on this rule, and the token the rule is scoped to. */
export function agentSigner(rule: RuleView, agent: SigningKey, token?: string) {
  const mine = rule.signers.find(([kind, , key]) => kind === 'External' && key instanceof Uint8Array && Buffer.from(key).equals(agent.rawPublicKey()));
  if (!mine) throw new UsageError('the agent key is not a signer on this rule (as an External signer)');
  const [kind, scoped] = rule.context_type;
  const resolved = token ?? (kind === 'CallContract' ? scoped as string : undefined);
  if (!resolved) throw new UsageError(`this rule is ${String(kind)}, not scoped to one contract: name the token with --token`);
  return { verifier: mine[1] as string, token: resolved };
}

/** `<account> [--payee ADDR] [--fork] [--fix [--source G…]]`: every rule of one account, without its keys. */
export function parseCheckArgs(args: string[]) {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, strict: true, options: { payee: { type: 'string' }, fork: { type: 'boolean' }, fix: { type: 'boolean' }, source: { type: 'string' } } });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  const [account] = positionals;
  if (positionals.length !== 1 || !StrKey.isValidContract(account!)) throw new UsageError('account: give the smart account\'s C… address');
  if (values.payee !== undefined && !isAddress(values.payee)) throw new UsageError('payee: give an address the agent may pay (--payee G…)');
  const fix = values.fix === true;
  if (fix && !values.payee) throw new UsageError('fix: name the agent\'s intended payee (--payee G…); the fix allows only that address');
  if (values.source !== undefined && (!fix || !StrKey.isValidEd25519PublicKey(values.source))) throw new UsageError('source: with --fix, the G… account that will pay for the owner\'s transactions');
  return { account: account!, payee: values.payee, fork: values.fork === true || fix, fix, source: values.source };
}
