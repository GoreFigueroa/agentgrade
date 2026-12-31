import { Operation } from '@stellar/stellar-sdk';
import { addr, i128, struct, u32, vec } from './account.ts';
import type { ForkRun } from './fork.ts';
import type { Known } from './readonly.ts';

const DAY = 17_280; // ledgers

/** A change to one rule, in the form the fork engine applies it (fork/src/main.rs, apply_fix). */
export interface FixSpec {
  /** Policies to remove from the rule: each emitted an event x402 refuses, or is stock code x402 refuses. */
  remove: string[];
  /** payee-cap to add: only the intended payee, a per-payment and a per-day cap. */
  add: { policy: string; payees: string[]; per_payment: string; per_window: string; window_ledgers: number; signers_required: number }[];
  /** Give a rule with no expiry (or an expired one) one this many ledgers ahead. */
  valid_for: number | null;
  /** On the fork only: price the attempts as after keep-alive (not an owner call; keep-alive needs no authorization). */
  keep_alive?: boolean;
}

export interface FixInput {
  /** The rule's fork run before the fix. */
  run: ForkRun;
  token: string;
  /** The rule's policies, with what this repo knows of their code; empty when unknown (the census). */
  policies: { address: string; known?: Known | undefined }[];
  expiresInDays: number | null;
  payee: string;
  amount: bigint;
  payeeCap: string;
  /** The smallest spending_limit among the policies the fix removes, if known: payee-cap's caps stay within it. */
  limit?: { amount: bigint; periodLedgers: number } | undefined;
}

/**
 * The smallest change that should make the rule pass all eight checks: drop the policies x402 refuses, add payee-cap
 * for the intended payee when the key can pay a stranger, approve or drain (or lost its cap), and set an expiry if
 * there is none. Null when the run shows nothing to fix, and when the rule refuses the payment to the payee: a fix
 * never widens what the owner allowed (who may be paid, or how much).
 */
export function proposeFix(i: FixInput): { spec: FixSpec | null; diff: string[] } {
  const r = i.run;
  if (!r.payment?.ok) return { spec: null, diff: [] };
  const emitters = r.payment?.ok ? r.payment.events.filter((e) => e.contract !== i.token || e.topic !== 'transfer') : [];
  const named = (a: string) => i.policies.find((p) => p.address === a)?.known?.name;
  const remove = [...new Set([
    ...emitters.map((e) => e.contract).filter((c): c is string => !!c && c !== i.token),
    ...i.policies.filter((p) => p.known && !p.known.x402).map((p) => p.address),
  ])];
  const hasCap = i.policies.some((p) => p.known?.x402 && !remove.includes(p.address));
  const open = [r.stranger, r.approve, r.drain].some((a) => a?.ok);
  const add = !hasCap && (open || remove.length > 0)
    // payee-cap checks the rule's signers itself: a multi-signer rule one key could already pay through keeps that (1),
    // anything else needs all of them (0).
    // The caps stay within a removed spending_limit: no more per payment, and no more per its period.
    ? [{ policy: i.payeeCap, payees: [i.payee],
      per_payment: String(i.limit && i.limit.amount < i.amount ? i.limit.amount : i.amount),
      per_window: String(i.limit && i.limit.amount < 4n * i.amount ? i.limit.amount : 4n * i.amount),
      window_ledgers: i.limit ? i.limit.periodLedgers : DAY,
      signers_required: (r.signers ?? 1) > 1 ? 1 : 0 }]
    : [];
  const valid_for = i.expiresInDays === null || i.expiresInDays < 0 ? 30 * DAY : null;
  if (!remove.length && !add.length && valid_for === null) return { spec: null, diff: [] };
  const diff = [
    ...remove.map((p) => `- policy ${p.slice(0, 8)}…${named(p) ? ` (${named(p)})` : ''}: ${emitters.find((e) => e.contract === p)?.topic ? `emits ${emitters.find((e) => e.contract === p)!.topic}, which x402 refuses` : 'x402 refuses its payments'}`),
    ...add.map((a) => `+ policy payee-cap ${a.policy.slice(0, 8)}…: pays only ${a.payees[0]!.slice(0, 8)}…, at most ${a.per_payment} units per payment and ${a.per_window} per ${a.window_ledgers === DAY ? 'day' : `${a.window_ledgers} ledgers`}${a.signers_required ? `, ${a.signers_required} of the rule's ${r.signers} signers` : ''}`),
    ...(valid_for ? [`~ valid_until: ${i.expiresInDays === null ? 'never' : 'expired'} → 30 days from now`] : []),
  ];
  return { spec: { remove, add, valid_for }, diff };
}

/**
 * The fix as the owner's calls on the account, one InvokeHostFunction operation each (a Soroban transaction holds one),
 * base64 XDR, unsigned: the owner simulates, signs with the owner rule's key and submits. `policyIds` maps each removed
 * policy to its id on the account (`get_policy_id`); `ledger` is the current ledger, for the expiry.
 */
export function fixOperations(account: string, rule: number, spec: FixSpec, policyIds: Map<string, number>, ledger: number) {
  const call = (fn: string, args: Parameters<typeof Operation.invokeContractFunction>[0]['args']) =>
    Operation.invokeContractFunction({ contract: account, function: fn, args });
  return [
    ...spec.remove.map((p) => call('remove_policy', [u32(rule), u32(policyIds.get(p)!)])),
    ...spec.add.map((a) => call('add_policy', [u32(rule), addr(a.policy), struct({
      payees: vec(a.payees.map(addr)), per_payment: i128(BigInt(a.per_payment)), per_window: i128(BigInt(a.per_window)), window_ledgers: u32(a.window_ledgers), signers_required: u32(a.signers_required),
    })])),
    ...(spec.valid_for ? [call('update_context_rule_valid_until', [u32(rule), u32(ledger + spec.valid_for)])] : []),
  ].map((op) => op.toXDR('base64'));
}
