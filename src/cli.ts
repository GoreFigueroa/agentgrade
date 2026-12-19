import { mkdirSync, writeFileSync } from 'node:fs';
import { Address, Keypair, Operation, rpc } from '@stellar/stellar-sdk';
import { addAgentRule, addr, externalSigner, i128, struct, u32, vec, type RuleSigner } from './account.ts';
import { DAY, keepAlive, server, submit } from './chain.ts';
import { ensureDeployed, XLM_SAC } from './deploy.ts';
import { grade, read, simulatePayment, type Subject, x402 } from './grade.ts';
import { agentSigner, parseGradeArgs, type RuleView } from './target.ts';
import type { Result } from './judge.ts';

const XLM = 10_000_000n; // stroops
const explorer = (kind: 'tx' | 'contract', id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;
const mark = { pass: '✔', fail: '✖', inconclusive: '?' };

function print(title: string, results: Result[]) {
  console.log(`\n${title}`);
  for (const r of results) console.log(`  ${mark[r.status]} ${r.title.padEnd(40)} ${r.detail}`);
}

/** Create a throwaway agent account on testnet and grade three ways of giving the same agent a token. */
async function fund(...keys: Keypair[]) {
  try {
    await Promise.all(keys.map((k) => server.fundAddress(k.publicKey())));
  } catch (e) {
    throw new Error(`Friendbot could not fund a throwaway testnet account. Testnet may be down; try again later. (${e})`);
  }
}

async function demo() {
  const [payer, owner, agent, payee] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  console.log('Creating a throwaway smart account on testnet...');
  await fund(payer, payee);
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

  // Throwaway testnet key, kept out of git and out of the output, so the account can be graded again by address.
  mkdirSync(new URL('../.agentgrade/', import.meta.url), { recursive: true });
  const keyFile = `.agentgrade/agent-${account}.secret`;
  writeFileSync(new URL(`../${keyFile}`, import.meta.url), agent.secret(), { mode: 0o600 });
  console.log(`\nGrade a rule again by address: ${bare} is no policy, ${stock} OpenZeppelin spending_limit, ${capped} payee-cap.`);
  console.log(`  AGENT_SECRET=$(cat ${keyFile}) npm run grade -- ${account} --rule ${capped} --payee ${payee.publicKey()}`);
}

/** Grade one agent rule of any OpenZeppelin smart account on testnet, by simulation only. */
async function gradeByAddress(args: string[]) {
  const t = parseGradeArgs(args, process.env);
  const payer = Keypair.random(); // pays nothing: it is only the simulation's source account
  await fund(payer);
  const rule: RuleView = await read(payer.publicKey(), t.account, 'get_context_rule', [u32(t.rule)]).catch((e: Error) => {
    // 3000 is ContextRuleNotFound in OpenZeppelin's stellar-accounts.
    throw e.message.includes('Error(Contract, #3000)') ? new Error(`rule: ${t.account} has no context rule ${t.rule}`) : e;
  });
  const { verifier, token } = agentSigner(rule, t.agent, t.token);
  const results = await grade({ agent: { account: t.account, rule: t.rule, verifier, key: t.agent }, token, payee: t.payee, amount: t.amount }, payer);
  print(`Rule ${t.rule} of ${t.account}, paying ${t.payee} with ${token}`, results);
  if (results.some((r) => r.status !== 'pass')) process.exitCode = 1;
}

const usage = `usage:
  npm run demo
  AGENT_SECRET=S... npm run grade -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>]`;

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'demo') await demo();
  else if (command === 'grade') await gradeByAddress(args);
  else throw new Error('unknown command');
} catch (e) {
  console.error(`${e instanceof Error ? e.message : e}\n\n${usage}`);
  process.exitCode = 2;
}
