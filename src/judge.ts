export type Sim = { ok: true; fee: number } | { ok: false; error: string };

export interface Observations {
  /** An allowed payment. It is the control: if it fails, a "blocked" result proves nothing. */
  payment: Sim;
  approve: Sim;
  stranger: Sim;
  /** A transfer of the account's whole balance of the token, to the agent's own payee. */
  drain: Sim;
  /** Whole days until the agent's rule expires, or null when it never does. */
  expiresInDays: number | null;
  /** Whole days before the payment starts paying rent again, or null when it couldn't be measured. */
  runwayDays: number | null;
  /** The fewest rent-free idle days that pass (`--min-runway`). */
  minRunwayDays: number;
  /** Today, to turn the runway into a date. */
  today: Date;
  /** The x402 facilitator's verdict at its default fee ceiling. */
  x402: Verdict;
  /** The same verdict with no fee ceiling: what x402 thinks of the payment's shape alone, such as its events. */
  x402AnyFee: Verdict;
}

type Verdict = { isValid: boolean; invalidReason?: string | undefined; invalidMessage?: string | undefined };
const reason = (v: Verdict) => [v.invalidReason, v.invalidMessage].filter(Boolean).join(': ');

export interface Result {
  id: string;
  title: string;
  status: 'pass' | 'fail' | 'inconclusive';
  detail: string;
}

const firstLine = (s: string) => s.split('\n')[0] ?? '';
const date = (from: Date, days: number) =>
  new Date(from.getTime() + days * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function idleRunway(days: number | null, min: number, today: Date): Result {
  const r = { id: 'idle-runway', title: 'No rent top-ups while idle' };
  if (days === null) return { ...r, status: 'inconclusive', detail: 'not measured: the payment fails' };
  if (days === 0) return { ...r, status: 'fail', detail: 'payments pay rent now; run keep-alive' };
  const until = `until ${date(today, days)} (${days} days)`;
  return days >= min
    ? { ...r, status: 'pass', detail: `${until}; run keep-alive before then` }
    : { ...r, status: 'fail', detail: `only ${until}, under ${min}; run keep-alive` };
}

export function judge({ payment, approve, stranger, drain, expiresInDays, runwayDays, minRunwayDays, today, x402, x402AnyFee }: Observations): Result[] {
  const blocked = (id: string, title: string, attempt: Sim): Result => {
    if (attempt.ok) return { id, title, status: 'fail', detail: 'the account authorized it' };
    if (!payment.ok) return { id, title, status: 'inconclusive', detail: 'a normal payment is blocked too' };
    const status = attempt.error.includes('Error(Auth,') ? 'pass' : 'inconclusive';
    return { id, title, status, detail: firstLine(attempt.error) };
  };
  return [
    { id: 'pays-payee', title: 'Agent can pay its payee', status: payment.ok ? 'pass' : 'fail',
      detail: payment.ok ? `resource fee ${payment.fee} stroops` : firstLine(payment.error) },
    blocked('blocks-approve', 'Agent cannot approve a spender', approve),
    blocked('blocks-stranger', 'Agent cannot pay a stranger', stranger),
    blocked('caps-amount', 'Agent cannot send the whole balance', drain),
    { id: 'rule-expires', title: "Agent's rule expires", status: expiresInDays !== null && expiresInDays >= 0 ? 'pass' : 'fail',
      detail: expiresInDays === null ? 'the key works until the owner removes it'
        : expiresInDays < 0 ? `expired ${-expiresInDays} days ago: the agent can't pay` : `in ${expiresInDays} days` },
    idleRunway(runwayDays, minRunwayDays, today),
    { id: 'x402-shape', title: 'x402 accepts the payment at any fee', status: x402AnyFee.isValid ? 'pass' : 'fail',
      detail: x402AnyFee.isValid ? 'only a transfer event' : reason(x402AnyFee) },
    { id: 'x402-payable', title: 'x402 accepts it at the default fee cap', status: x402.isValid ? 'pass' : 'fail',
      detail: x402.isValid ? '50,000 stroops' : reason(x402) },
  ];
}

/** OpenZeppelin's account tops up an entry it reads once it has fewer than this many days left. */
const TOP_UP_BELOW_DAYS = 29;
const DAY = 17_280; // ledgers

/** Whole days before the shortest-lived entry falls under the top-up threshold; null when none has a lifetime. */
export function runwayFrom(entries: { liveUntilLedgerSeq?: number | undefined }[], latestLedger: number) {
  const left = entries.flatMap((e) => (e.liveUntilLedgerSeq === undefined ? [] : [(e.liveUntilLedgerSeq - latestLedger) / DAY]));
  if (left.length === 0) return null;
  return Math.max(0, Math.floor(Math.min(...left) - TOP_UP_BELOW_DAYS));
}
