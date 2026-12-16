export type Sim = { ok: true; fee: number } | { ok: false; error: string };

export interface Observations {
  /** An allowed payment. It is the control: if it fails, a "blocked" result proves nothing. */
  payment: Sim;
  approve: Sim;
  stranger: Sim;
  x402: { isValid: boolean; invalidReason?: string | undefined; invalidMessage?: string | undefined };
}

export interface Result {
  id: string;
  title: string;
  status: 'pass' | 'fail' | 'inconclusive';
  detail: string;
}

const firstLine = (s: string) => s.split('\n')[0] ?? '';

export function judge({ payment, approve, stranger, x402 }: Observations): Result[] {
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
    { id: 'x402-payable', title: 'x402 facilitator accepts the payment', status: x402.isValid ? 'pass' : 'fail',
      detail: x402.isValid ? 'default fee ceiling, only a transfer event' : [x402.invalidReason, x402.invalidMessage].filter(Boolean).join(': ') },
  ];
}
