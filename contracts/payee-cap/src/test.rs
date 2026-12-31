extern crate std;
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, Events, Ledger, MuxedAddress as _},
    vec, Address, Env, Error, IntoVal, MuxedAddress, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

use crate::{CapError, CapParams, PayeeCap, PayeeCapClient, MAX_PAYEES};

const WINDOW: u32 = 100;

struct Setup {
    e: Env,
    policy: PayeeCapClient<'static>,
    account: Address,
    token: Address,
    payee: Address,
    rule: ContextRule,
}

impl Setup {
    /// Per payment 60, per window 100.
    fn params(&self) -> CapParams {
        CapParams {
            payees: vec![&self.e, self.payee.clone()],
            per_payment: 60,
            per_window: 100,
            window_ledgers: WINDOW,
            signers_required: 0,
        }
    }

    fn uninstalled() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_sequence_number(1_000);
        let policy = PayeeCapClient::new(&e, &e.register(PayeeCap, ()));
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
        Setup {
            e,
            policy,
            account,
            token,
            payee,
            rule,
        }
    }

    fn installed() -> Self {
        let s = Self::uninstalled();
        s.policy.install(&s.params(), &s.rule, &s.account);
        s
    }

    fn call(&self, contract: &Address, name: &str, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&self.e, name),
            args,
        })
    }

    fn transfer(&self, to: &Address, amount: i128) -> Context {
        let args = (self.account.clone(), to.clone(), amount).into_val(&self.e);
        self.call(&self.token, "transfer", args)
    }

    fn enforce(&self, context: &Context) -> Result<(), Error> {
        match self
            .policy
            .try_enforce(context, &self.rule.signers, &self.rule, &self.account)
        {
            Ok(_) => Ok(()),
            Err(err) => Err(err.unwrap()),
        }
    }

    fn pay(&self, amount: i128) -> Result<(), Error> {
        self.enforce(&self.transfer(&self.payee, amount))
    }

    fn install_error(&self, params: &CapParams) -> Error {
        self.policy
            .try_install(params, &self.rule, &self.account)
            .unwrap_err()
            .unwrap()
    }
}

fn denied(err: CapError) -> Result<(), Error> {
    Err(Error::from_contract_error(err as u32))
}

#[test]
fn allows_payment_to_listed_payee_at_the_cap() {
    assert_eq!(Setup::installed().pay(60), Ok(()));
}

#[test]
fn allows_muxed_payee() {
    let s = Setup::installed();
    let payee = MuxedAddress::generate(&s.e);
    let mut params = s.params();
    params.payees = vec![&s.e, payee.address()];
    s.policy.uninstall(&s.rule, &s.account);
    s.policy.install(&params, &s.rule, &s.account);
    let args = (s.account.clone(), payee, 1i128).into_val(&s.e);
    assert_eq!(s.enforce(&s.call(&s.token, "transfer", args)), Ok(()));
}

#[test]
fn blocks_approve() {
    let s = Setup::installed();
    let args = (s.account.clone(), s.payee.clone(), 1i128, 2_000u32).into_val(&s.e);
    assert_eq!(
        s.enforce(&s.call(&s.token, "approve", args)),
        denied(CapError::NotATransfer)
    );
}

#[test]
fn blocks_transfer_on_another_contract() {
    let s = Setup::installed();
    let args = (s.account.clone(), s.payee.clone(), 1i128).into_val(&s.e);
    let other = Address::generate(&s.e);
    assert_eq!(
        s.enforce(&s.call(&other, "transfer", args)),
        denied(CapError::NotATransfer)
    );
}

#[test]
fn blocks_transfer_from_someone_else() {
    let s = Setup::installed();
    let args = (Address::generate(&s.e), s.payee.clone(), 1i128).into_val(&s.e);
    assert_eq!(
        s.enforce(&s.call(&s.token, "transfer", args)),
        denied(CapError::NotATransfer)
    );
}

#[test]
fn blocks_malformed_arguments() {
    let s = Setup::installed();
    let short = (s.account.clone(), s.payee.clone()).into_val(&s.e);
    assert_eq!(
        s.enforce(&s.call(&s.token, "transfer", short)),
        denied(CapError::NotATransfer)
    );
    let wrong_type = (s.account.clone(), s.payee.clone(), 1u32).into_val(&s.e);
    assert_eq!(
        s.enforce(&s.call(&s.token, "transfer", wrong_type)),
        denied(CapError::NotATransfer)
    );
}

#[test]
fn blocks_unlisted_payee() {
    let s = Setup::installed();
    let stranger = Address::generate(&s.e);
    assert_eq!(
        s.enforce(&s.transfer(&stranger, 1)),
        denied(CapError::PayeeNotAllowed)
    );
}

#[test]
fn blocks_zero_and_negative_amounts() {
    let s = Setup::installed();
    assert_eq!(s.pay(0), denied(CapError::NotATransfer));
    assert_eq!(s.pay(-1), denied(CapError::NotATransfer));
}

#[test]
fn blocks_payment_over_the_payment_cap() {
    assert_eq!(Setup::installed().pay(61), denied(CapError::OverPaymentCap));
}

#[test]
fn blocks_payments_that_exceed_the_window_cap() {
    let s = Setup::installed();
    assert_eq!(s.pay(60), Ok(()));
    assert_eq!(s.pay(41), denied(CapError::OverWindowCap));
    assert_eq!(s.pay(40), Ok(()));
    assert_eq!(s.pay(1), denied(CapError::OverWindowCap));
}

#[test]
fn blocks_the_double_spend_around_a_window_restart() {
    let s = Setup::installed();
    s.e.ledger().set_sequence_number(1_000 + WINDOW - 1);
    s.pay(60).unwrap();
    s.pay(40).unwrap();
    s.e.ledger().set_sequence_number(1_000 + WINDOW);
    assert_eq!(s.pay(1), denied(CapError::OverWindowCap));
}

#[test]
fn budget_returns_within_one_bucket_after_the_full_window() {
    let s = Setup::installed();
    s.pay(60).unwrap();
    s.pay(40).unwrap();
    s.e.ledger().set_sequence_number(1_000 + WINDOW - 1);
    assert_eq!(s.pay(1), denied(CapError::OverWindowCap));
    s.e.ledger()
        .set_sequence_number(1_000 + WINDOW + WINDOW.div_ceil(8));
    assert_eq!(s.pay(60), Ok(()));
    assert_eq!(s.pay(41), denied(CapError::OverWindowCap));
}

#[test]
fn never_more_than_the_window_cap_in_any_span_of_window_ledgers() {
    let s = Setup::installed();
    let mut seed: u32 = 7;
    let mut paid: std::vec::Vec<(u32, i128)> = std::vec::Vec::new();
    let mut ledger = 1_000;
    for _ in 0..2_000 {
        seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        ledger += seed % 9; // sometimes the same ledger, sometimes a jump
        s.e.ledger().set_sequence_number(ledger);
        let amount = 1 + (seed >> 8) as i128 % 60;
        if s.pay(amount).is_ok() {
            paid.push((ledger, amount));
        }
    }
    assert!(paid.len() > 100, "the schedule should accept many payments");
    for &(start, _) in &paid {
        let spent: i128 = paid
            .iter()
            .filter(|(l, _)| *l >= start && *l < start + WINDOW)
            .map(|(_, a)| a)
            .sum();
        assert!(
            spent <= 100,
            "{spent} spent in the {WINDOW} ledgers from {start}"
        );
    }
}

#[test]
fn rules_have_separate_budgets() {
    let mut s = Setup::installed();
    s.pay(60).unwrap();
    s.pay(40).unwrap();
    s.rule.id = 2;
    s.policy.install(&s.params(), &s.rule, &s.account);
    assert_eq!(s.pay(60), Ok(()));
}

#[test]
fn requires_every_rule_signer() {
    let s = Setup::installed();
    let none = Vec::new(&s.e);
    let err = s
        .policy
        .try_enforce(&s.transfer(&s.payee, 1), &none, &s.rule, &s.account);
    assert_eq!(
        err.unwrap_err().unwrap(),
        Error::from_contract_error(CapError::MissingSignature as u32)
    );
}

#[test]
fn signers_required_keeps_a_rule_any_one_of_whose_keys_may_pay() {
    let mut s = Setup::uninstalled();
    let (a, b) = (
        Signer::Delegated(Address::generate(&s.e)),
        Signer::Delegated(Address::generate(&s.e)),
    );
    s.rule.signers = vec![&s.e, a.clone(), b];
    s.rule.signer_ids = vec![&s.e, 0, 1];
    let one = vec![&s.e, a];
    let pay_with = |s: &Setup, signers: &Vec<Signer>| {
        s.policy
            .try_enforce(&s.transfer(&s.payee, 1), signers, &s.rule, &s.account)
            .map(|_| ())
            .map_err(|e| e.unwrap())
    };
    // 0 means every signer: one of two is refused.
    s.policy.install(&s.params(), &s.rule, &s.account);
    assert_eq!(pay_with(&s, &one), denied(CapError::MissingSignature));
    assert_eq!(pay_with(&s, &s.rule.signers.clone()), Ok(()));
    // 1 of 2: one key pays, still only to the payee and under the caps.
    s.policy.uninstall(&s.rule, &s.account);
    s.policy.install(
        &CapParams {
            signers_required: 1,
            ..s.params()
        },
        &s.rule,
        &s.account,
    );
    assert_eq!(pay_with(&s, &one), Ok(()));
    let stranger = Address::generate(&s.e);
    assert_eq!(
        s.policy
            .try_enforce(&s.transfer(&stranger, 1), &one, &s.rule, &s.account)
            .map(|_| ())
            .map_err(|e| e.unwrap()),
        denied(CapError::PayeeNotAllowed)
    );
    // More than the rule has means all of them.
    s.policy.uninstall(&s.rule, &s.account);
    s.policy.install(
        &CapParams {
            signers_required: 5,
            ..s.params()
        },
        &s.rule,
        &s.account,
    );
    assert_eq!(pay_with(&s, &one), denied(CapError::MissingSignature));
}

#[test]
fn requires_the_accounts_authorization() {
    let s = Setup::installed();
    s.e.set_auths(&[]);
    assert!(s.pay(1).is_err());
    let params = s.params();
    assert!(s.policy.try_install(&params, &s.rule, &s.account).is_err());
    assert!(s.policy.try_uninstall(&s.rule, &s.account).is_err());
}

#[test]
fn payment_emits_no_event() {
    let s = Setup::installed();
    s.pay(1).unwrap();
    assert!(s.e.events().all().events().is_empty());
}

#[test]
fn written_state_does_not_grow_and_pays_no_rent() {
    let s = Setup::installed();
    s.pay(1).unwrap();
    let first = s.e.cost_estimate().resources().write_bytes;
    assert!(first > 0);
    for _ in 0..20 {
        s.pay(2).unwrap();
        assert_eq!(s.e.cost_estimate().resources().write_bytes, first);
        assert_eq!(s.e.cost_estimate().fee().persistent_entry_rent, 0);
    }
}

#[test]
fn uninstall_removes_the_policy() {
    let s = Setup::installed();
    s.policy.uninstall(&s.rule, &s.account);
    assert_eq!(s.pay(1), denied(CapError::NotInstalled));
}

#[test]
fn reinstall_cannot_reset_the_budget_in_place() {
    let s = Setup::installed();
    let params = s.params();
    assert_eq!(
        s.install_error(&params),
        Error::from_contract_error(CapError::AlreadyInstalled as u32)
    );
}

#[test]
fn rejects_invalid_params() {
    let mut s = Setup::uninstalled();
    let ok = s.params();
    let invalid = Error::from_contract_error(CapError::InvalidParams as u32);
    let mut too_many = Vec::new(&s.e);
    for _ in 0..=MAX_PAYEES {
        too_many.push_back(Address::generate(&s.e));
    }
    for bad in [
        CapParams {
            payees: Vec::new(&s.e),
            ..ok.clone()
        },
        CapParams {
            payees: too_many,
            ..ok.clone()
        },
        CapParams {
            per_payment: 0,
            ..ok.clone()
        },
        CapParams {
            per_window: 59,
            ..ok.clone()
        },
        CapParams {
            window_ledgers: 0,
            ..ok.clone()
        },
    ] {
        assert_eq!(s.install_error(&bad), invalid);
    }
    s.rule.context_type = ContextRuleType::Default;
    assert_eq!(s.install_error(&ok), invalid);
}
