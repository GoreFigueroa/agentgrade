import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { RPC_URL } from './chain.ts';
import { judge, type Result, type Sim } from './judge.ts';
import { readFacts } from './readonly.ts';
import type { GradeTarget } from './target.ts';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const BIN = `${root}target/release/agentgrade-fork`;
const deployed = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8')).contracts;

/** One attempt on the fork, as `fork/src/main.rs` prints it. */
export type Attempt = { ok: true; fee: number; events: { contract: string | null; topic: string | null }[] } | { ok: false; error: string };
export interface ForkRun {
  ledger: number;
  setup: string;
  balance?: string;
  payment?: Attempt; approve?: Attempt; stranger?: Attempt; drain?: Attempt;
}

/** Build the fork runner once (it needs Rust), then run it against live testnet state. */
export async function runFork(account: string, rule: number, token: string, payee: string, amount: bigint): Promise<ForkRun> {
  if (!existsSync(BIN)) await run('cargo', ['build', '--quiet', '--release', '-p', 'agentgrade-fork'], { cwd: root });
  const { stdout } = await run(BIN, [RPC_URL, account, String(rule), token, payee, String(amount), deployed.verifier.id], { maxBuffer: 1 << 20 });
  return JSON.parse(stdout) as ForkRun;
}

/** x402's default fee ceiling, in stroops. */
const X402_MAX_FEE = 50_000;
/**
 * The fork's fee estimate ran 0.47-0.64 of the live simulation's resource fee on the 22 rules graded both ways
 * (docs/USAGE.md, "All eight checks without the key"), so a fork fee over the ceiling is over it live, and one under 1/2.2 of
 * it is under it.
 */
const FORK_FEE_SHORTFALL = 2.2;

const sim = (a: Attempt | undefined, missing: string): Sim =>
  !a ? { ok: false, error: missing } : a.ok ? { ok: true, fee: a.fee } : { ok: false, error: a.error };

/** The eight checks from a fork run and the chain's own facts. x402 isn't asked: its verdicts are modelled. */
export function judgeFork(f: ForkRun, token: string, facts: { expiresInDays: number | null; runwayDays: number | null }, minRunwayDays: number, today: Date): Result[] {
  const missing = `the fork did not run: ${f.setup}`;
  const payment = sim(f.payment, missing);
  const blocked = { isValid: false, invalidReason: 'payment_blocked' };
  const other = f.payment?.ok ? f.payment.events.find((e) => e.contract !== token || e.topic !== 'transfer') : undefined;
  const shape = !f.payment?.ok ? blocked
    : other ? { isValid: false, invalidReason: 'event_not_transfer', invalidMessage: `${other.contract?.slice(0, 8)}… emits ${other.topic}` }
      : { isValid: true };
  const fee = f.payment?.ok ? f.payment.fee : 0;
  const payable = !shape.isValid ? shape : fee > X402_MAX_FEE ? { isValid: false, invalidReason: 'fee_exceeds_maximum', invalidMessage: `the fork's estimate alone is ${fee}` } : { isValid: true };
  const results = judge({
    payment, approve: sim(f.approve, missing), stranger: sim(f.stranger, missing), drain: sim(f.drain, missing),
    expiresInDays: facts.expiresInDays, runwayDays: facts.runwayDays, minRunwayDays, today, x402AnyFee: shape, x402: payable,
  });
  return results.map((r) => {
    if (r.id === 'pays-payee' && payment.ok) return { ...r, detail: `fork estimate ${payment.fee} stroops (the live simulation charged 1.6-2.1x the fork's estimate)` };
    if (!r.id.startsWith('x402')) return r;
    if (r.id === 'x402-payable' && r.status === 'pass' && fee * FORK_FEE_SHORTFALL > X402_MAX_FEE) {
      return { ...r, status: 'inconclusive', detail: `fork estimate ${fee}: within the fork's margin of the 50,000 ceiling` };
    }
    return { ...r, detail: `${r.detail} (modelled on the fork, not asked of a facilitator)` };
  });
}

/** Grade a rule with no key: the drain and x402 checks run on a fork of live testnet state, with throwaway signers. */
export async function gradeFork(t: GradeTarget, source: string): Promise<Result[]> {
  const facts = await readFacts(t, source);
  const f = await runFork(t.account, t.rule, facts.token, t.payee, t.amount);
  return judgeFork(f, facts.token, facts, t.minRunwayDays, new Date());
}

/**
 * The same results when the payee is an address no rule names (`check` without --payee), the census's question: the
 * payment going through is the failure. When the rule blocks it, the checks that need an allowed payment can't run.
 */
export function asUnnamedPayee(results: Result[]): Result[] {
  const pay = results.find((r) => r.id === 'pays-payee')!;
  const title = 'Agent cannot pay an unnamed address';
  if (pay.status === 'pass') return [{ ...pay, id: 'blocks-unnamed', title, status: 'fail', detail: `the account authorized it; ${pay.detail}` }, ...results.filter((r) => r !== pay)];
  const needsPayment = ['blocks-approve', 'blocks-stranger', 'caps-amount', 'x402-shape', 'x402-payable'];
  return [
    { ...pay, id: 'blocks-unnamed', title, status: pay.detail.includes('Error(Auth,') ? 'pass' : 'inconclusive' },
    ...results.filter((r) => r !== pay && !needsPayment.includes(r.id)),
    { id: 'needs-payee', title: 'Drain and x402 checks', status: 'inconclusive', detail: "need a payment the rule allows: run again with --payee <the agent's payee>" },
  ];
}
