/**
 * Of the census's token-scoped rules that let one key pay an address no rule names, how many pass after agentgrade's
 * proposed fix (src/fix.ts), on a fork of today's testnet state.
 *
 * For each such rule in report/census.json: propose the fix with the census's unnamed address as the intended payee,
 * apply it on the fork (fork/src/main.rs, apply_fix), price the payment as after keep-alive (live entries extended to
 * 90 days; archived ones stay archived), and grade the payment, approve, stranger, whole-balance and both x402 checks
 * again. Expiry and the rent clock aren't counted: the census rows don't carry them.
 *
 *   node scripts/census-fix.ts [--workers N] [--limit N]   writes report/census-fix.json and report/census-fix.log
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { StrKey } from '@stellar/stellar-sdk';
import { judgeFork, runFork, type ForkRun } from '../src/fork.ts';
import { proposeFix } from '../src/fix.ts';

const { values } = parseArgs({ options: { workers: { type: 'string', default: '4' }, limit: { type: 'string' } } });
const REPORT = new URL('../report/', import.meta.url).pathname;
const PAYEE = StrKey.encodeContract(Buffer.alloc(32, 9)); // the census's address no rule names (scripts/census-grade.ts)
const payeeCap = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8')).contracts.payeeCap.id;
const CHECKS = ['pays-payee', 'blocks-approve', 'blocks-stranger', 'caps-amount', 'x402-shape', 'x402-payable'];
const census = JSON.parse(readFileSync(`${REPORT}census.json`, 'utf8'));
const failing = (census.fork as { account: string; rule: number; context: string; policies: string; asset: string; run: ForkRun }[])
  .filter((g) => g.context === 'CallContract' && g.run.setup === 'ok' && g.run.payment?.ok)
  .slice(0, values.limit ? Number(values.limit) : undefined);
const started = Date.now();
const logLines: string[] = [];
const log = (s: string) => { const l = `[${((Date.now() - started) / 1000).toFixed(0)}s] ${s}`; console.log(l); logLines.push(l); };
log(`${failing.length} token-scoped rules paid an address no rule names in the census (ledger ${census.summary.ledger}); fixing each on a fork`);

const rows: { account: string; rule: number; policies: string; fix: unknown; after: Record<string, string> | { setup: string } }[] = [];
let next = 0;
await Promise.all(Array.from({ length: Number(values.workers) }, async () => {
  while (next < failing.length) {
    const g = failing[next++]!;
    const { spec } = proposeFix({ run: g.run, token: g.asset, policies: [], expiresInDays: 1, payee: PAYEE, amount: 1n, payeeCap });
    let after: Record<string, string> | { setup: string };
    try {
      const run = await runFork(g.account, g.rule, g.asset, PAYEE, 1n, { ...spec!, keep_alive: true });
      after = run.setup !== 'ok' ? { setup: run.setup }
        : Object.fromEntries([['forkFee', String(run.payment?.ok ? run.payment.fee : '')], ...judgeFork(run, g.asset, { expiresInDays: 1, runwayDays: 60 }, 7, new Date()).filter((r) => CHECKS.includes(r.id)).map((r) => [r.id, r.status])]);
    } catch (e) {
      after = { setup: `the fork failed: ${String(e).split('\n')[0]}` };
    }
    rows.push({ account: g.account, rule: g.rule, policies: g.policies, fix: spec, after });
    if (rows.length % 50 === 0) log(`${rows.length}/${failing.length}`);
  }
}));
const passes = (checks: string[]) => rows.filter((r) => checks.every((c) => (r.after as Record<string, string>)[c] === 'pass')).length;
const passed = passes(CHECKS);
// The fee check also prices rent an archived entry still owes after keep-alive.
const safeAndShaped = passes(CHECKS.filter((c) => c !== 'x402-payable'));
const setupFailed = rows.filter((r) => 'setup' in r.after).length;
const byCheck = Object.fromEntries(CHECKS.map((c) => [c, rows.filter((r) => (r.after as Record<string, string>)[c] && (r.after as Record<string, string>)[c] !== 'pass').length]));
const summary = { ranAt: new Date().toISOString(), censusLedger: census.summary.ledger, rules: rows.length, passDrainChecksAndX402Shape: safeAndShaped, passAllSix: passed, fixCouldNotApply: setupFailed, notPassingByCheck: byCheck };
log(`${safeAndShaped} of ${rows.length} pass the four drain checks and x402's shape check after the fix, and ${passed} also x402's fee check after keep-alive; the fix could not be applied on ${setupFailed}; still failing by check: ${JSON.stringify(byCheck)}`);
writeFileSync(`${REPORT}census-fix.json`, JSON.stringify({ summary, rows: rows.sort((a, b) => a.account.localeCompare(b.account) || a.rule - b.rule) }, null, 1) + '\n');
writeFileSync(`${REPORT}census-fix.log`, logLines.join('\n') + '\n');
