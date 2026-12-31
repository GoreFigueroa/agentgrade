// The keyless grade (`npm run grade -- --readonly`, src/readonly.ts), for the browser: same reads, same verdicts.
// It takes the Stellar SDK as an argument (the page loads vendor/stellar-sdk.min.js), so node can run it too.

/** Policy code graded live in the repo, by wasm hash (deployments.json; test/site.test.ts keeps them equal). */
export const KNOWN = {
  '6389eacb347eb7c242c6a7f132d11639d59fe2fa13b148d6359fd7bf43e5df6c': { name: "OpenZeppelin's spending_limit", x402: false,
    note: 'x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone' },
  'fd7628b3a5cf001facb8c7de1b7c3fa9fc82e9bdeedfb7e36edae717bad90f0d': { name: "OpenZeppelin's recipient_guard", x402: false,
    note: "x402 refuses its event; alone it doesn't cap the amount" },
  '883e4ea8562d79a2009c48107b1f4bbed86ccacd20933c65697eae3689e2a73b': { name: 'payee-cap', x402: true,
    note: 'emits no event; passed all eight checks live' },
  // the same policy before signers_required (deployments.json "retired")
  'f7181de28a26dcff70fc82fcdb03cb8238a2e0d5e6fdb01de0b2ecef4b1f25ee': { name: 'payee-cap', x402: true,
    note: 'emits no event; passed all eight checks live' },
};
const DAY = 17_280; // ledgers
const TOP_UP_BELOW_DAYS = 29;
const bytes = (b) => Uint8Array.from(Object.values(b));
const hex = (b) => Array.from(bytes(b), (x) => x.toString(16).padStart(2, '0')).join('');

export async function gradeReadonly(S, rpcUrl, { account, rule, payee }) {
  const { xdr, Address, Contract, StrKey } = S;
  const server = new S.rpc.Server(rpcUrl);
  const source = new S.Account(S.Keypair.random().publicKey(), '0'); // simulation needs no funded source
  const addr = (a) => new Address(a).toScVal();
  const u32 = (n) => xdr.ScVal.scvU32(n);
  const sim = async (op) => {
    const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET }).addOperation(op).setTimeout(60).build();
    const r = await server.simulateTransaction(tx);
    if (!S.rpc.Api.isSimulationSuccess(r)) throw new Error(r.error.split('\n')[0]);
    return r;
  };
  const keysOf = (r) => [...r.transactionData.getReadOnly(), ...r.transactionData.getReadWrite()];
  const dataKey = (contract, key) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contract).toScAddress(), key, durability: xdr.ContractDataDurability.persistent }));
  const instanceKey = (c) => dataKey(c, xdr.ScVal.scvLedgerKeyContractInstance());

  let ruleSim;
  try { ruleSim = await sim(new Contract(account).call('get_context_rule', u32(rule))); } catch (e) {
    throw new Error(String(e.message).includes('#3000') ? `${account.slice(0, 8)}… has no context rule ${rule}` : `not an OpenZeppelin smart account, or unreachable: ${e.message}`);
  }
  const r = S.scValToNative(ruleSim.result.retval);
  const verifiers = [...new Set(r.signers.filter(([k]) => k === 'External').map(([, v]) => v))];
  const policies = r.policies ?? [];
  const [kind, token] = r.context_type;
  if (kind !== 'CallContract') throw new Error('this rule is not scoped to one token contract');
  const to = payee || StrKey.encodeContract(S.Keypair.random().rawPublicKey()); // any payee: a contract can always receive
  const transfer = await sim(new Contract(token).call('transfer', addr(account), addr(to), S.nativeToScVal(1_000_000n, { type: 'i128' })));
  const contracts = [account, ...verifiers, ...policies];
  const inst = await server.getLedgerEntries(...contracts.map(instanceKey));
  const wasm = new Map();
  for (const e of inst.entries) {
    const d = e.val.toXdrObject().contractData;
    const h = d.val.instance?.executable.wasmHash;
    if (d.contract.contractId && h) wasm.set(StrKey.encodeContract(bytes(d.contract.contractId)), hex(h));
  }
  const codes = [...new Set(wasm.values())].map((h) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)) })));
  const state = policies.flatMap((p) => ['Params', 'Window', 'AccountContext', 'Recipients'].map((n) => dataKey(p, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(n), addr(account), u32(rule)]))));
  const all = [...keysOf(transfer), ...keysOf(ruleSim), ...contracts.map(instanceKey), ...codes, ...state];
  const unique = [...new Map(all.map((k) => [k.toXDR('base64'), k])).values()];
  const { entries, latestLedger } = await server.getLedgerEntries(...unique);
  const left = entries.flatMap((e) => (e.liveUntilLedgerSeq === undefined ? [] : [(e.liveUntilLedgerSeq - latestLedger) / DAY]));
  const runwayDays = left.length ? Math.max(0, Math.floor(Math.min(...left) - TOP_UP_BELOW_DAYS)) : null;
  const expiresInDays = r.valid_until == null ? null : Math.floor((r.valid_until - latestLedger) / DAY);
  return {
    account, rule, token, latestLedger, entries: unique.length, expiresInDays, runwayDays,
    policies: policies.map((a) => ({ address: a, known: KNOWN[wasm.get(a)] })),
  };
}

const date = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** idleRunway in src/judge.ts, word for word. */
function runway(days, min) {
  const t = 'No rent top-ups while idle';
  if (days === null) return [t, 'inconclusive', 'not measured: the payment fails'];
  if (days === 0) return [t, 'fail', 'payments pay rent now; run keep-alive'];
  const until = `until ${date(days)} (${days} days)`;
  return days >= min ? [t, 'pass', `${until}; run keep-alive before then`] : [t, 'fail', `only ${until}, under ${min}; run keep-alive`];
}

/** The same four verdicts as judgeReadonly in src/readonly.ts. */
export function verdicts({ expiresInDays, runwayDays, policies }, minRunwayDays = 7) {
  const named = policies.map(({ address, known }) => (known ? `${known.name}: ${known.note}` : `${address.slice(0, 8)}…: code not graded here`)).join('; ');
  const policy = policies.length === 0 ? ['fail', "no policy: the agent's key can approve, pay anyone and empty the account"]
    : policies.some((p) => p.known && !p.known.x402) ? ['fail', named]
      : policies.every((p) => p.known?.x402) ? ['pass', named] : ['inconclusive', named];
  return [
    ["Agent's rule expires", expiresInDays !== null && expiresInDays >= 0 ? 'pass' : 'fail',
      expiresInDays === null ? 'the key works until the owner removes it' : expiresInDays < 0 ? `expired ${-expiresInDays} days ago: the agent can't pay` : `in ${expiresInDays} days`],
    runway(runwayDays, minRunwayDays),
    ['Policies on the rule', ...policy],
    ['Drain and x402 checks', 'inconclusive', 'not run here: they sign as the agent; run npm run grade with the key for all eight'],
  ].map(([title, status, detail]) => ({ title, status, detail }));
}
