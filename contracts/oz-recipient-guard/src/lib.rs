//! OpenZeppelin's stock `recipient_guard` policy (stellar-contracts PR #1008), unchanged, wrapped so it can be
//! deployed and graded next to `payee-cap`. Same entry points as OZ's own example contract.
#![no_std]
use soroban_sdk::{auth::Context, contract, contractimpl, Address, Env, MuxedAddress, Vec};
use stellar_accounts::{
    policies::{recipient_guard, Policy},
    smart_account::{ContextRule, Signer},
};

/// Re-exported: this crate pins a newer `stellar-accounts` than the rest of the workspace.
pub use stellar_accounts::policies::recipient_guard::RecipientGuardAccountParams;

#[contract]
pub struct OzRecipientGuard;

#[contractimpl]
impl Policy for OzRecipientGuard {
    type AccountParams = recipient_guard::RecipientGuardAccountParams;

    fn enforce(
        e: &Env,
        context: Context,
        signers: Vec<Signer>,
        rule: ContextRule,
        account: Address,
    ) {
        recipient_guard::enforce(e, &context, &signers, &rule, &account)
    }

    fn install(e: &Env, params: Self::AccountParams, rule: ContextRule, account: Address) {
        recipient_guard::install(e, &params, &rule, &account)
    }

    fn uninstall(e: &Env, rule: ContextRule, account: Address) {
        recipient_guard::uninstall(e, &rule, &account)
    }
}

#[contractimpl]
impl OzRecipientGuard {
    pub fn add_recipient(e: &Env, recipient: MuxedAddress, rule_id: u32, account: Address) {
        recipient_guard::add_recipient(e, &recipient, rule_id, &account)
    }

    pub fn remove_recipient(e: &Env, recipient: MuxedAddress, rule_id: u32, account: Address) {
        recipient_guard::remove_recipient(e, &recipient, rule_id, &account)
    }

    pub fn get_recipients(e: &Env, rule_id: u32, account: Address) -> Vec<MuxedAddress> {
        recipient_guard::get_recipients(e, rule_id, &account)
    }
}
