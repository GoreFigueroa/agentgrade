import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { agentSigner, parseCheckArgs, parseGradeArgs, UsageError } from '../src/target.ts';

const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const token = StrKey.encodeContract(Buffer.alloc(32, 2));
const verifier = StrKey.encodeContract(Buffer.alloc(32, 3));
const agent = Keypair.random();
const payee = Keypair.random().publicKey();
const env = { AGENT_SECRET: agent.secret() };

test('parses an account, a rule and a payee, with the agent key from the environment', () => {
  const t = parseGradeArgs([account, '--rule', '3', '--payee', payee], env);
  assert.equal(t.account, account);
  assert.equal(t.rule, 3);
  assert.equal(t.payee, payee);
  assert.deepEqual(t.agent?.rawPublicKey(), agent.rawPublicKey());
  assert.equal(t.amount, 1_000_000n);
  assert.equal(t.token, undefined);
  assert.equal(t.minRunwayDays, 7);
});

test('takes --min-runway in whole days', () => {
  assert.equal(parseGradeArgs([account, '--rule', '3', '--payee', payee, '--min-runway', '30'], env).minRunwayDays, 30);
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee, '--min-runway', '-1'], env), /min-runway/);
});

test('refuses a rule id that is not a u32', () => {
  assert.throws(() => parseGradeArgs([account, '--rule', '4294967296', '--payee', payee], env), /rule/);
  assert.equal(parseGradeArgs([account, '--rule', '4294967295', '--payee', payee], env).rule, 4294967295);
});

test('input errors are UsageErrors, so the CLI can tell them from network failures', () => {
  assert.throws(() => parseGradeArgs([account, '--rule', 'x', '--payee', payee], env), UsageError);
});

test('takes an optional token and amount', () => {
  const t = parseGradeArgs([account, '--rule', '0', '--payee', payee, '--token', token, '--amount', '25'], env);
  assert.equal(t.token, token);
  assert.equal(t.amount, 25n);
});

test('refuses to run without the agent key, and says where it goes', () => {
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee], {}), /AGENT_SECRET/);
});

test('refuses an agent key passed as a flag, which would land in shell history', () => {
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee, '--secret', agent.secret()], env));
});

test('refuses malformed input with a message naming the field', () => {
  assert.throws(() => parseGradeArgs([payee, '--rule', '3', '--payee', payee], env), /account/);
  assert.throws(() => parseGradeArgs([account, '--rule', 'x', '--payee', payee], env), /rule/);
  assert.throws(() => parseGradeArgs([account, '--rule', '3'], env), /payee/);
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', 'nope'], env), /payee/);
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee, '--amount', '-1'], env), /amount/);
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee], { AGENT_SECRET: 'S123' }), /AGENT_SECRET/);
});

const rule = (signers: unknown[][]) => ({ context_type: ['CallContract', token], signers, valid_until: 100 });
const external = (k: Keypair) => ['External', verifier, k.rawPublicKey()];

test("finds the agent's verifier and the rule's token", () => {
  assert.deepEqual(agentSigner(rule([external(Keypair.random()), external(agent)]), agent), { verifier, token });
});

test("refuses a rule that doesn't list the agent's key", () => {
  assert.throws(() => agentSigner(rule([external(Keypair.random())]), agent), /not a signer/);
});

test('refuses a rule that is not scoped to one contract, unless a token is given', () => {
  const any = { ...rule([external(agent)]), context_type: ['Default'] };
  assert.throws(() => agentSigner(any, agent), /--token/);
  assert.deepEqual(agentSigner(any, agent, token), { verifier, token });
});

test('takes a post-quantum ML-DSA-44 key as mldsa44:<seed hex>', () => {
  const seed = 'ab'.repeat(32);
  const t = parseGradeArgs([account, '--rule', '3', '--payee', payee], { AGENT_SECRET: `mldsa44:${seed}` });
  assert.equal(t.agent?.rawPublicKey().length, 32); // the commitment the account stores, not the 1,312-byte key
  assert.throws(() => parseGradeArgs([account, '--rule', '3', '--payee', payee], { AGENT_SECRET: 'mldsa44:abcd' }), UsageError);
});

test('check takes one account, and optionally a payee and --fork', () => {
  assert.deepEqual(parseCheckArgs([account]), { account, payee: undefined, fork: false, fix: false, source: undefined });
  assert.deepEqual(parseCheckArgs([account, '--payee', payee, '--fork']), { account, payee, fork: true, fix: false, source: undefined });
  assert.deepEqual(parseCheckArgs([account, '--payee', payee, '--fix']), { account, payee, fork: true, fix: true, source: undefined });
  assert.throws(() => parseCheckArgs([account, '--fix']), UsageError); // a fix needs the intended payee
  assert.throws(() => parseCheckArgs([account, '--payee', payee, '--source', payee]), UsageError); // --source only with --fix
  assert.throws(() => parseCheckArgs([]), UsageError);
  assert.throws(() => parseCheckArgs([payee]), UsageError);
  assert.throws(() => parseCheckArgs([account, '--payee', 'nope']), UsageError);
  assert.throws(() => parseCheckArgs([account, '--rule', '1']), UsageError);
});
