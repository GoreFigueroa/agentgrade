import { mkdirSync, writeFileSync } from 'node:fs';
import { Address, Asset, Keypair, Networks, Operation, rpc, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { addAgentRule, addr, externalSigner, i128, SimulationError, struct, u32, vec, type RuleSigner } from './account.ts';
import { DAY, keepAlive, net, server, submit, submitClassic } from './chain.ts';
import { ensureDeployed, USDC, XLM_SAC } from './deploy.ts';
import { grade, read, runway, simulatePayment, type Subject, x402 } from './grade.ts';
import { agentSigner, type GradeTarget, parseCheckArgs, parseGradeArgs, type RuleView, UsageError } from './target.ts';
import type { Result } from './judge.ts';
import { parseDemoArgs, Recorder } from './report.ts';
import { checkReadonly, contextRules, gradeReadonly, ruleTarget, ruleTitle, unnamedPayee } from './readonly.ts';
import { asUnnamedPayee, gradeAndFix, gradeFork } from './fork.ts';
import { fixOperations } from './fix.ts';
import { mlDsa44Key } from './pq.ts';
import { NETWORKS } from './browser.ts';
import { randomBytes } from 'node:crypto';

const UNIT = 10_000_000n; // XLM and testnet USDC both have 7 decimals
const explorer = (kind: 'tx' | 'contract', id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;
const mark = { pass: '✔', fail: '✖', inconclusive: '?' };

function print(title: string, results: Result[]) {
  const lines = [`\n${title}`, ...results.map((r) => `  ${mark[r.status]} ${r.title.padEnd(40)} ${r.detail}`)];
  for (const l of lines) console.log(l);
  return lines;
}

async function fund(...keys: Keypair[]) {
  try {
    await Promise.all(keys.map((k) => server.fundAddress(k.publicKey())));
  } catch (e) {
    throw new Error(`Friendbot could not fund a throwaway testnet account. Testnet may be down; try again later. (${e})`);
  }
}

/** Give the payer and payee USDC trustlines, and buy USDC for the payer with Friendbot XLM on the testnet exchange. */
async function buyUsdc(payer: Keypair, payee: Keypair, amount: bigint) {
  const usdc = new Asset(USDC.code, USDC.issuer);
  const units = (n: bigint) => (Number(n) / Number(UNIT)).toFixed(7);
  try {
    await submitClassic(payer, [
      Operation.changeTrust({ asset: usdc }),
      Operation.changeTrust({ asset: usdc, source: payee.publicKey() }),
      Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '1000', destination: payer.publicKey(), destAsset: usdc, destAmount: units(amount), path: [] }),
    ], payee);
  } catch (e) {
    throw new Error(`Could not buy testnet USDC on the testnet exchange, which depends on other people's offers. Run the demo without --usdc. (${e})`);
  }
}

/** Create a throwaway agent account on testnet and grade five ways of giving the same agent a token. */
async function demo(args: string[]) {
  const { usdc, report } = parseDemoArgs(args);
  const [token, symbol] = usdc ? [USDC.sac, 'USDC'] : [XLM_SAC, 'XLM'];
  const rec = new Recorder(symbol);
  const [payer, owner, agent, payee] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  console.log(`Creating a throwaway smart account on testnet, paying in ${symbol}...`);
  await fund(payer, payee);
  if (usdc) await buyUsdc(payer, payee, 10n * UNIT);
  const deployed = await ensureDeployed(payer);
  const verifier = deployed.verifier;
  const created = await submit(payer, Operation.createCustomContract({
    address: new Address(payer.publicKey()),
    wasmHash: Buffer.from(deployed.accountWasmHash, 'hex'),
    constructorArgs: [externalSigner(verifier, owner)],
  }));
  const account = Address.fromScVal(created.returnValue!).toString();
  console.log(`  account ${explorer('contract', account)}`);
  rec.account(account);
  await submit(payer, Operation.invokeContractFunction({
    contract: token, function: 'transfer', args: [addr(payer.publicKey()), addr(account), i128(10n * UNIT)],
  }));

  const ownerSigner: RuleSigner = { account, rule: 0, verifier, key: owner };
  const rule = { token, agent, verifier, validDays: 30 };
  const bare = await addAgentRule(ownerSigner, payer, { ...rule, name: 'no policy', policies: [] });
  const capped = await addAgentRule(ownerSigner, payer, { ...rule, name: 'payee-cap', policies: [[deployed.payeeCap, struct({
    payees: vec([addr(payee.publicKey())]), per_payment: i128(UNIT / 2n), per_window: i128(2n * UNIT), window_ledgers: u32(DAY), signers_required: u32(0),
  })]] });
  const limit = struct({ spending_limit: i128(2n * UNIT), period_ledgers: u32(DAY) });
  const allow = struct({ recipients: vec([addr(payee.publicKey())]) });
  const stock = await addAgentRule(ownerSigner, payer, { ...rule, name: 'OZ spending_limit', policies: [[deployed.ozSpendingLimit, limit]] });
  const guard = await addAgentRule(ownerSigner, payer, { ...rule, name: 'OZ recipient_guard', policies: [[deployed.ozRecipientGuard, allow]] });
  const both = await addAgentRule(ownerSigner, payer, { ...rule, name: 'OZ guard + limit', policies: [
    [deployed.ozRecipientGuard, allow], [deployed.ozSpendingLimit, limit],
  ] });

  const subject = (id: number): Subject => ({ agent: { account, rule: id, verifier, key: agent }, token, payee: payee.publicKey(), amount: UNIT / 10n });

  const rules = [
    ['Token rule without a policy', bare],
    ["The same rule with OpenZeppelin's stock spending_limit (stellar-accounts 0.8.0)", stock],
    ["The same rule with OpenZeppelin's recipient_guard (stellar-contracts v0.9.0-rc.1)", guard],
    ["The same rule with OpenZeppelin's recipient_guard and spending_limit together", both],
    ['The same rule with the payee-cap policy', capped],
  ] as const;
  for (const [title, id] of rules) {
    const results = await grade(subject(id), payer);
    print(`New account: ${title}`, results);
    rec.section('new', title, results);
  }

  for (const [, id] of rules) {
    const sim = await simulatePayment(subject(id), payer.publicKey());
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    const kept = await keepAlive(payer, sim);
    if (kept) {
      console.log(`\nkeepAlive extended ${kept.entries} entries: ${explorer('tx', kept.hash)}`);
      rec.keptAlive(kept.hash, kept.entries);
    }
  }

  let final: Result[] = [];
  for (const [title, id] of rules) {
    final = await grade(subject(id), payer);
    print(`After keepAlive: ${title}`, final);
    rec.section('after', title, final);
  }
  if (final.some((r) => r.status !== 'pass')) process.exitCode = 1;
  else {
    const paid = await (await x402(subject(capped), payer)).settle();
    if (!paid.success) throw new Error(`x402 settlement failed: ${paid.errorReason}`);
    console.log(`\nPaid 0.1 ${symbol} through x402: ${explorer('tx', paid.transaction)}`);
    rec.paid(paid.transaction);
    const next = await grade(subject(capped), payer);
    print('payee-cap on the next payment', next);
    rec.section('next', 'The same rule with the payee-cap policy', next);
  }

  // Throwaway testnet key, kept out of git and out of the output, so the account can be graded again by address.
  mkdirSync(new URL('../.agentgrade/', import.meta.url), { recursive: true });
  const keyFile = `.agentgrade/agent-${account}.secret`;
  writeFileSync(new URL(`../${keyFile}`, import.meta.url), agent.secret(), { mode: 0o600 });
  if (report) {
    const { GITHUB_SERVER_URL: host, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env;
    writeFileSync(report, `${JSON.stringify(rec.report(host && repo && run ? `${host}/${repo}/actions/runs/${run}` : null), null, 1)}\n`);
    console.log(`\nWrote the run to ${report}`);
  }
  const target = `${account} --rule ${capped} --payee ${payee.publicKey()}`;
  console.log(`\nThe clock is running. These payments are rent-free for 60 idle days. From day 61 every payment pays rent again,`);
  console.log(`and after about two months idle (day 62–65, depending on testnet's rent price) the fee passes x402's ceiling (contracts/agent-account/src/test.rs).`);
  console.log(`\nGrade a rule again by address (${bare} no policy, ${stock} OZ spending_limit, ${guard} OZ recipient_guard, ${both} both, ${capped} payee-cap); add`);
  console.log(`--min-runway 14 to fail two weeks before rent starts:`);
  console.log(`  AGENT_SECRET=$(cat ${keyFile}) npm run grade -- ${target}`);
  console.log(`Reset the clock (anyone can pay for this; the key only signs a simulation):`);
  console.log(`  AGENT_SECRET=$(cat ${keyFile}) npm run keep-alive -- ${target}`);
}

/**
 * The same agent, twice: one rule signed by an Ed25519 key, one by a post-quantum ML-DSA-44 key (contracts/ml-dsa-verifier),
 * both capped by payee-cap on one throwaway account. Grades both, keeps them alive, grades again, then pays through
 * x402 with the post-quantum key.
 */
async function pqDemo() {
  const [payer, owner, edAgent, payee] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  const pqAgent = mlDsa44Key(randomBytes(32));
  console.log('Creating a throwaway smart account on testnet with an Ed25519 agent and a post-quantum (ML-DSA-44) agent...');
  await fund(payer, payee);
  const deployed = await ensureDeployed(payer);
  const created = await submit(payer, Operation.createCustomContract({
    address: new Address(payer.publicKey()),
    wasmHash: Buffer.from(deployed.accountWasmHash, 'hex'),
    constructorArgs: [externalSigner(deployed.verifier, owner)],
  }));
  const account = Address.fromScVal(created.returnValue!).toString();
  console.log(`  account ${explorer('contract', account)}`);
  console.log(`  ML-DSA-44 verifier ${explorer('contract', deployed.mlDsaVerifier)}`);
  await submit(payer, Operation.invokeContractFunction({
    contract: XLM_SAC, function: 'transfer', args: [addr(payer.publicKey()), addr(account), i128(10n * UNIT)],
  }));
  const ownerSigner: RuleSigner = { account, rule: 0, verifier: deployed.verifier, key: owner };
  const cap = struct({ payees: vec([addr(payee.publicKey())]), per_payment: i128(UNIT / 2n), per_window: i128(2n * UNIT), window_ledgers: u32(DAY), signers_required: u32(0) });
  const agents = [
    { title: 'Ed25519 agent, payee-cap', key: edAgent, verifier: deployed.verifier },
    { title: 'ML-DSA-44 agent (post-quantum), payee-cap', key: pqAgent, verifier: deployed.mlDsaVerifier },
  ];
  const subjects: Subject[] = [];
  for (const a of agents) {
    const rule = await addAgentRule(ownerSigner, payer, { name: a.key === edAgent ? 'ed25519' : 'ml-dsa-44', token: XLM_SAC, agent: a.key, verifier: a.verifier, validDays: 30, policies: [[deployed.payeeCap, cap]] });
    subjects.push({ agent: { account, rule, verifier: a.verifier, key: a.key }, token: XLM_SAC, payee: payee.publicKey(), amount: UNIT / 10n });
  }
  for (const [i, s] of subjects.entries()) print(`New account: ${agents[i]!.title}`, await grade(s, payer));
  for (const s of subjects) {
    const sim = await simulatePayment(s, payer.publicKey());
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    const kept = await keepAlive(payer, sim);
    if (kept) console.log(`\nkeepAlive extended ${kept.entries} entries: ${explorer('tx', kept.hash)}`);
  }
  const fees: number[] = [];
  let final: Result[] = [];
  for (const [i, s] of subjects.entries()) {
    final = await grade(s, payer);
    print(`After keepAlive: ${agents[i]!.title}`, final);
    if (final.some((r) => r.status !== 'pass')) process.exitCode = 1;
    const sim = await simulatePayment(s, payer.publicKey());
    if (rpc.Api.isSimulationSuccess(sim)) fees.push(Number(sim.minResourceFee));
  }
  const [ed, pq] = fees;
  if (ed && pq) console.log(`\nThe post-quantum signature (1,312-byte key + 2,420-byte signature) costs ${pq - ed} stroops more per payment: ${ed} → ${pq} (+${Math.round((pq / ed - 1) * 100)}%), of x402's 50,000.`);
  if (!process.exitCode) {
    const paid = await (await x402(subjects[1]!, payer)).settle();
    if (!paid.success) throw new Error(`x402 settlement failed: ${paid.errorReason}`);
    console.log(`Paid 0.1 XLM through x402, signed with the ML-DSA-44 key: ${explorer('tx', paid.transaction)}`);
  }
  mkdirSync(new URL('../.agentgrade/', import.meta.url), { recursive: true });
  const keyFile = `.agentgrade/agent-${account}.mldsa44`;
  writeFileSync(new URL(`../${keyFile}`, import.meta.url), `mldsa44:${Buffer.from(pqAgent.seed).toString('hex')}`, { mode: 0o600 });
  console.log(`\nGrade the post-quantum rule again by address:`);
  console.log(`  AGENT_SECRET=$(cat ${keyFile}) npm run grade -- ${account} --rule ${subjects[1]!.agent.rule} --payee ${payee.publicKey()}`);
}

/** keep-alive on a rule whose payment fails: a failed check (exit 1), not bad input or a network error. */
class PaymentFails extends Error {}

/** The agent's rule on a live account, as a Subject, with a throwaway funded testnet key as the transaction source. */
async function subjectOf(t: GradeTarget) {
  const payer = Keypair.random();
  await fund(payer);
  const rule: RuleView = await read(payer.publicKey(), t.account, 'get_context_rule', [u32(t.rule)]).catch((e: Error) => {
    // 3000 is ContextRuleNotFound in OpenZeppelin's stellar-accounts.
    throw e.message.includes('Error(Contract, #3000)') ? new UsageError(`rule: ${t.account} has no context rule ${t.rule}`) : e;
  });
  if (!t.agent) throw new UsageError('this needs the agent key: set AGENT_SECRET');
  const { verifier, token } = agentSigner(rule, t.agent, t.token);
  const subject: Subject = { agent: { account: t.account, rule: t.rule, verifier, key: t.agent }, token, payee: t.payee, amount: t.amount };
  return { subject, payer };
}

/** Grade one agent rule of any OpenZeppelin smart account on testnet, by simulation only. */
async function gradeByAddress(args: string[]) {
  const t = parseGradeArgs(args, process.env);
  if (t.readonly) {
    const payer = Keypair.random();
    await fund(payer); // the simulations' source; it pays nothing
    const results = t.fork ? await gradeFork(t, payer.publicKey()) : await gradeReadonly(t, payer.publicKey(), net);
    print(`Rule ${t.rule} of ${t.account}, ${t.fork ? 'on a fork of testnet with throwaway keys' : "read without the agent's key"}`, results);
    if (results.some((r) => r.status === 'fail')) process.exitCode = 1;
    return;
  }
  const { subject, payer } = await subjectOf(t); // the payer pays nothing here: it is only the simulation's source
  const results = await grade(subject, payer, t.minRunwayDays);
  print(`Rule ${t.rule} of ${t.account}, paying ${t.payee} with ${subject.token}`, results);
  if (results.some((r) => r.status !== 'pass')) process.exitCode = 1;
}

/**
 * Pay the rent of every entry the agent's payment touches 90 days ahead, so idle payments stay rent-free for 60 days.
 * The agent key only signs a simulation, to learn which entries the payment touches; the extension itself needs no
 * authorization from the account, and a throwaway testnet key pays for it.
 */
async function keepAliveByAddress(args: string[]) {
  const t = parseGradeArgs(args, process.env);
  const { subject, payer } = await subjectOf(t);
  const touched = async () => {
    const sim = await simulatePayment(subject, payer.publicKey()).catch((e: unknown) => {
      if (e instanceof SimulationError) return { error: e.message } as rpc.Api.SimulateTransactionErrorResponse;
      throw e;
    });
    if (rpc.Api.isSimulationError(sim)) throw new PaymentFails(`the agent's payment fails, so there is nothing to keep alive: ${sim.error.split('\n')[0]}`);
    return sim;
  };
  const kept = await keepAlive(payer, await touched());
  console.log(kept ? `keepAlive extended ${kept.entries} entries: ${explorer('tx', kept.hash)}` : 'Every entry already has 90 days or more.');
  const days = await runway(await touched());
  if (days !== null) console.log(`Payments stay rent-free for ${days} idle days. Run keep-alive again before then.`);
}

/**
 * Grade every rule of one account without its keys, as the census does: each rule after the account's first (the
 * owner's), paying 1 unit to an address no rule names unless --payee is given. Saves the output under .agentgrade/.
 */
async function checkAccount(args: string[]) {
  const c = parseCheckArgs(args);
  const payer = Keypair.random();
  const source = payer.publicKey(); // the simulations' source; it pays nothing, and on the fork stands in for an address no rule names
  const payee = c.payee ?? (c.fork ? source : unnamedPayee());
  // Testnet first; an account only on mainnet gets the read-only check (as on the page), since the fork is testnet-only.
  let on = { net, name: 'testnet' };
  const listed = await contextRules(net, c.account, source).catch(async (e: unknown) => {
    if (!(e instanceof UsageError)) throw e;
    const m = NETWORKS.find((n) => n.name === 'mainnet')!;
    on = { net: { server: new rpc.Server(m.url), passphrase: m.passphrase }, name: 'mainnet' };
    const got = await contextRules(on.net, c.account, source).catch((e2: unknown) => {
      throw e2 instanceof UsageError ? new UsageError(`account: ${c.account} is not a live OpenZeppelin smart account on testnet or mainnet`) : e2;
    });
    if (c.fork) throw new UsageError(`account: ${c.account} is on mainnet, and --fork forks testnet only. Run without --fork for the read-only check, which reads mainnet.`);
    return got;
  });
  if (on.name === 'testnet') await fund(payer);
  const { count, rules } = listed;
  const out = [`agentgrade check, ${new Date().toISOString()}, Stellar ${on.name}, ${c.fork ? 'on a fork with throwaway keys' : "read without the agents' keys"}`,
    `account ${c.account}: ${count} context rules; payee ${payee}${c.payee ? '' : ' (an address no rule names)'}`];
  console.log(out.join('\n'));
  let failed = false;
  let notGraded = 0;
  const say = (line: string) => { console.log(line); out.push(line); };
  const report = (title: string, results: Result[]) => {
    out.push(...print(title, results));
    if (results.some((r) => r.detail.startsWith('the fork did not run'))) notGraded++;
    else if (results.some((r) => r.status === 'fail')) failed = true;
  };
  const skipFirst = (id: number) => say(`\nRule ${id}: the account's first rule, usually the owner's; not graded (as in the census)`);
  const notGradedLine = (title: string, message: string) => { say(`\n${title}\n  ? not graded: ${message}`); notGraded++; };
  if (!c.fork) {
    // The same generator site/agentgrade.js runs in the browser.
    for await (const g of checkReadonly(on.net, c.account, rules, payee, source)) {
      if ('first' in g) skipFirst(g.id);
      else if ('error' in g) notGradedLine(g.title, g.error);
      else report(g.title, g.results);
    }
  } else {
    for (const [i, { id, rule }] of rules.entries()) {
      if (i === 0) { skipFirst(id); continue; }
      const t = ruleTarget(net, c.account, id, rule, payee, { amount: c.fix ? 1_000_000n : 1n, fork: true });
      const title = ruleTitle(id, rule);
      try {
        if (c.fix) {
          out.push(...await fixRule(t, title, source, c.source));
          continue;
        }
        report(title, c.payee ? await gradeFork(t, source) : asUnnamedPayee(await gradeFork(t, source)));
      } catch (e) {
        notGradedLine(title, (e instanceof Error ? e.message : String(e)).split('\n')[0]!);
      }
    }
  }
  mkdirSync(new URL('../.agentgrade/', import.meta.url), { recursive: true });
  const file = `.agentgrade/check-${c.account}-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}.txt`;
  if (notGraded) out.push(`\n${notGraded} rule(s) not graded: this is not a full grade (exit 3).`);
  writeFileSync(new URL(`../${file}`, import.meta.url), out.join('\n') + '\n');
  if (notGraded) console.log(out.at(-1));
  console.log(`\nSaved: ${file}`);
  // A rule the run couldn't grade is not a pass: 3, as for any run that stopped short; else 1 when a check failed.
  process.exitCode = notGraded ? 3 : failed ? 1 : process.exitCode;
}

/**
 * Grade one rule on the fork, propose the smallest fix, prove it on a fresh fork, and print it as a diff and as the
 * owner's unsigned operations (and unsigned transactions with --source). Never signs or submits anything.
 */
async function fixRule(t: GradeTarget, title: string, source: string, feeSource: string | undefined) {
  const out: string[] = [];
  const say = (...ls: string[]) => { for (const l of ls) console.log(l); out.push(...ls); };
  const { results, fix } = await gradeAndFix(t, source);
  out.push(...print(`${title}, as it is`, results));
  if (results.some((r) => r.status === 'fail')) process.exitCode = 1;
  if (!fix) {
    const pays = results.find((r) => r.id === 'pays-payee')?.status === 'pass';
    say(results.every((r) => r.status === 'pass') ? '  Nothing to fix.'
      : !pays ? "  No fix proposed: the owner's rule doesn't allow paying --payee, and a fix never widens what the owner allowed."
        : '  No fix proposed for what fails here (the rent clock is reset by keep-alive, not by a rule change).');
    return out;
  }
  const ids = new Map<string, number>();
  for (const p of fix.spec.remove) ids.set(p, Number(await read(source, t.account, 'get_policy_id', [addr(p)])));
  const ops = fixOperations(t.account, t.rule, fix.spec, ids, (await server.getLatestLedger()).sequence);
  const txs: string[] = [];
  if (feeSource) {
    const acct = await server.getAccount(feeSource);
    for (const op of ops) txs.push(new TransactionBuilder(acct, { fee: '100', networkPassphrase: Networks.TESTNET }).addOperation(xdr.Operation.fromXDR(op, 'base64')).setTimeout(0).build().toXDR());
  }
  say('\n  Proposed fix (the owner reviews and signs it; agentgrade never signs or submits):', ...fix.diff.map((d) => `    ${d}`));
  out.push(...print(`${title}, after the fix, on a fork`, fix.after));
  say(feeSource ? "\n  The owner's transactions, unsigned and not yet simulated (simulate, sign with the owner's key, submit):"
    : "\n  The owner's calls, unsigned InvokeHostFunction operations (--source G… wraps them in unsigned transactions):", ...(txs.length ? txs : ops).map((x) => `    ${x}`));
  mkdirSync(new URL('../.agentgrade/', import.meta.url), { recursive: true });
  const file = `.agentgrade/fix-${t.account}-rule${t.rule}.json`;
  writeFileSync(new URL(`../${file}`, import.meta.url), JSON.stringify({ account: t.account, rule: t.rule, payee: t.payee, before: results, fix: fix.spec, diff: fix.diff, after: fix.after, afterRun: fix.run, operations: ops, transactions: txs }, null, 2) + '\n');
  say(`  Saved: ${file}`);
  return out;
}

const usage = `usage:
  npm run check -- <account C...> [--payee <address>] [--fork]   (every rule, no keys, testnet or mainnet; --fork runs all eight checks on testnet, needs Rust)
  npm run check -- <account C...> --payee <address> --fix [--source <G...>]   (propose the smallest fix per rule, prove it on the fork; never signs)
  npm run demo [-- --usdc] [--report <file.json>]
  npm run pq   (an Ed25519 agent and a post-quantum ML-DSA-44 agent, graded side by side)
  AGENT_SECRET=S...|mldsa44:<seed hex> npm run grade -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>] [--min-runway <days>]
  npm run grade -- <account C...> --rule <id> --payee <address> --fork [--token <C...>] [--amount <n>] [--min-runway <days>]   (no key, all eight checks; needs Rust)
  npm run grade -- <account C...> --rule <id> --payee <address> --readonly [--min-runway <days>]   (no key: rent clock, expiry, policies)
  AGENT_SECRET=S... npm run keep-alive -- <account C...> --rule <id> --payee <address> [--token <C...>] [--amount <n>]
exit codes: 0 every check passed, 1 a check failed, 2 bad input, 3 the run stopped on an error (not a grade)`;

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'demo') await demo(args);
  else if (command === 'pq') await pqDemo();
  else if (command === 'grade') await gradeByAddress(args);
  else if (command === 'check') await checkAccount(args);
  else if (command === 'keep-alive') await keepAliveByAddress(args);
  else throw new UsageError(`unknown command: ${command ?? '(none)'}`);
} catch (e) {
  if (e instanceof PaymentFails) {
    console.error(e.message);
    process.exitCode = 1;
  } else if (e instanceof UsageError) {
    console.error(`${e.message}\n\n${usage}`);
    process.exitCode = 2;
  } else {
    console.error(`${e instanceof Error ? e.message : JSON.stringify(e)}\n\nThis is not a grade: the run stopped on an error (testnet, the RPC, or a bug). Try again, or set RPC_URL to another testnet RPC.`);
    process.exitCode = 3;
  }
}
