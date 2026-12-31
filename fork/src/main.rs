//! Grades an agent's rule without the agent's key, on a local fork of testnet.
//!
//! Every ledger entry the calls touch is read from the RPC on first use (with its real TTL) into a soroban-sdk test
//! environment. There, the account itself adds a throwaway Ed25519 signer to the rule (its owner's authorization is
//! mocked for that one call only), and the payment, approve, stranger and drain attempts run with real signatures
//! through the account's `__check_auth` and the rule's policies, unmocked. Nothing is sent to the network.
//!
//! Usage: agentgrade-fork <rpc-url> <account> <rule> <token> <payee> <amount> <ed25519-verifier> [fix JSON]
//! With a fix (`src/fix.ts`), the account applies it to the rule on the fork, with the owner's authorization mocked, before
//! the attempts: {"remove":[policy C…], "add":[{"policy":C…, "payees":[…], "per_payment":"n", "per_window":"n", "window_ledgers":n}], "valid_for":ledgers|null,
//! "keep_alive":bool}; keep_alive prices the attempts as after `keep-alive` (live entries extended to 90 days).
//! Prints one JSON object.
use std::{cell::RefCell, collections::HashMap, io::Write as _, process::Command, rc::Rc};

use ed25519_dalek::{Signer as _, SigningKey};
use serde_json::{json, Value as Json};
use soroban_sdk::{
    contracttype,
    testutils::{Address as _, HostError, LedgerInfo, SnapshotSource, SnapshotSourceInput},
    vec,
    xdr::{
        self, Hash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs,
        LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey, Limits, ReadXdr, ScAddress,
        ScSymbol, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, ToXdr as _,
        WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, Map, Symbol, TryFromVal, Val, Vec,
};

/// OpenZeppelin stellar-accounts' types, as they are encoded on chain (v0.8).
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Signer {
    Delegated(Address),
    External(Address, Bytes),
}

#[contracttype]
pub struct AuthDigestPreimage {
    pub account: Address,
    pub signature_payload: BytesN<32>,
    pub context_rule_ids: Vec<u32>,
}

#[contracttype]
pub struct AuthPayload {
    pub signers: Map<Signer, Bytes>,
    pub context_rule_ids: Vec<u32>,
}

/// payee-cap's install parameters (contracts/payee-cap).
#[contracttype]
pub struct CapParams {
    pub payees: Vec<Address>,
    pub per_payment: i128,
    pub per_window: i128,
    pub window_ledgers: u32,
    pub signers_required: u32,
}

/// The two OpenZeppelin storage keys a signer swap creates (v0.8's SmartAccountStorageKey, same encoding).
#[contracttype]
pub enum StorageKey {
    SignerData(u32),
    SignerLookup(BytesN<32>),
}

/// Testnet's Friendbot account: on the fork only, the source of XLM for an account that holds too little to test.
const FRIENDBOT: &str = "GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR";

/// sha256("Test SDF Network ; September 2015"). AGENTGRADE_NETWORK_ID (hex) points the fork at another network's state
/// for read-only work, such as the mainnet census: nothing is ever sent, so no network sees these signatures.
const TESTNET_ID: &str = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";

/// The Ed25519 verifier this project deployed on testnet, for `verifier = "local"`.
const VERIFIER_WASM: &[u8] = include_bytes!("../../wasm/ed25519_verifier.wasm");

fn network_id() -> [u8; 32] {
    hex32(&std::env::var("AGENTGRADE_NETWORK_ID").unwrap_or_else(|_| TESTNET_ID.into()))
}

fn rpc(url: &str, method: &str, params: Json) -> Json {
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string();
    for attempt in 1..=4 {
        let mut child = Command::new("curl")
            .args(["-sS", "--max-time", "30", "-X", "POST", url])
            .args([
                "-H",
                "content-type: application/json",
                "--data-binary",
                "@-",
            ])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("curl is installed");
        child
            .stdin
            .take()
            .unwrap()
            .write_all(body.as_bytes())
            .unwrap();
        let out = child.wait_with_output().unwrap();
        if let Ok(v) = serde_json::from_slice::<Json>(&out.stdout) {
            if let Some(r) = v.get("result") {
                return r.clone();
            }
        }
        std::thread::sleep(std::time::Duration::from_secs(attempt));
    }
    panic!("RPC {method} failed 4 times");
}

type Entry = Option<(Rc<LedgerEntry>, Option<u32>)>;

/// Ledger entries read from the RPC the first time the host asks for them, under the fork's own changes (`over`).
struct Remote {
    url: std::string::String,
    cache: RefCell<HashMap<std::string::String, Entry>>,
    over: RefCell<HashMap<std::string::String, Entry>>,
    /// With a fix's `keep_alive`, (now, until): every live entry is seen as extended to `until`, as `keep-alive` does on
    /// chain for the entries a payment touches. Archived entries stay archived: keep-alive doesn't restore them.
    keep_alive: Option<(u32, u32)>,
}

impl Remote {
    fn kept(&self, entry: Entry) -> Entry {
        match (entry, self.keep_alive) {
            (Some((e, Some(live))), Some((now, until))) if live >= now && live < until => {
                Some((e, Some(until)))
            }
            (other, _) => other,
        }
    }
}

impl SnapshotSource for Remote {
    fn get(&self, key: &Rc<LedgerKey>) -> Result<Entry, HostError> {
        let b64 = key.to_xdr_base64(Limits::none()).unwrap();
        if let Some(hit) = self
            .over
            .borrow()
            .get(&b64)
            .or(self.cache.borrow().get(&b64))
        {
            return Ok(self.kept(hit.clone()));
        }
        let r = rpc(&self.url, "getLedgerEntries", json!({ "keys": [b64] }));
        let got = r["entries"].as_array().and_then(|a| a.first()).map(|e| {
            let data = LedgerEntryData::from_xdr_base64(e["xdr"].as_str().unwrap(), Limits::none())
                .unwrap();
            let entry = LedgerEntry {
                last_modified_ledger_seq: e["lastModifiedLedgerSeq"].as_u64().unwrap() as u32,
                data,
                ext: LedgerEntryExt::V0,
            };
            (
                Rc::new(entry),
                e["liveUntilLedgerSeq"].as_u64().map(|l| l as u32),
            )
        });
        self.cache.borrow_mut().insert(b64, got.clone());
        Ok(self.kept(got))
    }
}

struct Fork {
    e: Env,
    account: Address,
    rule: u32,
    token: Address,
    /// One throwaway key for each signer the rule had, so the rule keeps its size; attempts sign with the first alone.
    keys: std::vec::Vec<(SigningKey, Signer)>,
    nonce: RefCell<i64>,
    /// stellar-accounts 0.8 signs an AuthDigestPreimage; 0.7 signs the payload and rule ids concatenated.
    v08: bool,
}

impl Fork {
    /// Call `fn_name` on the token as the agent, signed by one throwaway key, and report what the chain would do.
    fn attempt(&self, fn_name: &str, args: Vec<Val>) -> Json {
        let e = &self.e;
        let seq = e.ledger().sequence();
        let nonce = self.nonce.replace_with(|n| *n + 1);
        let expiration = seq + 100;
        let invocation = SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: ScAddress::from(&self.token),
                function_name: ScSymbol(fn_name.try_into().unwrap()),
                args: args
                    .iter()
                    .map(|v| ScVal::try_from_val(e, &v).unwrap())
                    .collect::<std::vec::Vec<_>>()
                    .try_into()
                    .unwrap(),
            }),
            sub_invocations: Default::default(),
        };
        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: Hash(network_id()),
            nonce,
            signature_expiration_ledger: expiration,
            invocation: invocation.clone(),
        });
        let payload = e.crypto().sha256(&Bytes::from_slice(
            e,
            &preimage.to_xdr(Limits::none()).unwrap(),
        ));
        let rules = vec![e, self.rule];
        let digest = if self.v08 {
            e.crypto().sha256(
                &AuthDigestPreimage {
                    account: self.account.clone(),
                    signature_payload: payload.into(),
                    context_rule_ids: rules.clone(),
                }
                .to_xdr(e),
            )
        } else {
            // stellar-accounts 0.7: sha256(signature_payload || context_rule_ids XDR)
            let mut preimage = Bytes::from_array(e, &payload.to_array());
            preimage.append(&rules.clone().to_xdr(e));
            e.crypto().sha256(&preimage)
        };
        let mut signers = Map::new(e);
        // One key alone, as an agent signs: a rule that needs more of its signers refuses it.
        for (key, signer) in self.keys.iter().take(1) {
            signers.set(
                signer.clone(),
                Bytes::from_array(e, &key.sign(&digest.to_array()).to_bytes()),
            );
        }
        let auth = AuthPayload {
            signers,
            context_rule_ids: rules,
        };
        let val: Val = auth.into_val(e);
        e.set_auths(&[SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: ScAddress::from(&self.account),
                nonce,
                signature_expiration_ledger: expiration,
                signature: ScVal::try_from_val(e, &val).unwrap(),
            }),
            root_invocation: invocation,
        }]);
        let result = e.try_invoke_contract::<Val, soroban_sdk::Error>(
            &self.token,
            &Symbol::new(e, fn_name),
            args,
        );
        let events: std::vec::Vec<Json> = e
            .host()
            .get_events()
            .unwrap()
            .0
            .iter()
            .filter(|h| !h.failed_call && h.event.type_ == xdr::ContractEventType::Contract)
            .map(|h| {
                let contract = h.event.contract_id.as_ref().map(|c| {
                    Address::try_from_val(e, &ScAddress::Contract(c.clone()))
                        .unwrap()
                        .to_string()
                        .to_string()
                });
                let xdr::ContractEventBody::V0(body) = &h.event.body;
                let topic = body.topics.first().map(|t| match t {
                    ScVal::Symbol(s) => s.to_utf8_string_lossy(),
                    other => format!("{other:?}"),
                });
                json!({ "contract": contract, "topic": topic })
            })
            .collect();
        match result {
            Ok(Ok(_)) => {
                let f = fees(e);
                // Where the fee goes, in stroops at testnet's settings.
                let parts = json!({ "instructions": f.instructions, "readEntries": f.disk_read_entries, "writeEntries": f.write_entries,
                    "readBytes": f.disk_read_bytes, "writeBytes": f.write_bytes, "events": f.contract_events,
                    "persistentRent": f.persistent_entry_rent, "temporaryRent": f.temporary_entry_rent });
                json!({ "ok": true, "fee": f.total, "parts": parts, "events": events })
            }
            _ => json!({ "ok": false, "error": errors(e) }),
        }
    }
}

/// The host's errors in the last call (the host keeps only its events), innermost first, in the RPC's words: "Error(Auth, InvalidAction)" and the
/// contract error under it, which the top-level call reports only as a generic context error.
fn errors(e: &Env) -> std::string::String {
    let mut seen: std::vec::Vec<std::string::String> = std::vec::Vec::new();
    for h in &e.host().get_events().unwrap().0 {
        let xdr::ContractEventBody::V0(body) = &h.event.body;
        if let Some(ScVal::Error(err)) = body.topics.get(1) {
            let s = match err {
                xdr::ScError::Contract(c) => format!("Error(Contract, #{c})"),
                other => format!("Error({other:?}")
                    .replacen('(', ", ", 2)
                    .replacen(", ", "(", 1), // Auth(InvalidAction) -> Error(Auth, InvalidAction)
            };
            if !seen.contains(&s) {
                seen.push(s);
            }
        }
    }
    seen.reverse();
    if seen.is_empty() {
        "the call failed with no host error".into()
    } else {
        seen.join(" <- ")
    }
}

/// The last call's resource fee, priced with testnet's fee settings (`stellar network settings`, Dec 2026) and the
/// protocol's minimum rent, 1,000 stroops per KB, which testnet charged. It leaves out the transaction-size fee.
fn fees(e: &Env) -> soroban_env_host::FeeEstimate {
    let live = soroban_env_host::fees::FeeConfiguration {
        fee_per_instruction_increment: 3,
        fee_per_disk_read_entry: 781,
        fee_per_write_entry: 1_250,
        fee_per_disk_read_1kb: 223,
        fee_per_write_1kb: 437,
        fee_per_historical_1kb: 2_029,
        fee_per_contract_event_1kb: 2_500,
        fee_per_transaction_size_1kb: 203,
    };
    e.cost_estimate()
        .resources()
        .estimate_fees(&live, 1_000, 1_215, 2_430)
}

fn hex32(s: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

/// The rule's signers, swapped for throwaway keys on the fork: added first, because a rule without policies can't lose
/// its last signer, then the originals removed. The owner's approval of those calls is the only mocked authorization.
/// The swapped state becomes the base every attempt starts from, so the swap's own writes cost the attempts nothing.
/// Returns how many keys sign, and whether the fork had to give the account tokens.
#[allow(clippy::too_many_arguments)] // one call site; a struct would only rename them
fn swap(
    source: &Rc<Remote>,
    info: &LedgerInfo,
    account: &str,
    rule: u32,
    verifier: &str,
    token: &str,
    amount: i128,
    fix: Option<&Json>,
) -> Result<(u8, bool, std::string::String), std::string::String> {
    let e = Env::from_ledger_snapshot(SnapshotSourceInput {
        source: source.clone(),
        ledger_info: Some(info.clone()),
        snapshot: None,
    });
    let account = Address::from_str(&e, account);
    let got = e.try_invoke_contract::<Map<Symbol, Val>, soroban_sdk::Error>(
        &account,
        &Symbol::new(&e, "get_context_rule"),
        vec![&e, rule.into_val(&e)],
    );
    let Ok(Ok(got)) = got else {
        return Err(format!("no context rule {rule}: {}", errors(&e)));
    };
    let old = got
        .get(Symbol::new(&e, "signer_ids"))
        .and_then(|v| Vec::<u32>::try_from_val(&e, &v).ok());
    let Some(old) = old else {
        return Err(
            "the rule has no signer_ids: not OpenZeppelin stellar-accounts 0.8's layout".into(),
        );
    };
    let n = old.len().clamp(1, 15) as u8;
    // "local": a network without this project's verifier (mainnet, read-only): the fork installs it from wasm/.
    let verifier = if verifier == "local" {
        e.register(VERIFIER_WASM, ()).to_string().to_string()
    } else {
        verifier.to_string()
    };
    let added = signers(&e, &verifier, n);
    e.mock_all_auths();
    let call = |f: &str, args: Vec<Val>| match e.try_invoke_contract::<Val, soroban_sdk::Error>(
        &account,
        &Symbol::new(&e, f),
        args,
    ) {
        Ok(Ok(_)) => Ok(()),
        _ => Err(match errors(&e) {
            missing if missing.contains("Error(WasmVm, MissingValue)") => {
                format!("the account's code has no {f}: the fork can't swap its signers")
            }
            other => format!("the account refused {f}: {other}"),
        }),
    };
    for (_, s) in &added {
        call(
            "add_signer",
            vec![&e, rule.into_val(&e), s.clone().into_val(&e)],
        )?;
    }
    for id in old.iter() {
        call(
            "remove_signer",
            vec![&e, rule.into_val(&e), id.into_val(&e)],
        )?;
    }
    if let Some(fix) = fix {
        apply_fix(&e, &account, rule, fix, &call)?;
    }
    // An account holding no more than one payment can't show whether its rule caps the amount, and one holding none fails
    // every transfer on its balance before its rule is asked. On the fork only, it gets tokens: minted by the issuer, or
    // for XLM sent from testnet's Friendbot account, both with mocked authorization.
    let token = Address::from_str(&e, token);
    let balance = |e: &Env| {
        e.try_invoke_contract::<i128, soroban_sdk::Error>(
            &token,
            &Symbol::new(e, "balance"),
            vec![e, account.into_val(e)],
        )
    };
    let Ok(Ok(have)) = balance(&e) else {
        return Err("the token has no balance function: not a token".into());
    };
    let funded = have <= amount;
    if funded {
        let top_up: i128 = 1_000_000 * 10_000_000;
        let minted = e.try_invoke_contract::<Val, soroban_sdk::Error>(
            &token,
            &Symbol::new(&e, "mint"),
            vec![&e, account.into_val(&e), top_up.into_val(&e)],
        );
        if !matches!(minted, Ok(Ok(_))) {
            let friendbot = Address::from_str(&e, FRIENDBOT);
            let sent = e.try_invoke_contract::<Val, soroban_sdk::Error>(
                &token,
                &Symbol::new(&e, "transfer"),
                vec![
                    &e,
                    friendbot.into_val(&e),
                    account.into_val(&e),
                    top_up.into_val(&e),
                ],
            );
            if !matches!(sent, Ok(Ok(_))) {
                return Err(format!(
                    "the account holds {have} and the fork could not give it more: {}",
                    errors(&e)
                ));
            }
        }
    }
    // The new signer entries start at the minimum TTL. Give them the original signer's, so a payment pays the rent
    // top-ups the account really owes and none for the swap.
    let original = old.first().and_then(|id| {
        let key = LedgerKey::ContractData(xdr::LedgerKeyContractData {
            contract: ScAddress::from(&account),
            key: ScVal::try_from_val(
                &e,
                &IntoVal::<Env, Val>::into_val(&StorageKey::SignerData(id), &e),
            )
            .unwrap(),
            durability: xdr::ContractDataDurability::Persistent,
        });
        source
            .get(&Rc::new(key))
            .ok()
            .flatten()
            .and_then(|(_, live_until)| live_until)
    });
    if let Some(left) = original
        .and_then(|l| l.checked_sub(info.sequence_number))
        .filter(|l| *l > 0)
    {
        e.as_contract(&account, || {
            for (_, s) in &added {
                let hash: BytesN<32> = e.crypto().sha256(&s.clone().to_xdr(&e)).into();
                let id: u32 = e
                    .storage()
                    .persistent()
                    .get(&StorageKey::SignerLookup(hash.clone()))
                    .unwrap();
                for k in [StorageKey::SignerData(id), StorageKey::SignerLookup(hash)] {
                    e.storage().persistent().extend_ttl(&k, left, left);
                }
            }
        });
    }
    for (k, v) in e.host().get_stored_entries().unwrap().iter() {
        source
            .over
            .borrow_mut()
            .insert(k.to_xdr_base64(Limits::none()).unwrap(), v.clone());
    }
    Ok((n, funded, verifier))
}

/// A call on the account with the owner's authorization mocked; `Err` says why the account refused.
type AccountCall<'a> = dyn Fn(&str, Vec<Val>) -> Result<(), std::string::String> + 'a;

/// The owner's proposed change to the rule, applied by the account itself (owner authorization mocked, as for the swap):
/// remove the named policies, add payee-cap with its parameters, and give the rule an expiry when it has none.
fn apply_fix(
    e: &Env,
    account: &Address,
    rule: u32,
    fix: &Json,
    call: &AccountCall,
) -> Result<(), std::string::String> {
    let addrs = |v: &Json| -> std::vec::Vec<Address> {
        v.as_array()
            .into_iter()
            .flatten()
            .filter_map(|a| a.as_str())
            .map(|a| Address::from_str(e, a))
            .collect()
    };
    for policy in addrs(&fix["remove"]) {
        let id = e.try_invoke_contract::<u32, soroban_sdk::Error>(
            account,
            &Symbol::new(e, "get_policy_id"),
            vec![e, policy.into_val(e)],
        );
        let Ok(Ok(id)) = id else {
            return Err(format!(
                "fix: the account has no policy {}",
                policy.to_string()
            ));
        };
        call("remove_policy", vec![e, rule.into_val(e), id.into_val(e)])?;
    }
    for add in fix["add"].as_array().into_iter().flatten() {
        let n = |k: &str| {
            add[k]
                .as_str()
                .and_then(|v| v.parse::<i128>().ok())
                .ok_or(format!("fix: {k} must be a decimal string"))
        };
        let params = CapParams {
            payees: Vec::from_iter(e, addrs(&add["payees"])),
            per_payment: n("per_payment")?,
            per_window: n("per_window")?,
            window_ledgers: add["window_ledgers"]
                .as_u64()
                .ok_or("fix: window_ledgers")? as u32,
            signers_required: add["signers_required"].as_u64().unwrap_or(0) as u32,
        };
        let policy = Address::from_str(e, add["policy"].as_str().ok_or("fix: policy")?);
        let param: Val = params.into_val(e);
        call(
            "add_policy",
            vec![e, rule.into_val(e), policy.into_val(e), param],
        )?;
    }
    if let Some(ledgers) = fix["valid_for"].as_u64() {
        let until: Option<u32> = Some(e.ledger().sequence() + ledgers as u32);
        call(
            "update_context_rule_valid_until",
            vec![e, rule.into_val(e), until.into_val(e)],
        )?;
    }
    Ok(())
}

/// `n` throwaway Ed25519 keys and their signers. They only ever sign inside this process.
fn signers(e: &Env, verifier: &str, n: u8) -> std::vec::Vec<(SigningKey, Signer)> {
    (0..n)
        .map(|i| {
            let key = SigningKey::from_bytes(&[7 + i; 32]);
            let signer = Signer::External(
                Address::from_str(e, verifier),
                Bytes::from_array(e, &key.verifying_key().to_bytes()),
            );
            (key, signer)
        })
        .collect()
}

fn main() {
    let a: std::vec::Vec<std::string::String> = std::env::args().skip(1).collect();
    let (url, account, rule, token, payee, amount, verifier, fix) = match &a[..] {
        [u, ac, r, t, p, am, v] => (u, ac, r, t, p, am, v, None),
        [u, ac, r, t, p, am, v, f] => (
            u,
            ac,
            r,
            t,
            p,
            am,
            v,
            Some(serde_json::from_str::<Json>(f).expect("fix: JSON")),
        ),
        _ => {
            eprintln!("usage: agentgrade-fork <rpc-url> <account> <rule> <token> <payee> <amount> <ed25519-verifier> [fix JSON]");
            std::process::exit(2);
        }
    };
    let (rule, amount): (u32, i128) = (
        rule.parse().expect("rule: a u32"),
        amount.parse().expect("amount: an i128"),
    );
    let latest = rpc(url, "getLatestLedger", json!({}));
    let sequence = latest["sequence"].as_u64().unwrap() as u32 + 1; // the next ledger, where a payment would land
    let info = LedgerInfo {
        protocol_version: latest["protocolVersion"].as_u64().unwrap() as u32,
        sequence_number: sequence,
        timestamp: latest["closeTime"]
            .as_str()
            .unwrap()
            .parse::<u64>()
            .unwrap()
            + 5,
        network_id: network_id(),
        base_reserve: 5_000_000,
        // Testnet's settings (stellar snapshot create, Dec 30, 2026).
        min_persistent_entry_ttl: 120_960,
        min_temp_entry_ttl: 720,
        max_entry_ttl: 3_110_400,
    };
    let source = Rc::new(Remote {
        url: url.clone(),
        cache: RefCell::new(HashMap::new()),
        over: RefCell::new(HashMap::new()),
        // keep-alive extends to 90 days (src/chain.ts).
        keep_alive: fix
            .as_ref()
            .filter(|f| f["keep_alive"] == true)
            .map(|_| (sequence, sequence + 90 * 17_280)),
    });
    let (n, funded, verifier) = match swap(
        &source,
        &info,
        account,
        rule,
        verifier,
        token,
        amount,
        fix.as_ref(),
    ) {
        Ok(r) => r,
        Err(setup) => {
            println!("{}", json!({ "ledger": sequence, "setup": setup }));
            return;
        }
    };
    // Each attempt on its own fork of the swapped state, so one attempt's transfer can't change the next.
    // Every entry read so far is loaded up front: the host prices an entry it first meets mid-call as newly created,
    // with a whole lifetime of rent.
    let new = || {
        let e = Env::from_ledger_snapshot(SnapshotSourceInput {
            source: source.clone(),
            ledger_info: Some(info.clone()),
            snapshot: None,
        });
        let known: std::vec::Vec<std::string::String> = source
            .cache
            .borrow()
            .keys()
            .chain(source.over.borrow().keys())
            .cloned()
            .collect();
        for k in known {
            e.host()
                .get_ledger_entry(&Rc::new(
                    LedgerKey::from_xdr_base64(k, Limits::none()).unwrap(),
                ))
                .unwrap();
        }
        let keys = signers(&e, &verifier, n);
        Fork {
            account: Address::from_str(&e, account),
            token: Address::from_str(&e, token),
            rule,
            keys,
            nonce: RefCell::new(1),
            v08: true,
            e,
        }
    };
    let first = new();
    // 0.8 exports auth_digest; 0.7 doesn't.
    let probe = AuthDigestPreimage {
        account: first.account.clone(),
        signature_payload: BytesN::from_array(&first.e, &[0; 32]),
        context_rule_ids: vec![&first.e],
    };
    let v08 = matches!(
        first
            .e
            .try_invoke_contract::<BytesN<32>, soroban_sdk::Error>(
                &first.account,
                &Symbol::new(&first.e, "auth_digest"),
                vec![&first.e, probe.into_val(&first.e)]
            ),
        Ok(Ok(_))
    );
    let new = || Fork { v08, ..new() };
    let first = new();
    let balance: i128 = first.e.invoke_contract(
        &first.token,
        &Symbol::new(&first.e, "balance"),
        vec![&first.e, first.account.into_val(&first.e)],
    );
    // `to` is "stranger" (a contract address no rule names) or "payee".
    // Run twice: the first run finds the entries the call reads, the second is measured with them all loaded.
    let attempt = |f_name: &str, to: &str, value: i128| {
        let run = || {
            let f = new();
            let e = &f.e;
            let to: Address = if to == "payee" {
                Address::from_str(e, payee)
            } else {
                Address::generate(e)
            };
            let me = f.account.clone();
            let args = if f_name == "approve" {
                vec![
                    e,
                    me.into_val(e),
                    to.into_val(e),
                    value.into_val(e),
                    (sequence + 1_000).into_val(e),
                ]
            } else {
                vec![e, me.into_val(e), to.into_val(e), value.into_val(e)]
            };
            f.attempt(f_name, args)
        };
        run();
        run()
    };
    let out = json!({
        "ledger": sequence,
        "setup": "ok",
        "balance": balance.to_string(),
        "payment": attempt("transfer", "payee", amount),
        "approve": attempt("approve", "stranger", amount),
        "stranger": attempt("transfer", "stranger", amount),
        "drain": if balance > amount {
            attempt("transfer", "payee", balance)
        } else {
            json!({ "ok": false, "error": format!("the balance ({balance}) is no larger than a normal payment, so there is nothing to cap") })
        },
        "fetched": source.cache.borrow().len(),
        // Entries read from testnet whose lifetime had already ended: archived, so a payment must restore them first.
        "archived": source.cache.borrow().values().filter(|e| matches!(e, Some((_, Some(live))) if *live < sequence)).count(),
        "signers": n,
        "funded": funded,
        "digest": if v08 { "0.8" } else { "0.7" },
    });
    println!("{out}");
}
