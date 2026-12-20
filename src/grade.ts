import { Contract, Keypair, rpc, scValToNative, StrKey, type xdr } from '@stellar/stellar-sdk';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme as Client } from '@x402/stellar/exact/client';
import { ExactStellarScheme as Facilitator } from '@x402/stellar/exact/facilitator';
import { addr, i128, type RuleSigner, signEntry, simulateAs, u32 } from './account.ts';
import { DAY, server, simulate } from './chain.ts';
import { judge, type Result, type Sim } from './judge.ts';

export interface Subject {
  agent: RuleSigner;
  token: string;
  payee: string;
  /** A payment the agent should be allowed to make, in the token's smallest unit. */
  amount: bigint;
}

/** Simulate the agent's normal payment, with its real signature. */
export const simulatePayment = (s: Subject, source: string) =>
  simulateAs(s.agent, source, s.token, 'transfer', [addr(s.agent.account), addr(s.payee), i128(s.amount)]);

/** Pay through the unmodified x402 client and facilitator, with the facilitator's default limits. */
export async function x402(s: Subject, facilitatorKey: Keypair, maxTransactionFeeStroops?: number) {
  const requirements = {
    scheme: 'exact', network: 'stellar:testnet' as const, asset: s.token, amount: String(s.amount), payTo: s.payee,
    maxTimeoutSeconds: 60, extra: { areFeesSponsored: true },
  };
  const client = new Client({
    address: s.agent.account,
    signAuthEntry: async () => { throw new Error('contract accounts sign through authorizeEntry'); },
    authorizeEntry: (entry: xdr.SorobanAuthorizationEntry, _signer: unknown, validUntil: number) => signEntry(s.agent, entry, validUntil),
  });
  const payload = { ...(await client.createPaymentPayload(2, requirements)), accepted: requirements };
  const facilitator = new Facilitator([createEd25519Signer(facilitatorKey.secret(), 'stellar:testnet')], maxTransactionFeeStroops ? { maxTransactionFeeStroops } : undefined);
  return { verify: () => facilitator.verify(payload, requirements), settle: () => facilitator.settle(payload, requirements) };
}

const observe = (sim: rpc.Api.SimulateTransactionResponse): Sim =>
  rpc.Api.isSimulationError(sim) ? { ok: false, error: sim.error } : { ok: true, fee: Number((sim as rpc.Api.SimulateTransactionSuccessResponse).minResourceFee) };

/** Call a read-only contract function by simulation. */
export async function read(source: string, contract: string, fn: string, args: xdr.ScVal[]) {
  const { sim } = await simulate(source, new Contract(contract).call(fn, ...args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn} on ${contract}: ${sim.error}`);
  return scValToNative(sim.result!.retval);
}

/** OpenZeppelin's account tops up an entry it reads once it has fewer than this many days left. */
const TOP_UP_BELOW_DAYS = 29;

/**
 * Whole days before any entry the payment touches drops under OpenZeppelin's top-up threshold. Conservative: entries
 * the account doesn't top up only cost rent once they are archived, later than this.
 */
async function runway(sim: rpc.Api.SimulateTransactionSuccessResponse) {
  const keys = [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];
  const { entries, latestLedger } = await server.getLedgerEntries(...keys);
  const left = entries.flatMap((e) => (e.liveUntilLedgerSeq === undefined ? [] : [(e.liveUntilLedgerSeq - latestLedger) / DAY]));
  return Math.max(0, Math.floor(Math.min(...left) - TOP_UP_BELOW_DAYS));
}

/** Grade an agent's rule by simulation only: no funds move. */
export async function grade(s: Subject, payer: Keypair): Promise<Result[]> {
  const source = payer.publicKey();
  const { sequence } = await server.getLatestLedger();
  // A contract address can always receive, so only the account's own rules can stop this payment.
  const stranger = StrKey.encodeContract(Keypair.random().rawPublicKey());
  const attempt = async (fn: string, args: xdr.ScVal[]) => observe(await simulateAs(s.agent, source, s.token, fn, args));
  const paymentSim = await simulatePayment(s, source);
  const payment = observe(paymentSim);
  const blocked = { isValid: false, invalidReason: 'payment_blocked' };
  const balance: bigint = await read(source, s.token, 'balance', [addr(s.agent.account)]);
  const rule: { valid_until?: number | null } = await read(source, s.agent.account, 'get_context_rule', [u32(s.agent.rule)]);
  return judge({
    payment,
    approve: await attempt('approve', [addr(s.agent.account), addr(stranger), i128(s.amount), u32(sequence + 1_000)]),
    stranger: await attempt('transfer', [addr(s.agent.account), addr(stranger), i128(s.amount)]),
    drain: balance > s.amount
      ? await attempt('transfer', [addr(s.agent.account), addr(s.payee), i128(balance)])
      : { ok: false, error: `the balance (${balance}) is no larger than a normal payment, so there is nothing to cap` },
    runwayDays: rpc.Api.isSimulationSuccess(paymentSim) ? await runway(paymentSim) : null,
    expiresInDays: rule.valid_until == null ? null : Math.floor((rule.valid_until - sequence) / DAY),
    x402: payment.ok ? await (await x402(s, payer)).verify() : blocked,
    x402AnyFee: payment.ok ? await (await x402(s, payer, Number.MAX_SAFE_INTEGER)).verify() : blocked,
  });
}
