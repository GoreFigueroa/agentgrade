extern crate std;
use super::*;
use ml_dsa::{MlDsa44, SigningKey};
use soroban_sdk::{BytesN, Env};

struct Signed {
    commitment: BytesN<32>,
    sig_data: Bytes,
}

fn sign(seed: u8, msg: &[u8]) -> (std::vec::Vec<u8>, std::vec::Vec<u8>) {
    let sk = SigningKey::<MlDsa44>::from_seed(&[seed; 32].into());
    let x = sk.expanded_key();
    (
        x.verifying_key().encode().to_vec(),
        x.sign_deterministic(msg, b"").unwrap().encode().to_vec(),
    )
}

fn signed(e: &Env, seed: u8, msg: &[u8]) -> Signed {
    let (pk, sig) = sign(seed, msg);
    let commitment = e.crypto().sha256(&Bytes::from_slice(e, &pk)).to_bytes();
    let mut sig_data = Bytes::from_slice(e, &pk);
    sig_data.append(&Bytes::from_slice(e, &sig));
    Signed {
        commitment,
        sig_data,
    }
}

fn setup() -> (Env, MlDsa44VerifierClient<'static>) {
    let e = Env::default();
    let id = e.register(MlDsa44Verifier, ());
    let c = MlDsa44VerifierClient::new(&e, &id);
    (e, c)
}

#[test]
fn sizes_match_fips_204() {
    let (pk, sig) = sign(1, b"x");
    assert_eq!((pk.len() as u32, sig.len() as u32), (KEY_BYTES, SIG_BYTES));
}

#[test]
fn accepts_the_committed_key_and_its_signature() {
    let (e, c) = setup();
    let msg = [7u8; 32];
    let s = signed(&e, 1, &msg);
    assert!(c.verify(&Bytes::from_slice(&e, &msg), &s.commitment, &s.sig_data));
}

#[test]
fn refuses_another_message() {
    let (e, c) = setup();
    let s = signed(&e, 1, &[7u8; 32]);
    assert!(c
        .try_verify(
            &Bytes::from_slice(&e, &[8u8; 32]),
            &s.commitment,
            &s.sig_data
        )
        .is_err());
}

#[test]
fn refuses_a_key_the_account_did_not_commit_to() {
    let (e, c) = setup();
    let msg = [7u8; 32];
    let mine = signed(&e, 1, &msg);
    let theirs = signed(&e, 2, &msg); // a valid signature, by another key
    assert_eq!(
        c.try_verify(
            &Bytes::from_slice(&e, &msg),
            &mine.commitment,
            &theirs.sig_data
        ),
        Err(Ok(Error::KeyMismatch.into()))
    );
}

#[test]
fn refuses_truncated_signature_data() {
    let (e, c) = setup();
    let msg = [7u8; 32];
    let s = signed(&e, 1, &msg);
    let short = s.sig_data.slice(..KEY_BYTES + SIG_BYTES - 1);
    assert_eq!(
        c.try_verify(&Bytes::from_slice(&e, &msg), &s.commitment, &short),
        Err(Ok(Error::BadSignatureData.into()))
    );
}

#[test]
fn canonical_key_is_the_commitment() {
    let (e, c) = setup();
    let s = signed(&e, 3, b"x");
    assert_eq!(
        c.canonicalize_key(&s.commitment),
        Bytes::from_slice(&e, &s.commitment.to_array())
    );
}
