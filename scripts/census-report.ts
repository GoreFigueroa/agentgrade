/**
 * Write report/STATE_OF_AGENT_WALLETS.md from report/census.json and report/census-codes.json, so every number in it
 * comes from the last `npm run census`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ci } from '../src/stats.ts';

const REPORT = new URL('../report/', import.meta.url).pathname;
const { summary: s, fork } = JSON.parse(readFileSync(`${REPORT}census.json`, 'utf8'));
const codes = JSON.parse(readFileSync(`${REPORT}census-codes.json`, 'utf8'));
const n = (x: number) => x.toLocaleString('en-US');
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
/** A sampled share with its 95% Wilson interval. */
const est = (a: number, b: number) => `${pct(a, b)}, 95% CI ${ci(a, b)}`;
const sum = (o: Record<string, number>, test: (k: string) => boolean) => Object.entries(o).filter(([k]) => test(k)).reduce((t, [, v]) => t + v, 0);
const link = (file: string, text: string) => `[${text}](${file})`;
const data = (text: string) => link('census.json', text);
const date = s.ranAt.slice(0, 10);

const a = s.accounts, r = s.rules, f = s.fork;
const single = a.rulesPerAccount['1'] ?? 0;
const top5 = codes.wasmHashes.slice(0, 5).reduce((t: number, c: { contracts: number }) => t + c.contracts, 0);
const sig = r.signers as Record<string, number>, pol = r.policies as Record<string, number>;
const withPolicy = Object.values(pol).reduce((t, v) => t + v, 0);
const D = f.Default, T = f.CallContract;
const tokenPaid = T.paysAnAddressNoRuleNames;
const ex = (list: string[]) => list.map((e) => { const [acct, , id] = e.split(' '); return `[\`${acct!.slice(0, 8)}…\` rule ${id}](https://stellar.expert/explorer/testnet/contract/${acct})`; }).join(', ');
const policyEvents = fork.filter((g: any) => g.context !== 'Default' && g.run.payment?.ok && g.run.payment.events.some((e: { topic: string }) => e.topic !== 'transfer'))
  .flatMap((g: any) => g.run.payment.events.filter((e: { topic: string }) => e.topic !== 'transfer').map((e: { topic: string }) => e.topic));
const topics = Object.entries(policyEvents.reduce((m: Record<string, number>, t: string) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {}) as Record<string, number>).sort((x, y) => y[1] - x[1]);

// Earlier samples, kept as history (report/census-history.json): each was graded at its own ledger, so they are not pooled.
const hist = existsSync(`${REPORT}census-history.json`) ? JSON.parse(readFileSync(`${REPORT}census-history.json`, 'utf8')) as { ranAt: string; ledger: number; sampled: number; CallContract: { ran: number; paysAnAddressNoRuleNames: number; sendsWholeBalance: number; nonTransferEvents: number } }[] : [];
const history = hist.map((h) => { const t = h.CallContract; return `\n- Earlier run, ${h.ranAt.slice(0, 10)} (ledger ${n(h.ledger)}, ${n(h.sampled)} rules sampled, the same seed): of ${n(t.ran)} token-scoped rules, one key paid an
  address no rule names on ${n(t.paysAnAddressNoRuleNames)} (${est(t.paysAnAddressNoRuleNames, t.ran)}) and sent the whole balance on ${n(t.sendsWholeBalance)}
  (${est(t.sendsWholeBalance, t.ran)}); ${n(t.nonTransferEvents)} of the ${n(t.paysAnAddressNoRuleNames)} that paid emitted a policy event. It is kept as history,
  not pooled with this run: the same seeded shuffle puts many of the same rules first, re-graded here at a later ledger, so pooling would count them twice.
  ${link('census-history.json', 'census-history.json')}`; }).join('');
const md = `# State of agent wallets on Stellar testnet

_${date}, testnet ledger ${n(s.ledger)}. Every number below comes from one run of \`npm run census\` and links to the data
or the log it comes from: ${link('census.json', 'census.json')} (summary and every fork run), ${link('census-rules.csv', 'census-rules.csv')}
(one row per rule), ${link('census-accounts.csv', 'census-accounts.csv')} (every account found), ${link('census-codes.json', 'census-codes.json')}
(every account code), and the logs ${link('census-discover.log', 'census-discover.log')} and ${link('census-grade.log', 'census-grade.log')}.
Testnet addresses only. This project's own ${n(a.own)} accounts are left out of every count after "found"._

## Headline

- **${n(a.found)} OpenZeppelin smart accounts exist on testnet, and ${pct(a.archived, a.found)} of them are archived**
  (${n(a.archived)}): their next transaction must restore them first. ${data(`accounts.found, accounts.archived`)}
- **Most extra keys never expire.** ${n(a.withRules - single)} live accounts (${pct(a.withRules - single, a.withRules)}) have a rule besides
  their first. Of those ${n(r.extra)} extra rules, ${pct(r.extraNeverExpires, r.extra)} never expire, ${pct(r.extraNoPolicy, r.extra)} have no policy,
  and ${n(r.extraNoPolicyNeverExpires)} have neither. ${data('rules')}
- **Graded without a key, on a fork, a seeded random sample (not every wallet):** of ${n(T.ran)} sampled rules scoped to one Stellar
  Asset Contract, a single throwaway key could pay an address no rule names in ${n(tokenPaid)} (${est(tokenPaid, T.ran)}) and send the
  whole balance in ${n(T.sendsWholeBalance)} (${est(T.sendsWholeBalance, T.ran)}). Of the ${n(tokenPaid)} that paid, ${n(T.nonTransferEvents)}
  (${est(T.nonTransferEvents, tokenPaid)}) emitted a policy event, which the x402 facilitator refuses at any fee. ${data('fork.CallContract')}
- **On ${pct(r.ruleEntry.topUpDue + r.ruleEntry.archived, r.total)} of rules, the next payment pays rent or must restore first:** ${pct(r.ruleEntry.topUpDue, r.total)} of rules' storage entries are
  under OpenZeppelin's 29-day top-up threshold, so the next payment through them pays rent, and ${pct(r.ruleEntry.archived, r.total)} are archived.
  ${data('rules.ruleEntry')}

## How the accounts were found

Each team compiles its own account with OpenZeppelin's \`stellar-accounts\` library, so there is no single wasm hash.
\`scripts/census-discover.ts\` reads every live and hot-archive bucket of the testnet history archive at checkpoint ledger
${n(codes.archiveLedger)}, and counts a code as an OpenZeppelin smart account when its wasm exports \`__check_auth\` and either
exports \`get_context_rule\` or carries the library's \`context_rule_added\` event name. It then adds contracts that emitted
\`context_rule_added\` in the RPC's 7-day window since the checkpoint.

- ${n(a.found)} accounts on ${n(codes.wasmHashes.length)} distinct account codes; the 5 most common codes hold ${n(top5)} (${pct(top5, a.found)}).
  ${link('census-codes.json', 'census-codes.json')}, ${link('census-discover.log', 'log')}
- What could be missed: an account whose code neither exports \`get_context_rule\` nor carries the event name.

## Accounts

| | Accounts | |
|---|---|---|
| Found | ${n(a.found)} | ${link('census-accounts.csv', 'list')} |
| This project's own (left out below) | ${n(a.own)} | \`own\` column |
| Archived (not read) | ${n(a.archived)} | ${pct(a.archived, a.found)} |
| Live, exporting \`get_context_rule\` | ${n(a.liveRead)} | |
| Read from storage: stellar-accounts 0.7-0.8 layout | ${n(a.layouts.v07)} | |
| Read from storage: 0.5-0.6 layout | ${n(a.layouts.v05)} | |
| Custom storage layout (not read) | ${n(a.layouts.other)} | |
| With exactly one rule | ${n(single)} | ${pct(single, a.withRules)} |
| With more than one rule | ${n(a.withRules - single)} | ${pct(a.withRules - single, a.withRules)} |

## Rules

${n(r.total)} rules read straight from storage (${link('census-rules.csv', 'census-rules.csv')}). An account's first rule is
the one its constructor added, usually the owner's; the ${n(r.extra)} others are where agent, session and recovery keys live.

| The ${n(r.extra)} rules after an account's first | Rules | Share |
|---|---|---|
| Scoped to one Stellar Asset Contract (a token) | ${n(r.extraContext['CallContract (asset contract)'] ?? 0)} | ${pct(r.extraContext['CallContract (asset contract)'] ?? 0, r.extra)} |
| Scoped to another contract (including other tokens) | ${n(r.extraContext['CallContract (contract)'] ?? 0)} | ${pct(r.extraContext['CallContract (contract)'] ?? 0, r.extra)} |
| \`Default\`: any call to any contract | ${n(r.extraContext.Default ?? 0)} | ${pct(r.extraContext.Default ?? 0, r.extra)} |
| Never expire | ${n(r.extraNeverExpires)} | ${pct(r.extraNeverExpires, r.extra)} |
| No policy | ${n(r.extraNoPolicy)} | ${pct(r.extraNoPolicy, r.extra)} |
| No policy and never expire | ${n(r.extraNoPolicyNeverExpires)} | ${pct(r.extraNoPolicyNeverExpires, r.extra)} |
| \`Default\` with no policy | ${n(r.extraDefaultNoPolicy)} | ${pct(r.extraDefaultNoPolicy, r.extra)} |
| Expired but still stored | ${n(r.extraExpired)} | ${pct(r.extraExpired, r.extra)} |

Across all ${n(r.total)} rules (${data('rules.signers, rules.policies')}):

- **Signers:** ${n(sum(sig, (k) => k.includes('passkey')))} rules hold a secp256r1 passkey key, ${n(sum(sig, (k) => k.includes('Ed25519')))} an Ed25519 key,
  ${n(sum(sig, (k) => k.includes('delegated G')))} a delegated G account, ${n(sum(sig, (k) => k.includes('20-byte')))} a 20-byte key. Key kinds are told apart by key length.
- **Policies:** ${n(withPolicy)} rules have at least one. OpenZeppelin's \`spending_limit\` is on ${n(sum(pol, (k) => k.split('+').includes('spending_limit')))},
  \`simple_threshold\` on ${n(sum(pol, (k) => k.split('+').includes('simple_threshold')))}, \`weighted_threshold\` on ${n(sum(pol, (k) => k.split('+').includes('weighted_threshold')))}
  (recognised by their exported functions); ${n(sum(pol, (k) => k.split('+').some((p) => p.startsWith('other'))))} carry a policy of some other code.

## The rent clock, across testnet

OpenZeppelin's account extends an entry it reads once it has under 29 days left, and charges the payment for it; an
archived entry must be restored first. For each rule's own storage entry (${data('rules.ruleEntry')}):

| | Rules | Share |
|---|---|---|
| Archived | ${n(r.ruleEntry.archived)} | ${pct(r.ruleEntry.archived, r.total)} |
| Under 29 days: the next payment pays rent | ${n(r.ruleEntry.topUpDue)} | ${pct(r.ruleEntry.topUpDue, r.total)} |
| 29 days or more | ${n(r.ruleEntry.over29Days)} | ${pct(r.ruleEntry.over29Days, r.total)} |

This counts only the rule's own entry; a payment touches more (signers, policies, the token), so it undercounts.

## Graded on a fork, without keys

A seeded random sample of ${n(f.sampled)} of the ${n(f.eligible)} eligible rules: not an account's first, unexpired, on a
0.7-0.8 account, and either \`Default\` or scoped to a Stellar Asset Contract. Each is graded by \`agentgrade --fork\`'s engine
(${link('../fork/src/main.rs', 'fork/src/main.rs')}): live testnet state is forked locally, the rule's signers are swapped for
throwaway keys, and **one key alone** signs a payment of 1 unit to an address no rule names, an \`approve\` for a stranger
and a transfer of the whole balance, through the account's \`__check_auth\` and the rule's own policies. ${n(f.funded)} accounts
held no more than 1 unit and were given tokens on the fork only. ${n(f.sampled - f.ran)} could not be forked:
${Object.entries(f.setupFailed as Record<string, number>).map(([k, v]) => `${n(v)} × "${k}"`).join('; ')}. ${data('fork')}

| What one key could do | Token-scoped rules (${n(T.ran)}) | \`Default\` rules (${n(D.ran)}) |
|---|---|---|
| Pay an address no rule names | ${n(T.paysAnAddressNoRuleNames)} (${est(T.paysAnAddressNoRuleNames, T.ran)}) | ${n(D.paysAnAddressNoRuleNames)} (${est(D.paysAnAddressNoRuleNames, D.ran)}) |
| Send the whole balance | ${n(T.sendsWholeBalance)} (${est(T.sendsWholeBalance, T.ran)}) | ${n(D.sendsWholeBalance)} (${est(D.sendsWholeBalance, D.ran)}) |
| Approve a spender | ${n(T.approvesASpender)} (${est(T.approvesASpender, T.ran)}) | ${n(D.approvesASpender)} (${est(D.approvesASpender, D.ran)}) |
| Couldn't pay: the rule refused one key (\`Error(Auth, …)\`) | ${n(T.ran - T.paysAnAddressNoRuleNames)} (${est(T.ran - T.paysAnAddressNoRuleNames, T.ran)}) | ${n(D.ran - D.paysAnAddressNoRuleNames)} (${est(D.ran - D.paysAnAddressNoRuleNames, D.ran)}) |
| Paid, but the payment emits a non-transfer event (x402 refuses) | ${n(T.nonTransferEvents)} of ${n(T.paysAnAddressNoRuleNames)} (${est(T.nonTransferEvents, T.paysAnAddressNoRuleNames)}) | ${n(D.nonTransferEvents)} of ${n(D.paysAnAddressNoRuleNames)} (${est(D.nonTransferEvents, D.paysAnAddressNoRuleNames)}) |

- Intervals are 95% Wilson score intervals for the share of all ${n(f.eligible)} eligible rules, treating the sample as simple
  random (it is: a seeded shuffle of the eligible rules, seed \`20261230\` in ${link('../scripts/census-grade.ts', 'census-grade.ts')}); the
  intervals leave out the finite-population correction, so with ${pct(f.sampled, f.eligible)} of the eligible rules sampled they are slightly wider
  than they need to be.${history}
- Token-scoped rules that let one key send the whole balance: ${ex(T.examples.sendsWholeBalance)}.
- Token-scoped rules that let it pay but capped the amount: ${ex(T.examples.paysButCapped)}.
- Rules that refused one key: ${ex(T.examples.refusesOneKey)}.
- The events that made x402 refuse token-scoped payments: ${topics.map(([t, c]) => `\`${t}\` (${c})`).join(', ')}.
- A \`Default\` rule lets its key call anything; most of the sampled ones that let one key pay carry a policy that let the
  call through. Some may be second devices or recovery keys rather than agents: the census measures what one key
  can do, not who holds it.

## What this does and doesn't say

- It reads and simulates only; nothing was sent. The fork's results come from live state at ledger ${n(s.ledger)}, with
  mocked authorization for the signer swap (and the top-up of empty accounts) only.
- "One key alone": a rule that needs several of its signers refuses it, which is the point for an agent key but means a
  multisig rule shows as refusing.
- The fork's engine matched the signed grade on all 176 checks of 22 rules of this project's accounts
  (${link('../docs/fork-parity-2026-12-30.txt', 'docs/fork-parity-2026-12-30.txt')}); third-party policies weren't checked against a signed run, because
  this project holds none of their keys.
- Rules are read up to id 64 per account; ${link('census-grade.log', 'the log')} counts accounts with more.

## Reproduce

\`\`\`sh
npm ci && npm run census
\`\`\`

Needs Node 22.18+, Rust (for the fork) and about 8 GB of disk for the history archive's buckets (cached in
\`.agentgrade/buckets\`). With the buckets cached, reading every rule takes about a minute and the fork sample about
${Math.round(s.forkSeconds / 60)} minutes against the public testnet RPC (\`RPC_URL\` picks another), ${n(f.sampled)} rules, 4 at a time.
Sample size and parallelism: \`node scripts/census-grade.ts --sample N --workers N\` (defaults 2,600 and 4).
`;
writeFileSync(`${REPORT}STATE_OF_AGENT_WALLETS.md`, md);
console.log(`wrote report/STATE_OF_AGENT_WALLETS.md (${md.length} bytes)`);
