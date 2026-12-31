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

/// `extra` more agent rules on the same account, added after the measured one, like the demo's other rules.
fn setup_with(extra: u32) -> Setup {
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
    for i in 0..extra {
        AgentAccountClient::new(&e, &account).add_context_rule(
            &ContextRuleType::CallContract(token.clone()),
            &String::from_str(
                &e,
                ["rule a", "rule b", "rule c", "rule d", "rule e"][i as usize],
            ),
            &None,
            &vec![&e, agent_signer.clone()],
            &Map::new(&e),
        );
    }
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
    rent(true, days)
}

/// Rent the agent's first payment pays on a brand-new account.
fn rent_without_keep_alive() -> i64 {
    rent(false, 0)
}

fn rent(keep: bool, days: u32) -> i64 {
    rent_with(0, keep, days)
}

fn rent_with(extra: u32, keep: bool, days: u32) -> i64 {
    let s = setup_with(extra);
    if keep {
        keep_alive(&s);
    }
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
    // Priced with the live network settings rather than the SDK's fixed snapshot: mainnet and testnet had the same fee
    // settings on Dec 25, 2026 (`stellar network settings`), and both charged the protocol minimum rent, 1,000
    // stroops per KB, because their state was under its target size. Rent also pays a fixed write fee per extended
    // entry, which doesn't scale with the rent price.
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
    s.e.cost_estimate()
        .resources()
        .estimate_fees(&live, LIVE_RENT_PER_KB, 1_215, 2_430)
        .persistent_entry_rent
}

/// The protocol's minimum rent price, stroops per KB, which both networks charged on Dec 25, 2026.
const LIVE_RENT_PER_KB: i64 = 1_000;
/// x402's default fee ceiling, in stroops.
const X402_MAX_FEE: i64 = 50_000;
/// The rent-free payment fee measured on testnet after keepAlive, no policy (docs/demo-run-2026-12-25.txt).
const PAYMENT_FEE_WITHOUT_RENT: i64 = 16_066;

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

#[test]
fn a_brand_new_account_pays_more_rent_than_x402_allows() {
    // Without keepAlive the first payment extends every entry from its initial lifetime. This prices at 243,953.
    // Testnet measured 220,404 (Dec 25) and 287,824 (Dec 27) of rent for that payment (resource fee minus the
    // rent-free fee): the model sits between them, 10% above the first and 15% below the second.
    assert!(rent_without_keep_alive() > X402_MAX_FEE);
}

#[test]
fn the_accounts_other_rules_dont_change_the_rent() {
    // A payment touches only its own rule's entries, so an account with more rules (the demo's has several) prices
    // the same.
    for extra in 1..=4 {
        assert_eq!(rent_with(extra, false, 0), rent_without_keep_alive());
        assert_eq!(rent_with(extra, true, 64), rent_after_idle(64));
    }
}

/// The first idle day x402 refuses a payment whose rent-free fee is `fee`, with rent scaled by `scale`.
fn first_refused_day(fee: i64, scale: f64) -> u32 {
    (60..=89)
        .find(|&days| fee + (rent_after_idle(days) as f64 * scale) as i64 > X402_MAX_FEE)
        .expect("refused before day 90")
}

/// Rent-free fees measured on testnet after keepAlive, payee-cap rule, same account, Dec 30, 2026: an Ed25519 agent
/// and an ML-DSA-44 agent (contracts/ml-dsa-verifier), whose signature carries its 1,312-byte key and 2,420 bytes of
/// signature (docs/demo-run-2026-12-30-pq.txt).
const ED25519_CAPPED_FEE: i64 = 18_638;
const ML_DSA_44_CAPPED_FEE: i64 = 27_453;

#[test]
fn a_post_quantum_agent_is_refused_at_most_a_day_earlier() {
    // Both signers store a 32-byte key (the ML-DSA verifier stores a SHA-256 commitment), so they pay the same rent;
    // only the post-quantum signature's size raises the fee, which leaves less room under x402's ceiling. With rent 18%
    // or more above this model the two fall on the same day: each idle day's rent outweighs the signature.
    assert_eq!(first_refused_day(ED25519_CAPPED_FEE, 1.0), 64);
    assert_eq!(first_refused_day(ML_DSA_44_CAPPED_FEE, 1.0), 63);
    for scale in [0.80, 0.90, 1.18, 1.25, 1.77, 2.0] {
        let (ed, pq) = (
            first_refused_day(ED25519_CAPPED_FEE, scale),
            first_refused_day(ML_DSA_44_CAPPED_FEE, scale),
        );
        assert!(
            pq <= ed && ed - pq <= 1,
            "rent x{scale}: ed25519 day {ed}, ML-DSA-44 day {pq}"
        );
    }
}

#[test]
fn x402_refuses_an_idle_agents_payment_around_two_months_idle() {
    // Day 61 adds ~10,700 stroops of rent and each further idle day ~8,100, until the fee passes x402's ceiling:
    // day 64 as priced here (Dec 25's rent price). The model was within -10%..+18% of testnet's Dec 25 and Dec 27
    // measurements. On Dec 30 testnet charged 1.77x the model for a new account's first payment (446,797 - 16,089
    // stroops vs 243,953, docs/demo-run-2026-12-30.txt): day 63. With rent anywhere from 20% lower to 3x higher the
    // first refused day is 62 to 65. On Dec 31 (14:47 UTC) testnet charged 2.11x (529,666 - 16,098 stroops,
    // docs/demo-run-2026-12-31.txt): day 62.
    let first_refused = |scale: f64| first_refused_day(PAYMENT_FEE_WITHOUT_RENT, scale);
    assert_eq!(first_refused(1.0), 64);
    assert_eq!(first_refused(1.77), 63);
    assert_eq!(first_refused(2.11), 62);
    for scale in [0.80, 0.90, 1.18, 1.25, 1.5, 2.0, 3.0] {
        assert!((62..=65).contains(&first_refused(scale)), "rent x{scale}");
    }
}
