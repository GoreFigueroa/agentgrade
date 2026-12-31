import { execFile, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { net, RPC_URL, server } from './chain.ts';
import { judge, type Result, type Sim } from './judge.ts';
import { policyStateKeys, readFacts } from './readonly.ts';
import { scValToNative, type xdr } from '@stellar/stellar-sdk';
import type { GradeTarget } from './target.ts';
import { type FixSpec, proposeFix } from './fix.ts';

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
  /** How many signers the rule has (each swapped for a throwaway key; attempts sign with one). */
  signers?: number;
}

/**
 * The environment to run cargo in: as is when cargo is on PATH, else with the pinned toolchain's bin from rustup
 * (Homebrew's rustup installs no ~/.cargo/bin proxies).
 */
export function cargoEnv(): NodeJS.ProcessEnv {
  if (spawnSync('cargo', ['--version']).status === 0) return process.env;
  const r = spawnSync('rustup', ['which', '--toolchain', '1.100.1', 'cargo'], { encoding: 'utf8' });
  return r.status === 0 ? { ...process.env, PATH: `${dirname(r.stdout.trim())}:${process.env.PATH}` } : process.env;
}

/** Build the fork runner once (it needs Rust), then run it against live testnet state. */
export async function runFork(account: string, rule: number, token: string, payee: string, amount: bigint, fix?: FixSpec): Promise<ForkRun> {
  if (!existsSync(BIN)) {
    await run('cargo', ['build', '--quiet', '--release', '-p', 'agentgrade-fork'], { cwd: root, env: cargoEnv() }).catch((e: Error) => {
      throw new Error(`--fork needs Rust to build its engine once (cargo build failed or cargo isn't installed; see How to run): ${e.message.split('\n')[0]}`);
    });
  }
  // AGENTGRADE_VERIFIER=local: on a network without this project's verifier (the mainnet census), the fork installs it.
  const args = [RPC_URL, account, String(rule), token, payee, String(amount), process.env.AGENTGRADE_VERIFIER || deployed.verifier.id, ...(fix ? [JSON.stringify(fix)] : [])];
  const { stdout } = await run(BIN, args, { maxBuffer: 1 << 20 }).catch((e: Error & { stderr?: string }) => {
    // Errors quote the command; keep this machine's paths out of logs and reports, which get committed.
    e.message = e.message.replaceAll(root, './');
    throw e;
  });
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
  const facts = await readFacts(t, source, net);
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

/** The smallest OpenZeppelin spending_limit on the rule (its AccountContext entry), so a fix can stay within it. */
async function spendingLimit(t: GradeTarget, policies: { address: string; known?: { name: string } | undefined }[]) {
  const keys = policies.filter((p) => p.known?.name === "OpenZeppelin's spending_limit").map((p) => policyStateKeys(p.address, t.account, t.rule)[2]!);
  if (!keys.length) return undefined;
  const { entries } = await server.getLedgerEntries(...keys);
  const limits = entries.map((e) => scValToNative((e.val as unknown as { contractData: { val: xdr.ScVal } }).contractData.val) as { spending_limit: bigint; period_ledgers: number })
    .map((l) => ({ amount: BigInt(l.spending_limit), periodLedgers: Number(l.period_ledgers) }));
  return limits.sort((a, b) => (a.amount < b.amount ? -1 : 1))[0];
}

/**
 * Grade a rule on the fork, propose the smallest fix, apply it on a fresh fork and grade again. Nothing is signed or
 * sent: the fix comes back as a spec and a diff for the owner to review.
 */
export async function gradeAndFix(t: GradeTarget, source: string) {
  const facts = await readFacts(t, source, net);
  const before = await runFork(t.account, t.rule, facts.token, t.payee, t.amount);
  const results = judgeFork(before, facts.token, facts, t.minRunwayDays, new Date());
  if (before.setup !== 'ok' || results.every((r) => r.status === 'pass')) return { facts, results, fix: null };
  const { spec, diff } = proposeFix({ run: before, token: facts.token, policies: facts.policies, expiresInDays: facts.expiresInDays, payee: t.payee, amount: t.amount, payeeCap: deployed.payeeCap.id,
    limit: await spendingLimit(t, facts.policies) });
  if (!spec) return { facts, results, fix: null };
  const run = await runFork(t.account, t.rule, facts.token, t.payee, t.amount, { ...spec, keep_alive: true });
  const after = judgeFork(run, facts.token, { expiresInDays: spec.valid_for ? 30 : facts.expiresInDays, runwayDays: facts.runwayDays }, t.minRunwayDays, new Date())
    .map((r) => r.id === 'idle-runway'
      // The fork priced the payment as after keep-alive; on chain, a new policy's state starts at testnet's 7-day minimum.
      ? { ...r, status: 'inconclusive' as const, detail: 'priced as after keep-alive (live entries extended to 90 days): run keep-alive after applying the fix' }
      : r);
  return { facts, results, fix: { spec, diff, run, after } };
}
