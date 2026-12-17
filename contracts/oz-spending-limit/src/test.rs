//! Pins why a payment through the stock policy is expensive on testnet: it grows its history on every payment.
//! These tests describe OpenZeppelin's code as published; they don't test ours.
extern crate std;
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, Ledger},
    vec, Address, Env, IntoVal, String, Symbol,
};
use stellar_accounts::{
    policies::spending_limit::{SpendingLimitAccountParams, SpendingLimitStorageKey},
    smart_account::{ContextRule, ContextRuleType, Signer},
};

use crate::{OzSpendingLimit, OzSpendingLimitClient};

const DAY: u32 = 17_280;

/// Installs the policy, sets its entry's lifetime to `days`, pays `payments` times, and returns the last payment's
/// fee estimate.
fn last_payment_fee(days: u32, payments: u32) -> [i64; 5] {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(1_000);
    let policy = OzSpendingLimitClient::new(&e, &e.register(OzSpendingLimit, ()));
    let (account, token, payee) = (
        Address::generate(&e),
        Address::generate(&e),
        Address::generate(&e),
    );
    let rule = ContextRule {
        id: 1,
        context_type: ContextRuleType::CallContract(token.clone()),
        name: String::from_str(&e, "agent"),
        signers: vec![&e, Signer::Delegated(Address::generate(&e))],
        signer_ids: vec![&e, 0],
        policies: vec![&e, policy.address.clone()],
        policy_ids: vec![&e, 0],
        valid_until: None,
    };
    let params = SpendingLimitAccountParams {
        spending_limit: 1_000_000,
        period_ledgers: DAY,
    };
    policy.install(&params, &rule, &account);
    e.as_contract(&policy.address, || {
        let key = SpendingLimitStorageKey::AccountContext(account.clone(), rule.id);
        e.storage()
            .persistent()
            .extend_ttl(&key, days * DAY, days * DAY);
    });
    let pay = Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: Symbol::new(&e, "transfer"),
        args: (account.clone(), payee.clone(), 1i128).into_val(&e),
    });
    for _ in 0..payments {
        e.ledger().with_mut(|l| l.sequence_number += 1);
        policy.enforce(&pay, &rule.signers, &rule, &account);
    }
    let f = e.cost_estimate().fee();
    [
        f.total,
        f.persistent_entry_rent,
        f.contract_events,
        f.write_bytes,
        f.instructions,
    ]
}

const RENT: usize = 1;
const EVENTS: usize = 2;

#[test]
fn each_payment_pays_rent_in_proportion_to_the_entrys_remaining_lifetime() {
    let (month, quarter) = (last_payment_fee(30, 1)[RENT], last_payment_fee(90, 1)[RENT]);
    assert!(month > 0);
    // 3x the lifetime left, ~3x the rent: the growth is charged for every remaining ledger.
    assert!(
        (quarter * 10 / month - 30).abs() <= 1,
        "30 days: {month}, 90 days: {quarter}"
    );
}

#[test]
fn rent_per_payment_does_not_fall_as_the_history_grows() {
    let (first, fiftieth) = (
        last_payment_fee(90, 1)[RENT],
        last_payment_fee(90, 50)[RENT],
    );
    assert!(
        fiftieth * 100 >= first * 99,
        "payment 1: {first}, payment 50: {fiftieth}"
    );
}

#[test]
fn each_payment_emits_an_event() {
    assert!(last_payment_fee(30, 1)[EVENTS] > 0);
}
