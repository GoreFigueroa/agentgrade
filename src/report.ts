import type { Result } from './judge.ts';
import { UsageError } from './target.ts';

export interface DemoOptions { usdc: boolean; report: string | null }

export function parseDemoArgs(args: string[]): DemoOptions {
  const out: DemoOptions = { usdc: false, report: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--usdc') out.usdc = true;
    else if (args[i] === '--report') {
      const file = args[++i];
      if (!file || file.startsWith('--')) throw new UsageError('--report needs a file to write the run to');
      out.report = file;
    } else throw new UsageError(`unknown demo option: ${args[i]}`);
  }
  return out;
}

export interface Section { phase: 'new' | 'after' | 'next'; rule: string; results: Result[] }
export interface Report {
  ranAt: string;
  network: 'testnet';
  symbol: string;
  account: string | null;
  sections: Section[];
  keepAlive: { hash: string; entries: number }[];
  payment: string | null;
  run: string | null;
}

/** What the demo saw, kept for --report: the same results it prints, plus the transactions a reader can check. */
export class Recorder {
  private r: Report;
  constructor(symbol: string, now = new Date()) {
    this.r = { ranAt: now.toISOString(), network: 'testnet', symbol, account: null, sections: [], keepAlive: [], payment: null, run: null };
  }
  account(id: string) { this.r.account = id; }
  section(phase: Section['phase'], rule: string, results: Result[]) { this.r.sections.push({ phase, rule, results }); }
  keptAlive(hash: string, entries: number) { this.r.keepAlive.push({ hash, entries }); }
  paid(hash: string) { this.r.payment = hash; }
  report(run: string | null): Report { return { ...this.r, run }; }
}
