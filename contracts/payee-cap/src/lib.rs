//! Spending policy for an agent's session key on an OpenZeppelin smart account.
//!
//! The agent may only call `transfer` on the rule's token, from the account, to a listed payee, within a per-payment
//! and a per-window cap. Built to stay payable through x402: a payment emits no policy event, never extends a TTL,
//! and overwrites one fixed-size entry instead of growing a history.
//!
//! The window rolls: in no span of `window_ledgers` ledgers can the agent spend more than `per_window`. It is kept in
//! fixed-size state: the window is split into 8 buckets, and a payment must fit under the cap counting the last 9
//! buckets, which cover every span of `window_ledgers` ending now. So spent budget comes back up to one bucket (1/8 of
//! the window) later than an exact rolling window would allow, never earlier.
#![no_std]
use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short, Address,
    Env, MuxedAddress, TryFromVal, Val, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

#[cfg(test)]
mod test;

pub const MAX_PAYEES: u32 = 32;
/// The window is split into this many buckets; one more is kept so any span of the window fits inside them.
const BUCKETS: u32 = 8;
const SLOTS: u32 = BUCKETS + 1;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum CapError {
    NotInstalled = 1,
    AlreadyInstalled = 2,
    InvalidParams = 3,
    MissingSignature = 4,
    NotATransfer = 5,
    PayeeNotAllowed = 6,
    OverPaymentCap = 7,
    OverWindowCap = 8,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CapParams {
    pub payees: Vec<Address>,
    pub per_payment: i128,
    pub per_window: i128,
    pub window_ledgers: u32,
    /// How many of the rule's signers must sign a payment: 0, or more than the rule has, means all of them. A rule
    /// that lets any one of its keys pay (1 of 2, say) keeps that; payee-cap then only narrows where and how much.
    pub signers_required: u32,
}

/// Fixed size (always `SLOTS` totals): overwritten on each payment, so it never owes rent for growth.
#[contracttype]
struct Window {
    /// Index of the newest bucket, counted from ledger 0 in buckets of `window_ledgers / BUCKETS`, rounded up.
    newest: u32,
    /// Amount spent per bucket, in a ring indexed by `bucket % SLOTS`.
    spent: Vec<i128>,
}

impl Window {
    fn new(e: &Env, bucket: u32) -> Self {
        let mut spent = Vec::new(e);
        for _ in 0..SLOTS {
            spent.push_back(0);
        }
        Window {
            newest: bucket,
            spent,
        }
    }

    /// Clears the buckets that fell out of the window since the newest one, then makes `bucket` the newest.
    fn advance(&mut self, bucket: u32) {
        for b in self.newest + 1..=bucket.min(self.newest + SLOTS) {
            self.spent.set(b % SLOTS, 0);
        }
        self.newest = self.newest.max(bucket);
    }

    fn total(&self) -> i128 {
        self.spent.iter().sum()
    }
}

fn bucket(e: &Env, window_ledgers: u32) -> u32 {
    e.ledger().sequence() / window_ledgers.div_ceil(BUCKETS)
}

/// Both entries belong to one (smart account, context rule id).
#[contracttype]
enum Key {
    Params(Address, u32),
    Window(Address, u32),
}

#[contract]
pub struct PayeeCap;

#[contractimpl]
impl Policy for PayeeCap {
    type AccountParams = CapParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let store = e.storage().persistent();
        let params: CapParams = store
            .get(&Key::Params(smart_account.clone(), context_rule.id))
            .unwrap_or_else(|| panic_with_error!(e, CapError::NotInstalled));

        // OpenZeppelin leaves signer validation to the policy when a rule has one.
        let all = context_rule.signers.len();
        let required = match params.signers_required {
            0 => all,
            n => n.min(all),
        };
        if authenticated_signers.is_empty() || authenticated_signers.len() < required {
            panic_with_error!(e, CapError::MissingSignature)
        }
        let (payee, amount) = parse_transfer(e, context, &context_rule, &smart_account)
            .unwrap_or_else(|| panic_with_error!(e, CapError::NotATransfer));

        if !params.payees.contains(&payee) {
            panic_with_error!(e, CapError::PayeeNotAllowed)
        }
        if amount > params.per_payment {
            panic_with_error!(e, CapError::OverPaymentCap)
        }

        let key = Key::Window(smart_account, context_rule.id);
        let mut window: Window = store
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(e, CapError::NotInstalled));
        let now = bucket(e, params.window_ledgers);
        window.advance(now);
        if amount > params.per_window - window.total() {
            panic_with_error!(e, CapError::OverWindowCap)
        }
        let slot = now % SLOTS;
        window
            .spent
            .set(slot, window.spent.get_unchecked(slot) + amount);
        store.set(&key, &window);
    }

    fn install(
        e: &Env,
        install_params: CapParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let p = &install_params;
        if !matches!(context_rule.context_type, ContextRuleType::CallContract(_))
            || p.payees.is_empty()
            || p.payees.len() > MAX_PAYEES
            || p.per_payment <= 0
            || p.per_window < p.per_payment
            || p.window_ledgers == 0
        {
            panic_with_error!(e, CapError::InvalidParams)
        }

        let store = e.storage().persistent();
        let key = Key::Params(smart_account.clone(), context_rule.id);
        if store.has(&key) {
            panic_with_error!(e, CapError::AlreadyInstalled)
        }
        store.set(&key, p);
        // Created here so the owner pays for the new entry, not the first payment.
        store.set(
            &Key::Window(smart_account, context_rule.id),
            &Window::new(e, bucket(e, p.window_ledgers)),
        );
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();

        let store = e.storage().persistent();
        store.remove(&Key::Params(smart_account.clone(), context_rule.id));
        store.remove(&Key::Window(smart_account, context_rule.id));
    }
}

/// The payee and amount, if `context` is a positive `transfer` from the account on the rule's token.
fn parse_transfer(
    e: &Env,
    context: Context,
    rule: &ContextRule,
    account: &Address,
) -> Option<(Address, i128)> {
    let Context::Contract(ContractContext {
        contract,
        fn_name,
        args,
    }) = context
    else {
        return None;
    };
    if rule.context_type != ContextRuleType::CallContract(contract)
        || fn_name != symbol_short!("transfer")
        || args.len() != 3
    {
        return None;
    }
    let from: Address = arg(e, &args, 0)?;
    let to: MuxedAddress = arg(e, &args, 1)?;
    let amount: i128 = arg(e, &args, 2)?;
    (&from == account && amount > 0).then(|| (to.address(), amount))
}

fn arg<T: TryFromVal<Env, Val>>(e: &Env, args: &Vec<Val>, i: u32) -> Option<T> {
    T::try_from_val(e, &args.get(i)?).ok()
}
