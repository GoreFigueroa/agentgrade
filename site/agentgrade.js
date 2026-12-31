// Generated from src/browser.ts and src/readonly.ts by npm run build:site; do not edit.

// scripts/sdk-global.js
var { Account, Address, Asset, BASE_FEE, Contract, Keypair, nativeToScVal, Networks, rpc, scValToNative, StrKey, TransactionBuilder, xdr } = globalThis.StellarSdk;

// src/errors.ts
var UsageError = class extends Error {
};

// deployments.json
var deployments_default = {
  network: "testnet",
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  contracts: {
    account: {
      wasm: "agent_account.wasm",
      hash: "82048efce7e60ba34204ce30429cfef337f85ae42b989dfbc12b0d3bb5f973fe"
    },
    verifier: {
      wasm: "ed25519_verifier.wasm",
      hash: "91ee27265e21a3c8d424eb4667eec01f1bd338414f2fa75867a922163372607a",
      id: "CAZ7NS6UOK3EFMJVHR4HIHOUZWOJGPGUUBOUSLIRP45GJUBT4CMRUM2D"
    },
    payeeCap: {
      wasm: "payee_cap.wasm",
      hash: "883e4ea8562d79a2009c48107b1f4bbed86ccacd20933c65697eae3689e2a73b",
      id: "CDDOVDMWJ2VFJGLEJPMXGNDGWKKJ36ZAZNEBLBKJGAY2EECCFIOOFXM4"
    },
    ozSpendingLimit: {
      wasm: "oz_spending_limit.wasm",
      hash: "6389eacb347eb7c242c6a7f132d11639d59fe2fa13b148d6359fd7bf43e5df6c",
      id: "CAMFMIHZGBG6WYPX53ARET3ZN3FZJW3VYG7T3K5LYNLK6QQACICJNH3C"
    },
    ozRecipientGuard: {
      wasm: "oz_recipient_guard.wasm",
      hash: "fd7628b3a5cf001facb8c7de1b7c3fa9fc82e9bdeedfb7e36edae717bad90f0d",
      id: "CCWCNPCR2ZU667WY4N3PVRCDVPFDUBYGEMPWD6WXLHCXRVPAKJLGPFGM"
    },
    mlDsaVerifier: {
      wasm: "ml_dsa_verifier.wasm",
      hash: "cbff69e2974aa0b9f7c9b722e2749f79f446634cc5e29580836144e746afd191",
      id: "CBORUGBSGBUEIRUJLQ4EWHCHP2N3LSLSTPXRDKTO26IR3AGIB4R4BEAY"
    }
  },
  usdc: {
    sac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    code: "USDC",
    issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
  },
  retired: {
    payeeCap: {
      hash: "f7181de28a26dcff70fc82fcdb03cb8238a2e0d5e6fdb01de0b2ecef4b1f25ee",
      id: "CCB76BGP2HLAIGJQFKRGQ3FKQFFHAOMY4YAEWXWRIQHR6LNY3IDKAQZY",
      note: "payee-cap before signers_required (git history), used by the Dec 25-30 runs in docs/; still graded as payee-cap"
    }
  }
};

// report/mainnet/policy-codes.json
var policy_codes_default = {
  ranAt: "2026-12-31T15:32:48.797Z",
  rpc: "https://mainnet.sorobanrpc.com",
  method: "The policies of the 30 mainnet accounts whose rules report/mainnet/census-rules.csv labels spending_limit; a code counts when it contains get_spending_limit_data, as in scripts/census-grade.ts.",
  codes: {
    e41b563c4454f5a6742acfa6d44e1ece96d443bb5f40efddd6ed05180210219a: {
      kind: "spending_limit",
      policies: [
        "CBCGTERZ6W2M6SMKVKQDTNKWFQXEPXEQO6ZCEKNZHT3QMA4X7Z2IYUS4"
      ]
    },
    "9bc17db0a804d6c82231a268c43bac1413650ea92cac0022e0d0a3b66ddc8189": {
      kind: "spending_limit",
      policies: [
        "CDB2CVES2QMAL73US4EEAM43B4V3MBEP4K6I2UM7XZ25O4GGQE5CY3UG"
      ]
    },
    "96b51fd0c67c146c526f607a6b84b37417be25efb2d19fc000caf26e4b0195f5": {
      kind: "spending_limit",
      policies: [
        "CDNVENOGDKPKJC6IZFHLZBMKHE2HV736GMEPFH772EDPO3ONIFMSKTO4"
      ]
    },
    "9ce30ea1fe5c2dc5c9c49cf3462adb32e2c11d7dfadb15ef43a51ba56568de2b": {
      kind: "spending_limit",
      policies: [
        "CA7IBD266HIHFDUIBZLPIAITJUA3DVY4JAG6K3QMGBKLZCXXLP5E2F7A"
      ]
    },
    ecbf676af3e27193a7d41a9c1943d80f43a8497b245cc398cbbd08160f34975e: {
      kind: "spending_limit",
      policies: [
        "CDCFQMCKVOZ4UEUJTM7EPUJZWS2HUVNXAZZZBRCPLTGJVKYDLSAPFKLF"
      ]
    }
  }
};

// src/judge.ts
var date = (from, days) => new Date(from.getTime() + days * 864e5).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
function idleRunway(days, min, today) {
  const r = { id: "idle-runway", title: "No rent top-ups while idle" };
  if (days === null) return { ...r, status: "inconclusive", detail: "not measured: the payment fails" };
  if (days === 0) return { ...r, status: "fail", detail: "payments pay rent now; run keep-alive" };
  const until = `until ${date(today, days)} (${days} days)`;
  return days >= min ? { ...r, status: "pass", detail: `${until}; run keep-alive before then` } : { ...r, status: "fail", detail: `only ${until}, under ${min}; run keep-alive` };
}
var TOP_UP_BELOW_DAYS = 29;
var DAY = 17280;
function runwayFrom(entries, latestLedger) {
  const left = entries.flatMap((e) => e.liveUntilLedgerSeq === void 0 ? [] : [(e.liveUntilLedgerSeq - latestLedger) / DAY]);
  if (left.length === 0) return null;
  return Math.max(0, Math.floor(Math.min(...left) - TOP_UP_BELOW_DAYS));
}

// src/readonly.ts
var DAY2 = 17280;
var u32 = (n) => xdr.ScVal.scvU32(n);
var addr = (a) => new Address(a).toScVal();
var i128 = (n) => nativeToScVal(n, { type: "i128" });
var bytes = (b) => Uint8Array.from(Object.values(b));
var hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
async function simulate(net, source, op) {
  const tx = new TransactionBuilder(new Account(source, "0"), { fee: BASE_FEE, networkPassphrase: net.passphrase }).addOperation(op).setTimeout(0).build();
  const sim = await net.server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(rpc.Api.isSimulationError(sim) ? sim.error : "the simulation needs an archived entry restored first");
  return sim;
}
var read = async (net, source, contract, fn, args) => scValToNative((await simulate(net, source, new Contract(contract).call(fn, ...args)).catch((e) => {
  throw new Error(`${fn} on ${contract}: ${e.message}`);
})).result.retval);
var { contracts: deployed, retired } = deployments_default;
var KNOWN = {
  [deployed.ozSpendingLimit.hash]: {
    name: "OpenZeppelin's spending_limit",
    x402: false,
    note: "x402 refuses its event, and its fee is over the ceiling; it lets the agent pay anyone"
  },
  [deployed.ozRecipientGuard.hash]: {
    name: "OpenZeppelin's recipient_guard",
    x402: false,
    note: "x402 refuses its event; alone it doesn't cap the amount"
  },
  [deployed.payeeCap.hash]: { name: "payee-cap", x402: true, note: "emits no event; passed all eight checks live" },
  // The same policy before signers_required, on the Dec 25-30 demo accounts.
  [retired.payeeCap.hash]: { name: "payee-cap", x402: true, note: "emits no event; passed all eight checks live" },
  ...Object.fromEntries(Object.keys(policy_codes_default.codes).map((h) => [h, {
    name: "spending_limit (a mainnet build)",
    note: "caps the amount, not the payee; x402 isn't graded on this build (report/mainnet/policy-codes.json)"
  }]))
};
var knownCode = (wasmHash) => KNOWN[wasmHash];
function ruleContracts(rule) {
  const verifiers = rule.signers.filter(([kind2]) => kind2 === "External").map(([, v]) => v);
  const [kind, scoped] = rule.context_type;
  return { verifiers: [...new Set(verifiers)], policies: rule.policies ?? [], token: kind === "CallContract" ? scoped : void 0 };
}
var dataKey = (contract, key) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(),
  key,
  durability: xdr.ContractDataDurability.persistent
}));
var instanceKey = (contract) => dataKey(contract, xdr.ScVal.scvLedgerKeyContractInstance());
var policyStateKeys = (policy, account, rule) => ["Params", "Window", "AccountContext", "Recipients"].map((name) => dataKey(policy, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), addr(account), u32(rule)])));
function judgeReadonly({ expiresInDays, runwayDays, minRunwayDays, today, policies }) {
  const p = { id: "policies", title: "Policies on the rule" };
  const named = policies.map(({ address, known }) => known ? `${known.name}: ${known.note}` : `${address.slice(0, 8)}\u2026: code not graded here`);
  const policyResult = policies.length === 0 ? { ...p, status: "fail", detail: "no policy: the agent's key can approve, pay anyone and empty the account" } : policies.some(({ known }) => known?.x402 === false) ? { ...p, status: "fail", detail: named.join("; ") } : policies.every(({ known }) => known?.x402 === true) ? { ...p, status: "pass", detail: named.join("; ") } : { ...p, status: "inconclusive", detail: named.join("; ") };
  return [
    {
      id: "rule-expires",
      title: "Agent's rule expires",
      status: expiresInDays !== null && expiresInDays >= 0 ? "pass" : "fail",
      detail: expiresInDays === null ? "the key works until the owner removes it" : expiresInDays < 0 ? `expired ${-expiresInDays} days ago: the agent can't pay` : `in ${expiresInDays} days`
    },
    idleRunway(runwayDays, minRunwayDays, today),
    policyResult,
    {
      id: "needs-key",
      title: "Drain and x402 checks",
      status: "inconclusive",
      detail: "not run: they sign as the agent; --fork runs all eight with throwaway keys (testnet only)"
    }
  ];
}
var footprint = (sim) => [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()];
async function readFacts(t, source, net) {
  const rule = await read(net, source, t.account, "get_context_rule", [u32(t.rule)]).catch((e) => {
    throw e.message.includes("Error(Contract, #3000)") ? new UsageError(`rule: ${t.account} has no context rule ${t.rule}`) : e;
  });
  const named = ruleContracts(rule);
  const token = t.token ?? named.token;
  if (!token) throw new UsageError("this rule is not scoped to one contract: name the token with --token");
  const contracts = [t.account, ...named.verifiers, ...named.policies];
  const transfer = footprint(await simulate(net, source, new Contract(token).call("transfer", addr(t.account), addr(t.payee), i128(t.amount))));
  const ruleRead = footprint(await simulate(net, source, new Contract(t.account).call("get_context_rule", u32(t.rule))));
  const instances = await net.server.getLedgerEntries(...contracts.map(instanceKey));
  const wasm = /* @__PURE__ */ new Map();
  for (const e of instances.entries) {
    const d = e.val.toXdrObject().contractData;
    const hash = d.val.instance?.executable.wasmHash;
    if (d.contract.contractId && hash) wasm.set(StrKey.encodeContract(bytes(d.contract.contractId)), hex(bytes(hash)));
  }
  const codes = [...new Set(wasm.values())].map((h) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)) })));
  const state = named.policies.flatMap((p) => policyStateKeys(p, t.account, t.rule));
  const all = [...transfer, ...ruleRead, ...contracts.map(instanceKey), ...codes, ...state];
  const unique = [...new Map(all.map((k) => [k.toXDR("base64"), k])).values()];
  const { entries, latestLedger } = await net.server.getLedgerEntries(...unique);
  return {
    token,
    expiresInDays: rule.valid_until == null ? null : Math.floor((rule.valid_until - latestLedger) / DAY2),
    runwayDays: runwayFrom(entries, latestLedger),
    policies: named.policies.map((address) => ({ address, known: wasm.has(address) ? knownCode(wasm.get(address)) : void 0 }))
  };
}
async function gradeReadonly(t, source, net) {
  const { expiresInDays, runwayDays, policies } = await readFacts(t, source, net);
  return judgeReadonly({ expiresInDays, runwayDays, minRunwayDays: t.minRunwayDays, today: /* @__PURE__ */ new Date(), policies });
}
async function contextRules(net, account, source) {
  const count = Number(await read(net, source, account, "get_context_rules_count", []).catch((e) => {
    throw /MissingValue|non-existent|HostError/.test(e.message) ? new UsageError(`account: ${account} is not a live OpenZeppelin smart account on this network`) : e;
  }));
  const MAX_ID = 256;
  const rules = [];
  for (let id = 0; rules.length < count && id < MAX_ID; id++) {
    const rule = await read(net, source, account, "get_context_rule", [u32(id)]).catch((e) => {
      if (e.message.includes("Error(Contract, #3000)")) return null;
      throw e;
    });
    if (rule) rules.push({ id, rule });
  }
  return { count, rules };
}
var ruleTitle = (id, rule) => {
  const n = (rule.policies ?? []).length;
  return `Rule ${id} (${rule.context_type[0] === "CallContract" ? `token ${String(rule.context_type[1]).slice(0, 8)}\u2026` : "any contract, graded with XLM"}, ${n} ${n === 1 ? "policy" : "policies"})`;
};
var ruleTarget = (net, account, id, rule, payee, o = {}) => ({
  account,
  rule: id,
  payee,
  token: rule.context_type[0] === "CallContract" ? void 0 : Asset.native().contractId(net.passphrase),
  amount: o.amount ?? 1n,
  agent: void 0,
  readonly: true,
  fork: o.fork ?? false,
  minRunwayDays: 7
});
var unnamedPayee = () => StrKey.encodeContract(Keypair.random().rawPublicKey());
async function* checkReadonly(net, account, rules, payee, source) {
  for (const [i, { id, rule }] of rules.entries()) {
    const title = ruleTitle(id, rule);
    if (i === 0) {
      yield { id, title, first: true };
      continue;
    }
    try {
      yield { id, title, results: await gradeReadonly(ruleTarget(net, account, id, rule, payee), source, net) };
    } catch (e) {
      yield { id, title, error: (e instanceof Error ? e.message : String(e)).split("\n")[0] };
    }
  }
}

// src/browser.ts
var NETWORKS = [
  { name: "testnet", url: "https://soroban-testnet.stellar.org", passphrase: Networks.TESTNET },
  { name: "mainnet", url: "https://mainnet.sorobanrpc.com", passphrase: Networks.PUBLIC }
];
async function check(account, { payee = unnamedPayee(), source = Keypair.random().publicKey(), networks = NETWORKS } = {}) {
  for (const n of networks) {
    const net = { server: new rpc.Server(n.url, { allowHttp: n.url.startsWith("http://") }), passphrase: n.passphrase };
    let listed;
    try {
      listed = await contextRules(net, account, source);
    } catch (e) {
      if (e instanceof UsageError) continue;
      throw e;
    }
    return { network: n.name, count: listed.count, payee, grades: checkReadonly(net, account, listed.rules, payee, source) };
  }
  throw new UsageError(`${account} is not a live OpenZeppelin smart account on ${networks.map((n) => n.name).join(" or ")}`);
}
export {
  NETWORKS,
  check
};
