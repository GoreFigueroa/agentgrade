//! OpenZeppelin's smart account with its default behaviour. The constructor gives the owner rule 0, for any call;
//! the owner then adds narrower rules for agents.
#![no_std]
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    Address, BytesN, Env, Map, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{
    self, AuthDigestPreimage, AuthPayload, ContextRule, ContextRuleType, ExecutionEntryPoint,
    Signer, SmartAccount, SmartAccountError,
};

#[contract]
pub struct AgentAccount;

#[contractimpl]
impl AgentAccount {
    pub fn __constructor(e: &Env, owner: Signer) {
        smart_account::add_context_rule(
            e,
            &ContextRuleType::Default,
            &String::from_str(e, "owner"),
            None,
            &Vec::from_array(e, [owner]),
            &Map::new(e),
        );
    }
}

#[contractimpl]
impl CustomAccountInterface for AgentAccount {
    type Error = SmartAccountError;
    type Signature = AuthPayload;

    fn __check_auth(
        e: Env,
        signature_payload: Hash<32>,
        signatures: AuthPayload,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Self::Error> {
        smart_account::do_check_auth(&e, &signature_payload, &signatures, &auth_contexts)
    }
}

#[contractimpl(contracttrait)]
impl SmartAccount for AgentAccount {}

#[contractimpl(contracttrait)]
impl ExecutionEntryPoint for AgentAccount {}

#[cfg(test)]
mod policy_test;
#[cfg(test)]
mod test;
