# Fixing a rule

[Back to the README](../README.md)

## Fixing a rule: `check --fix`

```sh
npm run check -- <account C...> --payee <the agent's payee> --fix
```

For each rule that fails, agentgrade proposes the smallest change ([`src/fix.ts`](../src/fix.ts)): drop the policies whose
events x402 refuses, add `payee-cap` allowing only the agent's payee with a per-payment and a per-day cap, and give a
rule with no expiry one. It applies the change on a fresh fork with the owner's approval mocked, grades the rule again,
and prints the diff and the owner's calls as unsigned XDR. It never widens what the owner allowed: a rule that refuses
the payee gets no fix, and the caps stay within a removed `spending_limit`. It never signs or submits anything
([run on the demo account](fix-run-2026-12-30.txt), [details](USAGE.md#propose-a-fix-check---fix)).

On the census: of the [453 sampled token-scoped rules that paid an unnamed address](../report/census.json), **430 (94.9%)
pass all four drain checks and both x402 checks after the proposed fix**, on a fork of Dec 30 testnet state, with the
payment priced as after `keep-alive` ([`report/census-fix.json`](../report/census-fix.json), `node scripts/census-fix.ts`).
All 453 pass the four drain checks and x402's event check. The other 23 still cost over x402's 50,000-stroop ceiling on
the fork, 106,622 to 3,221,849 stroops ([`report/census-fix-unfixed.jsonl`](../report/census-fix-unfixed.jsonl)): 11 read
archived entries, which keep-alive doesn't restore; on the other 12 the fee is almost all persistent-entry rent (94,605
stroops on 11 of them), on an entry this run doesn't identify. x402's verdicts here are modelled on the fork, as in
every `--fork` grade.
