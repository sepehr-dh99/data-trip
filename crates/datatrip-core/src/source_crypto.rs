//! Passphrase encryption of the saved passwords in a data source export file (board AF, CONTRACT.md "v0.26 —
//! data source duplicate / export / import"). Only vetted crates already in the dependency tree:
//! `scrypt` (RustCrypto, password KDF) derives a 256-bit key, `aes-gcm` (RustCrypto, AEAD) seals each secret with a
//! fresh random 96-bit nonce. Nothing here logs or formats a secret or the passphrase.

use crate::error::{AppError, AppResult};
use aes_gcm::{
    aead::{rand_core::RngCore, Aead, AeadCore, KeyInit, OsRng, Payload},
    Aes256Gcm, Nonce,
};

/// Prefix of a sealed secret: `dt1:<24 hex nonce>:<hex ciphertext + tag>`.
pub const SEALED_PREFIX: &str = "dt1:";
/// scrypt cost written by export: N = 2^17, r = 8, p = 1 (the scrypt crate's recommended parameters, 128 MiB).
/// Unit tests use a tiny cost so the debug build stays fast.
pub const EXPORT_LOG_N: u8 = if cfg!(test) { 4 } else { 17 };
pub const KDF_R: u32 = 8;
pub const KDF_P: u32 = 1;
/// Accepted on import: a hostile file must not make DataTrip allocate more than the export's own 128 MiB.
pub const MIN_LOG_N: u8 = if cfg!(test) { 4 } else { 15 };
pub const MAX_LOG_N: u8 = 17;
pub const SALT_LEN: usize = 16;
/// Passphrase bounds (characters).
pub const MIN_PASSPHRASE: usize = 8;
pub const MAX_PASSPHRASE: usize = 1024;
/// Largest secret accepted inside a file (bytes of plaintext; credentials are capped at 16 KiB elsewhere).
pub const MAX_SECRET: usize = 16 * 1024;
/// AAD and plaintext of the passphrase check value (lets import reject a wrong passphrase before anything else).
const CHECK_AAD: &str = "datatrip.data-sources/check";
const CHECK_TEXT: &str = "datatrip";

/// The derived key. Never serialized, never printed.
pub struct SecretKey(Aes256Gcm);

impl std::fmt::Debug for SecretKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SecretKey(..)")
    }
}

pub fn wrong_passphrase() -> AppError {
    AppError::new("The passphrase is not correct for this file. Nothing was imported.")
}

pub fn check_passphrase(passphrase: &str) -> AppResult<()> {
    let n = passphrase.chars().count();
    if n < MIN_PASSPHRASE {
        return Err(AppError::new(format!(
            "Use a passphrase of at least {MIN_PASSPHRASE} characters."
        )));
    }
    if n > MAX_PASSPHRASE {
        return Err(AppError::new("The passphrase is too long."));
    }
    Ok(())
}

pub fn random_salt() -> [u8; SALT_LEN] {
    let mut salt = [0u8; SALT_LEN];
    OsRng.fill_bytes(&mut salt);
    salt
}

/// scrypt(passphrase, salt, 2^log_n, r, p) → AES-256-GCM key. The caller validated the parameters' range.
pub fn derive(passphrase: &str, salt: &[u8], log_n: u8, r: u32, p: u32) -> AppResult<SecretKey> {
    let params = scrypt::Params::new(log_n, r, p, 32)
        .map_err(|_| AppError::new("Unsupported key derivation parameters in this file."))?;
    let mut key = [0u8; 32];
    scrypt::scrypt(passphrase.as_bytes(), salt, &params, &mut key)
        .map_err(|_| AppError::new("Could not derive the encryption key."))?;
    let cipher = Aes256Gcm::new((&key).into());
    key.fill(0);
    Ok(SecretKey(cipher))
}

/// Seals `plaintext` bound to `aad` (the data source name and secret kind).
pub fn seal(key: &SecretKey, aad: &str, plaintext: &str) -> AppResult<String> {
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ct = key
        .0
        .encrypt(
            &nonce,
            Payload {
                msg: plaintext.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| AppError::new("Could not encrypt a password."))?;
    Ok(format!(
        "{SEALED_PREFIX}{}:{}",
        hex::encode(nonce),
        hex::encode(ct)
    ))
}

/// Shape check of a sealed value (no key needed): prefix, 12-byte nonce, bounded ciphertext.
pub fn sealed_shape_ok(sealed: &str) -> bool {
    parts(sealed).is_some()
}

fn parts(sealed: &str) -> Option<(Vec<u8>, Vec<u8>)> {
    let rest = sealed.strip_prefix(SEALED_PREFIX)?;
    let (nonce, ct) = rest.split_once(':')?;
    if nonce.len() != 24 || ct.len() < 32 || ct.len() > 2 * (MAX_SECRET + 16) {
        return None;
    }
    Some((hex::decode(nonce).ok()?, hex::decode(ct).ok()?))
}

/// Opens a sealed value; any failure (tampering, wrong passphrase, wrong binding) is the same error.
pub fn open(key: &SecretKey, aad: &str, sealed: &str) -> AppResult<String> {
    let (nonce, ct) = parts(sealed).ok_or_else(wrong_passphrase)?;
    let plain = key
        .0
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| wrong_passphrase())?;
    String::from_utf8(plain).map_err(|_| wrong_passphrase())
}

pub fn make_check(key: &SecretKey) -> AppResult<String> {
    seal(key, CHECK_AAD, CHECK_TEXT)
}

pub fn verify_check(key: &SecretKey, check: &str) -> AppResult<()> {
    match open(key, CHECK_AAD, check) {
        Ok(text) if text == CHECK_TEXT => Ok(()),
        _ => Err(wrong_passphrase()),
    }
}

/// AAD of one secret: binds it to its data source and kind, so secrets cannot be swapped between entries.
pub fn secret_aad(source_name: &str, kind: &str) -> String {
    format!("datatrip.data-sources/v1\u{0}{kind}\u{0}{source_name}")
}
