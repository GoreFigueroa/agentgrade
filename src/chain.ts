import { BASE_FEE, Networks, Operation, rpc, SorobanDataBuilder, TransactionBuilder, xdr, type Keypair } from '@stellar/stellar-sdk';

export const NETWORK = Networks.TESTNET;
export const server = new rpc.Server('https://soroban-testnet.stellar.org');
export const DAY = 17_280; // ledgers

export async function build(source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const b = new TransactionBuilder(await server.getAccount(source), { fee: BASE_FEE, networkPassphrase: NETWORK });
  if (data) b.setSorobanData(data);
  return b.addOperation(op).setTimeout(120).build();
}

export async function simulate(source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const tx = await build(source, op, data);
  return { tx, sim: await server.simulateTransaction(tx) };
}

export async function submit(source: Keypair, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const { tx, sim } = await simulate(source.publicKey(), op, data);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(source);
  const sent = await server.sendTransaction(ready);
  if (sent.status !== 'PENDING') throw new Error(`transaction ${sent.hash} was not accepted: ${sent.status}`);
  const got = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction ${sent.hash} ended as ${got.status}`);
  return { hash: sent.hash, returnValue: got.returnValue };
}

/** Submit classic operations (trustlines, path payments), signed by every key given. */
export async function submitClassic(source: Keypair, ops: xdr.Operation[], ...cosigners: Keypair[]) {
  const b = new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: BASE_FEE, networkPassphrase: NETWORK });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(120).build();
  tx.sign(source, ...cosigners);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== 'PENDING') throw new Error(`transaction ${sent.hash} was not accepted: ${sent.status}`);
  const got = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction ${sent.hash} ended as ${got.status}`);
  return sent.hash;
}

/**
 * Extend every entry a payment touches that has less than `days` left. Anyone can pay for this; it needs no
 * authorization from the account. OpenZeppelin's account tops its entries up to 30 days when they fall below 29, at
 * the payer's expense, so a lead well beyond 29 days keeps that rent out of payments while the agent is idle.
 */
export async function keepAlive(payer: Keypair, sim: rpc.Api.SimulateTransactionSuccessResponse, days = 90) {
  const keys = [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];
  const { entries, latestLedger } = await server.getLedgerEntries(...keys);
  const due = entries.filter((e) => e.liveUntilLedgerSeq !== undefined && e.liveUntilLedgerSeq - latestLedger < days * DAY);
  if (due.length === 0) return undefined;
  const data = new SorobanDataBuilder().setReadOnly(due.map((e) => e.key)).build();
  const { hash } = await submit(payer, Operation.extendFootprintTtl({ extendTo: days * DAY }), data);
  return { hash, entries: due.length };
}
