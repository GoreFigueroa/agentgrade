//! How long an agent account stays cheap to pay from while idle, after `keepAlive` extends its entries to 90 days.
//!
//! Runs the agent's real authorization (`__check_auth`, a real Ed25519 signature through the verifier contract), with
//! no auth mocking, because that is the path where OpenZeppelin's account tops up its entries' rent.
extern crate std;
use ed25519_dalek::{Signer as _, SigningKey};
use ed25519_verifier::Ed25519Verifier;
use soroban_sdk::{
    auth::{Context, ContractContext},
    map,
    testutils::{Address as _, Ledger},
    vec,
    xdr::{ContractDataDurability, LedgerKey, ScAddress, ScVal, ToXdr as _},
    Address, Bytes, BytesN, Env, IntoVal, Map, String, Symbol, TryFromVal, Val,
};
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, ContextRuleType, Signer};

use crate::{AgentAccount, AgentAccountClient};

const DAY: u32 = 17_280;
const KEEP_ALIVE_DAYS: u32 = 90;

struct Setup {
    e: Env,
    account: Address,
    agent: SigningKey,
    agent_signer: Signer,
    token: Address,
    rule: u32,
}

fn setup() -> Setup {
    let e = Env::default();
    e.ledger().set_sequence_number(1_000);
    let verifier = e.register(Ed25519Verifier, ());
    let key = |k: &SigningKey| Bytes::from_array(&e, &k.verifying_key().to_bytes());
    let (owner, agent) = (
        SigningKey::from_bytes(&[1; 32]),
        SigningKey::from_bytes(&[2; 32]),
    );
    let account = e.register(
        AgentAccount,
        (Signer::External(verifier.clone(), key(&owner)),),
    );
    let token = Address::generate(&e);
    let agent_signer = Signer::External(verifier.clone(), key(&agent));
    e.mock_all_auths(); // only to let the owner add the agent's rule; the measured call below mocks nothing
    let rule = AgentAccountClient::new(&e, &account).add_context_rule(
        &ContextRuleType::CallContract(token.clone()),
        &String::from_str(&e, "agent"),
        &None, // no expiry: this test measures rent, not session expiry
        &vec![&e, agent_signer.clone()],
        &Map::new(&e),
    );
    e.set_auths(&[]);
    Setup {
        e,
        account,
        agent,
        agent_signer,
        token,
        rule: rule.id,
    }
}

/// What keepAlive does on testnet: extend every persistent entry, and each contract's instance and code, to 90 days.
fn keep_alive(s: &Setup) {
    let ttl = KEEP_ALIVE_DAYS * DAY;
    for (key, _) in s.e.to_ledger_snapshot().ledger_entries {
        match *key {
            LedgerKey::ContractData(d) if d.durability == ContractDataDurability::Persistent => {
                let ScAddress::Contract(_) = d.contract else {
                    continue;
                };
                let contract = Address::try_from_val(&s.e, &d.contract).unwrap();
                if matches!(d.key, ScVal::LedgerKeyContractInstance) {
                    s.e.deployer().extend_ttl(contract, ttl, ttl);
                } else {
                    let k = Val::try_from_val(&s.e, &d.key).unwrap();
                    s.e.as_contract(&contract, || {
                        s.e.storage().persistent().extend_ttl(&k, ttl, ttl)
                    });
                }
            }
            _ => {}
        }
    }
}

/// Rent the agent's authorization of one payment pays, `days` after keepAlive.
fn rent_after_idle(days: u32) -> i64 {
    let s = setup();
    keep_alive(&s);
    s.e.ledger().with_mut(|l| l.sequence_number += days * DAY);

    let payload = BytesN::<32>::from_array(&s.e, &[9; 32]);
    let rules = vec![&s.e, s.rule];
    let preimage = AuthDigestPreimage {
        account: s.account.clone(),
        signature_payload: payload.clone(),
        context_rule_ids: rules.clone(),
    };
    let digest = s.e.crypto().sha256(&preimage.to_xdr(&s.e));
    let signature = Bytes::from_array(&s.e, &s.agent.sign(&digest.to_array()).to_bytes());
    let auth = AuthPayload {
        signers: map![&s.e, (s.agent_signer.clone(), signature)],
        context_rule_ids: rules,
    };
    let transfer = Context::Contract(ContractContext {
        contract: s.token.clone(),
        fn_name: Symbol::new(&s.e, "transfer"),
        args: (s.account.clone(), Address::generate(&s.e), 1i128).into_val(&s.e),
    });
    s.e.try_invoke_contract_check_auth::<soroban_sdk::Error>(
        &s.account,
        &payload,
        auth.into_val(&s.e),
        &vec![&s.e, transfer],
    )
    .expect("the agent's signature is valid");
    s.e.cost_estimate().fee().persistent_entry_rent
}

#[test]
fn an_idle_account_pays_no_rent_for_60_days_after_keep_alive() {
    for days in [0, 30, 60] {
        assert_eq!(rent_after_idle(days), 0, "after {days} idle days");
    }
}

#[test]
fn from_day_61_the_account_tops_up_its_entries_at_the_payers_expense() {
    // 90 - 61 = 29 days left: OpenZeppelin's account extends entries that fall below 29 days, at the payer's expense.
    for days in [61, 75, 89] {
        assert!(rent_after_idle(days) > 0, "after {days} idle days");
    }
}
