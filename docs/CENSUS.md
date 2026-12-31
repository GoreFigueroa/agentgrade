# The census: agent wallets on Stellar

[Back to the README](../README.md)

## State of agent wallets on Stellar testnet

`npm run census` finds OpenZeppelin smart accounts on testnet by scanning its history archive for contract code that exports both `__check_auth` and `get_context_rule`, reads their rules and grades a sample without any of their keys. Full
report: [`report/STATE_OF_AGENT_WALLETS.md`](../report/STATE_OF_AGENT_WALLETS.md). Run of Dec 30, 2026:

- **[97,369 accounts](../report/census-accounts.csv)** on [508 account codes](../report/census-codes.json), found by scanning the
  testnet history archive; [46,483 (47.7%) are archived](../report/census.json). This project's own 45 are left out below.
- **[18,022 live accounts](../report/census.json) have a rule besides their first.** Of those 24,341 extra rules ([all rules, CSV](../report/census-rules.csv)),
  78.3% never expire, 18.7% have no policy and 4,062 have neither.
- **Graded on the fork with one throwaway key, on a seeded random sample (not every account):** of
  [1,062 sampled rules scoped to one token](../report/census.json), 453 (42.7%, 95% CI 39.7–45.7%) let it pay an address no
  rule names and 123 (11.6%, 95% CI 9.8–13.6%) let it send the whole balance. 388 of the 453 that paid emitted a policy
  event, so x402 would refuse them. (A first sample of 121 such rules gave 41.3% and 11.6%; it is
  [kept as history](../report/STATE_OF_AGENT_WALLETS.md#graded-on-a-fork-without-keys), not pooled.) Some full-power keys may be second devices or recovery keys rather than agents.
- **The rent clock:** on [94.6% of rules](../report/census.json) the next payment pays a rent top-up or must restore an
  archived entry first.

## Mainnet, first look (Dec 30, 2026, 23:47 CST, ledger 66,280,710)

The same census, read-only on mainnet's public history archive and RPC ([`docs/spikes/S01-mainnet-first-look.md`](spikes/S01-mainnet-first-look.md),
data in [`report/mainnet/`](../report/mainnet/census.json)): **6,219 OpenZeppelin smart accounts** (code that exports `__check_auth` and `get_context_rule`) on 36 account codes,
1,631 archived. Of 3,592 rules besides an account's first, 3,446 are scoped to an app's contract and 77 to a token;
96.4% have no policy. On a fork, with throwaway keys, 38 unexpired token rules could be graded: 15 let one key pay an
address no rule names, and 6 let it send the whole balance. Too few for a mainnet rate; a first look, not a headline.
