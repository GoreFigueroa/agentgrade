import { BASE_FEE, Networks, Operation, rpc, SorobanDataBuilder, TransactionBuilder, xdr, type Keypair } from '@stellar/stellar-sdk';

export const NETWORK = Networks.TESTNET;
/** Testnet only. RPC_URL picks another testnet RPC provider, for when the public one is slow or down. */
export const RPC_URL = process.env.RPC_URL || 'https://soroban-testnet.stellar.org';
export const server = new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith('http://') });
export const DAY = 17_280; // ledgers
/** For the browser-safe readers in readonly.ts. */
export const net = { server, passphrase: NETWORK };

export async function build(source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData, fee = BASE_FEE) {
  const b = new TransactionBuilder(await server.getAccount(source), { fee, networkPassphrase: NETWORK });
  if (data) b.setSorobanData(data);
  return b.addOperation(op).setTimeout(120).build();
}

export async function simulate(source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const tx = await build(source, op, data);
  return { tx, sim: await server.simulateTransaction(tx) };
}

/**
 * The inclusion fee to bid: what 90% of recent contract transactions paid, capped at 0.01 XLM. At the 100-stroop minimum
 * a transaction is dropped while testnet is in surge pricing. Graded fees are resource fees, which this doesn't touch.
 */
async function inclusionFee() {
  return bid((await server.getFeeStats()).sorobanInclusionFee.p90);
}

/** The network's p90 contract-transaction fee, clamped to the 100-stroop minimum and 0.01 XLM. */
export const bid = (p90: string) => String(Math.min(Math.max(Number(p90), Number(BASE_FEE)), 100_000));

export async function submit(source: Keypair, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const tx = await build(source.publicKey(), op, data, await inclusionFee());
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(source);
  const hash = await send(ready);
  const got = await server.pollTransaction(hash, { attempts: POLL_SECONDS });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction ${hash} ended as ${got.status}`);
  return { hash, returnValue: got.returnValue };
}

/** Transactions time out after 120 s; poll about that long, once a second. */
const POLL_SECONDS = 120;

/** Send, retrying while the network is busy (TRY_AGAIN_LATER). */
async function send(tx: Parameters<typeof server.sendTransaction>[0]) {
  for (let attempt = 1; ; attempt++) {
    const sent = await server.sendTransaction(tx);
    if (sent.status === 'PENDING' || sent.status === 'DUPLICATE') return sent.hash;
    if (sent.status !== 'TRY_AGAIN_LATER' || attempt === 5) throw new Error(`transaction ${sent.hash} was not accepted: ${sent.status}`);
    await new Promise((r) => setTimeout(r, 2_000 * attempt));
  }
}

/** Submit classic operations (trustlines, path payments), signed by every key given. */
export async function submitClassic(source: Keypair, ops: xdr.Operation[], ...cosigners: Keypair[]) {
  const b = new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: BASE_FEE, networkPassphrase: NETWORK });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(120).build();
  tx.sign(source, ...cosigners);
  const hash = await send(tx);
  const got = await server.pollTransaction(hash, { attempts: POLL_SECONDS });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction ${hash} ended as ${got.status}`);
  return hash;
}

/**
 * Extend every entry a payment touches that has less than `days` left. Anyone can pay for this; it needs no
 * authorization from the account. OpenZeppelin's account tops its entries up to 30 days when they fall below 29, at
 * the payer's expense, so a lead well beyond 29 days keeps that rent out of payments while the agent is idle.
 */
export async function keepAlive(payer: Keypair, sim: rpc.Api.SimulateTransactionSuccessResponse, days = 90) {
  const keys = [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];
  const { entries, latestLedger } = await server.getLedgerEntries(...keys);
  const due = dueForKeepAlive(entries, latestLedger, days);
  if (due.length === 0) return undefined;
  const data = new SorobanDataBuilder().setReadOnly(due.map((e) => e.key)).build();
  const { hash } = await submit(payer, Operation.extendFootprintTtl({ extendTo: days * DAY }), data);
  return { hash, entries: due.length };
}

/** The entries with less than `days` left, which keep-alive extends. */
export const dueForKeepAlive = <E extends { liveUntilLedgerSeq?: number | undefined }>(entries: E[], latestLedger: number, days: number) =>
  entries.filter((e) => e.liveUntilLedgerSeq !== undefined && e.liveUntilLedgerSeq - latestLedger < days * DAY);
