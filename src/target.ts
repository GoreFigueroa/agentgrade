import { parseArgs } from 'node:util';
import { Keypair, StrKey } from '@stellar/stellar-sdk';

export interface GradeTarget {
  account: string;
  rule: number;
  payee: string;
  /** The token, when the rule doesn't name one. */
  token: string | undefined;
  /** A payment the agent should be allowed to make, in the token's smallest unit. */
  amount: bigint;
  agent: Keypair;
}

const isAddress = (a: string) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a) || StrKey.isValidMed25519PublicKey(a);

/** `grade <account> --rule N --payee ADDR [--token C…] [--amount N]`; the agent's key comes only from AGENT_SECRET. */
export function parseGradeArgs(args: string[], env: Record<string, string | undefined>): GradeTarget {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { rule: { type: 'string' }, payee: { type: 'string' }, token: { type: 'string' }, amount: { type: 'string' } },
  });
  const [account] = positionals;
  if (positionals.length !== 1 || !StrKey.isValidContract(account!)) throw new Error('account: give the smart account\'s C… address');
  if (!/^\d+$/.test(values.rule ?? '')) throw new Error('rule: give the agent\'s context rule id, a whole number (--rule 3)');
  if (!values.payee || !isAddress(values.payee)) throw new Error('payee: give an address the agent may pay (--payee G…)');
  if (values.token !== undefined && !StrKey.isValidContract(values.token)) throw new Error('token: give the token contract\'s C… address');
  if (values.amount !== undefined && !/^[1-9]\d*$/.test(values.amount)) throw new Error('amount: give a positive whole number in the token\'s smallest unit');
  const secret = env.AGENT_SECRET;
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) throw new Error('AGENT_SECRET: set it to the agent key\'s S… secret (testnet only)');
  return {
    account: account!, rule: Number(values.rule), payee: values.payee, token: values.token,
    amount: BigInt(values.amount ?? 1_000_000), agent: Keypair.fromSecret(secret),
  };
}

/** A context rule as `get_context_rule` returns it, decoded with scValToNative. */
export interface RuleView {
  context_type: unknown[];
  signers: unknown[][];
  valid_until?: number | null;
}

/** The verifier of the agent's External signer on this rule, and the token the rule is scoped to. */
export function agentSigner(rule: RuleView, agent: Keypair, token?: string) {
  const mine = rule.signers.find(([kind, , key]) => kind === 'External' && key instanceof Uint8Array && Buffer.from(key).equals(agent.rawPublicKey()));
  if (!mine) throw new Error(`the agent key ${agent.publicKey()} is not a signer on this rule as an External Ed25519 signer`);
  const [kind, scoped] = rule.context_type;
  const resolved = token ?? (kind === 'CallContract' ? scoped as string : undefined);
  if (!resolved) throw new Error(`this rule is ${String(kind)}, not scoped to one contract: name the token with --token`);
  return { verifier: mine[1] as string, token: resolved };
}
