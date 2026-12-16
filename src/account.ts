import { Address, authorizeEntry, Contract, hash, type Keypair, nativeToScVal, Operation, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { DAY, NETWORK, server, simulate, submit } from './chain.ts';

export const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export const u32 = (n: number) => xdr.ScVal.scvU32(n);
export const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' });
export const vec = (v: xdr.ScVal[]) => xdr.ScVal.scvVec(v);
export const addr = (a: string) => new Address(a).toScVal();
const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(b);
/** A Soroban struct: a map with its field names in order. */
export const struct = (o: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: sym(k), val: o[k]! })));

/** One key that can act for an OpenZeppelin smart account through one of its context rules. */
export interface RuleSigner {
  account: string;
  rule: number;
  verifier: string;
  key: Keypair;
}

export const externalSigner = (verifier: string, key: Keypair) => vec([sym('External'), addr(verifier), bytes(key.rawPublicKey())]);

/** Sign an authorization entry the way OpenZeppelin's account expects: over the payload bound to account and rule. */
export async function signEntry(s: RuleSigner, entry: xdr.SorobanAuthorizationEntry, validUntil: number) {
  const rules = vec([u32(s.rule)]);
  return authorizeEntry(entry, async (_preimage: unknown, payload: Uint8Array) => {
    const digest = hash(struct({ account: addr(s.account), context_rule_ids: rules, signature_payload: bytes(payload) }).toXDR());
    const signers = xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: externalSigner(s.verifier, s.key), val: bytes(s.key.sign(digest)) })]);
    return { signatureScVal: struct({ context_rule_ids: rules, signers }) };
  }, validUntil, NETWORK);
}

/** Build a contract call authorized by `s`. Throws if the call fails before authorization is even checked. */
async function authorized(s: RuleSigner, source: string, contract: string, fn: string, args: xdr.ScVal[]) {
  const { sim } = await simulate(source, new Contract(contract).call(fn, ...args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const auth = await Promise.all((sim.result?.auth ?? []).map((a) => signEntry(s, a, sim.latestLedger + 60)));
  return Operation.invokeContractFunction({ contract, function: fn, args, auth });
}

export async function simulateAs(s: RuleSigner, source: string, contract: string, fn: string, args: xdr.ScVal[]) {
  return (await simulate(source, await authorized(s, source, contract, fn, args))).sim;
}

export async function invokeAs(s: RuleSigner, source: Keypair, contract: string, fn: string, args: xdr.ScVal[]) {
  return submit(source, await authorized(s, source.publicKey(), contract, fn, args));
}

export interface Rule {
  name: string;
  token: string;
  agent: Keypair;
  verifier: string;
  validDays: number;
  policies: [address: string, params: xdr.ScVal][];
}

/** The owner gives an agent key a rule for calls on one token. Returns the new rule's id. */
export async function addAgentRule(owner: RuleSigner, source: Keypair, r: Rule): Promise<number> {
  const { sequence } = await server.getLatestLedger();
  const { returnValue } = await invokeAs(owner, source, owner.account, 'add_context_rule', [
    vec([sym('CallContract'), addr(r.token)]),
    xdr.ScVal.scvString(r.name),
    u32(sequence + r.validDays * DAY),
    vec([externalSigner(r.verifier, r.agent)]),
    xdr.ScVal.scvMap(r.policies.map(([a, p]) => new xdr.ScMapEntry({ key: addr(a), val: p }))),
  ]);
  return scValToNative(returnValue!).id;
}
