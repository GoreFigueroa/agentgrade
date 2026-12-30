//! A post-quantum signer for OpenZeppelin smart accounts: an ML-DSA-44 (NIST FIPS 204) verifier with the interface
//! OpenZeppelin's account calls for an External signer, using the host function protocol 30 added (CAP-87).
//!
//! OpenZeppelin's account caps a signer's key data at 256 bytes (`MAX_EXTERNAL_KEY_SIZE` in stellar-accounts 0.8.0 and
//! v0.9.0-rc.1), and an ML-DSA-44 verifying key is 1,312 bytes, so the account can't store the key itself. It stores
//! a commitment instead: the key data is the SHA-256 of the verifying key (32 bytes), and the signature data carries
//! the verifying key followed by the signature (1,312 + 2,420 bytes). The verifier checks the key against the
//! commitment, then the signature, with an empty context, the default for FIPS 204 signers.
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, panic_with_error, Bytes, BytesN, Env, Vec,
};

pub const KEY_BYTES: u32 = 1312;
pub const SIG_BYTES: u32 = 2420;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The signature data isn't a 1,312-byte key followed by a 2,420-byte signature.
    BadSignatureData = 1,
    /// The key in the signature data isn't the one the account committed to.
    KeyMismatch = 2,
}

#[contract]
pub struct MlDsa44Verifier;

#[contractimpl]
impl MlDsa44Verifier {
    /// True when `sig_data` holds the committed key and its valid signature of `payload`; panics otherwise, like
    /// OpenZeppelin's Ed25519 verifier, so a bad signature fails the account's authorization.
    pub fn verify(e: &Env, payload: Bytes, key_data: BytesN<32>, sig_data: Bytes) -> bool {
        if sig_data.len() != KEY_BYTES + SIG_BYTES {
            panic_with_error!(e, Error::BadSignatureData);
        }
        let key: BytesN<1312> = sig_data.slice(..KEY_BYTES).try_into().unwrap();
        let sig: BytesN<2420> = sig_data.slice(KEY_BYTES..).try_into().unwrap();
        if e.crypto().sha256(&key.clone().into()).to_bytes() != key_data {
            panic_with_error!(e, Error::KeyMismatch);
        }
        e.crypto()
            .ml_dsa_44_verify(&key, &payload, &sig, &Bytes::new(e));
        true
    }

    /// The commitment identifies the key: two signers with the same commitment hold the same ML-DSA key.
    pub fn canonicalize_key(e: &Env, key_data: BytesN<32>) -> Bytes {
        Bytes::from_slice(e, &key_data.to_array())
    }

    pub fn batch_canonicalize_key(e: &Env, keys_data: Vec<BytesN<32>>) -> Vec<Bytes> {
        Vec::from_iter(e, keys_data.iter().map(|k| Self::canonicalize_key(e, k)))
    }
}

#[cfg(test)]
mod test;
