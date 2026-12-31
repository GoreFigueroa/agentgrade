//! OpenZeppelin's `recipient_guard` and our `payee-cap`, each installed on the agent's rule, through the agent's real
//! authorization (`__check_auth`, a real Ed25519 signature, no auth mocking), as in `test.rs`.
extern crate std;
use ed25519_dalek::{Signer as _, SigningKey};
use ed25519_verifier::Ed25519Verifier;
use oz_recipient_guard::OzRecipientGuard;
use payee_cap::{CapParams, PayeeCap};
use soroban_sdk::{
    auth::{Context, ContractContext},
    map,
    testutils::{Address as _, Ledger},
    vec,
    xdr::ToXdr as _,
    Address, Bytes, BytesN, Env, IntoVal, Map, MuxedAddress, String, Symbol, Val,
};
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, ContextRuleType, Signer};

use crate::{AgentAccount, AgentAccountClient};

#[derive(Clone, Copy, Debug)]
enum Policy {
    RecipientGuard,
    PayeeCap,
}

struct Setup {
    e: Env,
    account: Address,
    agent: SigningKey,
    agent_signer: Signer,
    token: Address,
    payee: Address,
    rule: u32,
}

fn setup(policy: Policy) -> Setup {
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
    let (token, payee) = (Address::generate(&e), Address::generate(&e));
    let agent_signer = Signer::External(verifier.clone(), key(&agent));
    let (policy_address, params): (Address, Val) = match policy {
        Policy::RecipientGuard => (
            e.register(OzRecipientGuard, ()),
            oz_recipient_guard::RecipientGuardAccountParams {
                recipients: vec![&e, MuxedAddress::from(payee.clone())],
            }
            .into_val(&e),
        ),
        Policy::PayeeCap => (
            e.register(PayeeCap, ()),
            CapParams {
                payees: vec![&e, payee.clone()],
                per_payment: 1_000,
                per_window: 10_000,
                window_ledgers: 17_280,
                signers_required: 0,
            }
            .into_val(&e),
        ),
    };
    e.mock_all_auths(); // only to let the owner add the agent's rule; the measured call below mocks nothing
    let rule = AgentAccountClient::new(&e, &account).add_context_rule(
        &ContextRuleType::CallContract(token.clone()),
        &String::from_str(&e, "agent"),
        &None,
        &vec![&e, agent_signer.clone()],
        &Map::from_array(&e, [(policy_address, params)]),
    );
    e.set_auths(&[]);
    Setup {
        e,
        account,
        agent,
        agent_signer,
        token,
        payee,
        rule: rule.id,
    }
}

/// The agent signs `transfer(account, to, 1)` and the account checks it.
fn pay(s: &Setup, to: &Address) -> bool {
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
        args: (s.account.clone(), to.clone(), 1i128).into_val(&s.e),
    });
    s.e.try_invoke_contract_check_auth::<soroban_sdk::Error>(
        &s.account,
        &payload,
        auth.into_val(&s.e),
        &vec![&s.e, transfer],
    )
    .is_ok()
}

#[test]
fn both_policies_authorize_a_listed_payee_and_refuse_an_unlisted_one() {
    for policy in [Policy::RecipientGuard, Policy::PayeeCap] {
        let s = setup(policy);
        assert!(pay(&s, &s.payee), "{policy:?}: listed payee");
        assert!(
            !pay(&s, &Address::generate(&s.e)),
            "{policy:?}: unlisted payee"
        );
    }
}

/// Prints the second payment's resources and rent-free fee (the first pays the account's initial rent top-ups).
/// Run with `cargo test -p agent-account policy_cost -- --nocapture`.
#[test]
fn policy_cost() {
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
    for policy in [Policy::RecipientGuard, Policy::PayeeCap] {
        let s = setup(policy);
        assert!(pay(&s, &s.payee));
        assert!(pay(&s, &s.payee));
        let r = s.e.cost_estimate().resources();
        let f = r.estimate_fees(&live, 1_000, 1_215, 2_430);
        std::println!(
            "{policy:?}: instructions {} read_entries {} write_entries {} read_bytes {} write_bytes {} \
             events_bytes {} | fee without rent {} (rent {})",
            r.instructions,
            r.disk_read_entries + r.memory_read_entries,
            r.write_entries,
            r.disk_read_bytes,
            r.write_bytes,
            r.contract_events_size_bytes,
            f.total - f.persistent_entry_rent,
            f.persistent_entry_rent,
        );
    }
}
