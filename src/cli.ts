import { Address, Keypair, Operation, rpc } from '@stellar/stellar-sdk';
import { addAgentRule, addr, externalSigner, i128, struct, u32, vec, type RuleSigner } from './account.ts';
import { DAY, keepAlive, server, submit } from './chain.ts';
import { ensureDeployed, XLM_SAC } from './deploy.ts';
import { grade, simulatePayment, type Subject, x402 } from './grade.ts';
import type { Result } from './judge.ts';

const XLM = 10_000_000n; // stroops
const explorer = (kind: 'tx' | 'contract', id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;
const mark = { pass: '✔', fail: '✖', inconclusive: '?' };

function print(title: string, results: Result[]) {
  console.log(`\n${title}`);
  for (const r of results) console.log(`  ${mark[r.status]} ${r.title.padEnd(40)} ${r.detail}`);
}

/** Create a throwaway agent account on testnet and grade three ways of giving the same agent a token. */
async function demo() {
  const [payer, owner, agent, payee] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  console.log('Creating a throwaway smart account on testnet...');
  try {
    await Promise.all([payer, payee].map((k) => server.fundAddress(k.publicKey())));
  } catch (e) {
    throw new Error(`Friendbot could not fund the throwaway accounts. Testnet may be down; try again later. (${e})`);
  }
  const deployed = await ensureDeployed(payer);
  const verifier = deployed.verifier;
  const created = await submit(payer, Operation.createCustomContract({
    address: new Address(payer.publicKey()),
    wasmHash: Buffer.from(deployed.accountWasmHash, 'hex'),
    constructorArgs: [externalSigner(verifier, owner)],
  }));
  const account = Address.fromScVal(created.returnValue!).toString();
  console.log(`  account ${explorer('contract', account)}`);
  await submit(payer, Operation.invokeContractFunction({
    contract: XLM_SAC, function: 'transfer', args: [addr(payer.publicKey()), addr(account), i128(10n * XLM)],
  }));

  const ownerSigner: RuleSigner = { account, rule: 0, verifier, key: owner };
  const rule = { token: XLM_SAC, agent, verifier, validDays: 30 };
  const bare = await addAgentRule(ownerSigner, payer, { ...rule, name: 'no policy', policies: [] });
  const capped = await addAgentRule(ownerSigner, payer, { ...rule, name: 'payee-cap', policies: [[deployed.payeeCap, struct({
    payees: vec([addr(payee.publicKey())]), per_payment: i128(XLM / 2n), per_window: i128(2n * XLM), window_ledgers: u32(DAY),
  })]] });
  const stock = await addAgentRule(ownerSigner, payer, { ...rule, name: 'OZ spending_limit', policies: [[deployed.ozSpendingLimit, struct({
    spending_limit: i128(2n * XLM), period_ledgers: u32(DAY),
  })]] });

  const subject = (id: number): Subject => ({ agent: { account, rule: id, verifier, key: agent }, token: XLM_SAC, payee: payee.publicKey(), amount: XLM / 10n });

  const rules = [
    ['Token rule without a policy', bare],
    ["The same rule with OpenZeppelin's stock spending_limit (stellar-accounts 0.8.0)", stock],
    ['The same rule with the payee-cap policy', capped],
  ] as const;
  for (const [title, id] of rules) print(`New account: ${title}`, await grade(subject(id), payer));

  for (const [, id] of rules) {
    const sim = await simulatePayment(subject(id), payer.publicKey());
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    const kept = await keepAlive(payer, sim);
    if (kept) console.log(`\nkeepAlive extended ${kept.entries} entries: ${explorer('tx', kept.hash)}`);
  }

  let final: Result[] = [];
  for (const [title, id] of rules) print(`After keepAlive: ${title}`, (final = await grade(subject(id), payer)));
  if (final.some((r) => r.status !== 'pass')) process.exitCode = 1;
  else {
    const paid = await (await x402(subject(capped), payer)).settle();
    if (!paid.success) throw new Error(`x402 settlement failed: ${paid.errorReason}`);
    console.log(`\nPaid 0.1 XLM through x402: ${explorer('tx', paid.transaction)}`);
    print('payee-cap on the next payment', await grade(subject(capped), payer));
  }
}

if (process.argv[2] === 'demo') await demo();
else {
  console.error('usage: npm run demo');
  process.exitCode = 2;
}
