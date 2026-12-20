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
  /** Whole days before the payment starts paying rent again, or null when the payment fails. */
  runwayDays: number | null;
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

export function judge({ payment, approve, stranger, drain, expiresInDays, runwayDays, x402, x402AnyFee }: Observations): Result[] {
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
    { id: 'rule-expires', title: "Agent's rule expires", status: expiresInDays === null ? 'fail' : 'pass',
      detail: expiresInDays === null ? 'the key works until the owner removes it' : `in ${expiresInDays} days` },
    runwayDays === null
      ? { id: 'idle-runway', title: 'No rent top-ups while idle', status: 'inconclusive', detail: 'the payment fails' }
      : { id: 'idle-runway', title: 'No rent top-ups while idle', status: runwayDays >= 7 ? 'pass' : 'fail',
        detail: runwayDays > 0 ? `for at least ${runwayDays} days; run keepAlive before then` : 'payments top up rent now; run keepAlive' },
    { id: 'x402-shape', title: 'x402 accepts the payment at any fee', status: x402AnyFee.isValid ? 'pass' : 'fail',
      detail: x402AnyFee.isValid ? 'only a transfer event' : reason(x402AnyFee) },
    { id: 'x402-payable', title: 'x402 accepts it at the default fee cap', status: x402.isValid ? 'pass' : 'fail',
      detail: x402.isValid ? '50,000 stroops' : reason(x402) },
  ];
}
