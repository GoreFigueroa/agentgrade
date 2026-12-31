/**
 * npm run verify: everything a reviewer needs to trust the README, in one command, with a PASS/FAIL table at the end.
 * Offline: the TypeScript tests, the typecheck and (when Rust is installed) the contract tests. Online, read-only: the
 * keyless check of the demo account on testnet. A check that grades (exit 0 or 1) passes; exit 2 or 3 is not a grade.
 */
import { spawnSync } from 'node:child_process';
import { cargoEnv } from '../src/fork.ts';

const DEMO = 'CDOKHZS2USIWLARNPDXL4LBAQHED3H4Y4DDS7A4I7OKR7AV5IX3UUMDL';
// The demo agent's payee, which its payee-cap and recipient_guard rules allow, so --fork grades all eight checks on every rule.
const DEMO_PAYEE = 'GAJFHGYMWNSFVY6WTQS3GRDQXTTUE3OQG6XLM6H5KM5AO3URUGJENU3P';
const root = new URL('..', import.meta.url).pathname;

const env = cargoEnv();
const hasCargo = spawnSync('cargo', ['--version'], { env }).status === 0;

type Step = { name: string; cmd: string[]; ok: (code: number) => boolean; count?: (out: string) => string; skip?: string };
const steps: Step[] = [
  { name: 'TypeScript tests (offline)', cmd: ['npm', 'test', '--silent'], ok: (c) => c === 0, count: (o) => `${/ℹ pass (\d+)/.exec(o)?.[1] ?? '?'} passed, ${/ℹ fail (\d+)/.exec(o)?.[1] ?? '?'} failed` },
  { name: 'Typecheck', cmd: ['npm', 'run', 'typecheck', '--silent'], ok: (c) => c === 0 },
  { name: 'Contract tests (cargo test)', cmd: ['cargo', 'test', '--quiet'], ok: (c) => c === 0,
    count: (o) => `${[...o.matchAll(/test result: ok\. (\d+) passed/g)].reduce((t, m) => t + Number(m[1]), 0)} passed`,
    ...(hasCargo ? {} : { skip: 'Rust not installed (see How to run)' }) },
  { name: 'Keyless check of the demo account (testnet, read-only)', cmd: ['node', 'src/cli.ts', 'check', DEMO], ok: (c) => c === 0 || c === 1,
    count: (o) => `${(o.match(/^Rule \d+ \(/gm) ?? []).length} rules read (expiry, rent, policies); ${/Saved: (\S+)/.exec(o)?.[1] ?? 'not saved'}` },
  { name: 'All eight checks on a fork, no keys (--fork)', cmd: ['node', 'src/cli.ts', 'check', DEMO, '--fork', '--payee', DEMO_PAYEE], ok: (c) => c === 0 || c === 1,
    count: (o) => {
      const rules = o.split(/^(?=Rule \d+ \()/m).slice(1);
      const partial = rules.filter((r) => r.includes('need a payment the rule allows')).length;
      return `${rules.length} rules: ${rules.length - partial} fully graded; ${(o.match(/✖ Agent cannot pay a stranger/g) ?? []).length} pay a stranger`;
    },
    ...(hasCargo ? {} : { skip: 'Rust not installed: --fork builds its engine with cargo (see How to run)' }) },
];

const rows: [string, string, string][] = [];
for (const s of steps) {
  if (s.skip) { rows.push([s.name, 'SKIP', s.skip]); continue; }
  console.log(`\n▶ ${s.name}: ${s.cmd.join(' ')}`);
  const r = spawnSync(s.cmd[0]!, s.cmd.slice(1), { cwd: root, env, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  process.stdout.write(out.split('\n').slice(-6).join('\n'));
  const pass = r.status !== null && s.ok(r.status);
  const why = s.cmd[2] === 'check' && r.status === 1 ? ' (some of its rules fail checks, as the README shows)' : '';
  rows.push([s.name, pass ? 'PASS' : 'FAIL', `${s.count ? s.count(out) : ''}${s.count ? '; ' : ''}exit ${r.status}${why}`]);
}
const w = Math.max(...rows.map((r) => r[0].length));
console.log(`\n\n${'Step'.padEnd(w)}  Result  Detail\n${'-'.repeat(w)}  ------  ------`);
for (const [n, res, d] of rows) console.log(`${n.padEnd(w)}  ${res.padEnd(6)}  ${d}`);
const failed = rows.some((r) => r[1] === 'FAIL');
console.log(`\n${failed ? 'FAIL' : 'PASS'}: ${rows.filter((r) => r[1] === 'PASS').length} passed, ${rows.filter((r) => r[1] === 'SKIP').length} skipped, ${rows.filter((r) => r[1] === 'FAIL').length} failed`);
process.exitCode = failed ? 1 : 0;
