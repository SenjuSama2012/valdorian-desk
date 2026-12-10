use argon2::{Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, KeyInit, Payload},
};
use hkdf::Hkdf;
use hmac::{Hmac, KeyInit as HmacKeyInit, Mac};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use totp_rs::{Algorithm as TotpAlgorithm, Secret, TOTP};
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

type HmacSha256 = Hmac<Sha256>;

const CROCKFORD_ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Redacting 32-byte key wrapper. Never prints raw bytes in Debug/Display.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct SecretKey32([u8; 32]);

impl SecretKey32 {
    pub fn new(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl std::fmt::Debug for SecretKey32 {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SecretKey32([REDACTED])")
    }
}

/// Generates `N` cryptographically secure random bytes via OS CSPRNG.
pub fn random_bytes<const N: usize>() -> Result<[u8; N], String> {
    let mut buf = [0u8; N];
    getrandom::fill(&mut buf).map_err(|_| "CSPRNG failure".to_string())?;
    Ok(buf)
}

/// Generates a 32-byte (64-char lowercase hex) opaque CSPRNG token.
pub fn random_hex_token_32() -> Result<Zeroizing<String>, String> {
    let bytes = random_bytes::<32>()?;
    Ok(Zeroizing::new(hex_encode(&bytes)))
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn hex_decode_32(input: &str) -> Result<[u8; 32], String> {
    let trimmed = input.trim();
    if trimmed.len() != 64 {
        return Err("Expected exact 64-character hex key".to_string());
    }
    let mut out = [0u8; 32];
    let raw = trimmed.as_bytes();
    for i in 0..32 {
        let hi = hex_nibble(raw[i * 2])?;
        let lo = hex_nibble(raw[i * 2 + 1])?;
        out[i] = (hi << 4) | lo;
    }
    Ok(out)
}

fn hex_nibble(b: u8) -> Result<u8, String> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        _ => Err("Invalid hex character".to_string()),
    }
}

pub fn sha256_hex(input: &[u8]) -> String {
    let digest = Sha256::digest(input);
    hex_encode(&digest)
}

pub fn ct_eq_str(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    bool::from(ab.ct_eq(bb))
}

/// OWASP 2025 Argon2id baseline: m=19456 KiB (19 MiB), t=2, p=1.
fn build_argon2() -> Result<Argon2<'static>, String> {
    let params = Params::new(19_456, 2, 1, None).map_err(|_| "Argon2 param error".to_string())?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

pub fn hash_password(password: &str) -> Result<String, String> {
    let argon2 = build_argon2()?;
    let hash = argon2
        .hash_password(password.as_bytes())
        .map_err(|_| "Password hashing failed".to_string())?;
    Ok(hash.to_string())
}

pub fn verify_password(password: &str, phc_hash: &str) -> bool {
    let Ok(argon2) = build_argon2() else {
        return false;
    };
    let Ok(parsed) = PasswordHash::new(phc_hash) else {
        return false;
    };
    argon2.verify_password(password.as_bytes(), &parsed).is_ok()
}

/// Pre-computed dummy Argon2id hash (generated once at startup) for constant-time unknown-user / lockout verification.
pub fn make_dummy_password_hash() -> Result<String, String> {
    hash_password("valdorian-dummy-timing-guard-passphrase")
}

/// Encrypts a TOTP secret using XChaCha20Poly1305 with structured AAD (`"totp-active:" || account_id` or `"totp-pending:" || account_id`).
pub fn encrypt_totp_secret(
    key: &SecretKey32,
    purpose: &str,
    account_id: &str,
    secret_bytes: &[u8],
) -> Result<(Vec<u8>, Vec<u8>), String> {
    let cipher = XChaCha20Poly1305::new(key.as_bytes().into());
    let nonce_bytes = random_bytes::<24>()?;
    let nonce = XNonce::from(nonce_bytes);
    let aad = format!("{purpose}:{account_id}");
    let ct = cipher
        .encrypt(
            &nonce,
            Payload {
                msg: secret_bytes,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "TOTP encryption failed".to_string())?;
    Ok((nonce_bytes.to_vec(), ct))
}

pub fn decrypt_totp_secret(
    key: &SecretKey32,
    purpose: &str,
    account_id: &str,
    nonce_bytes: &[u8],
    ciphertext: &[u8],
) -> Result<Zeroizing<Vec<u8>>, String> {
    if nonce_bytes.len() != 24 {
        return Err("Invalid nonce length".to_string());
    }
    let cipher = XChaCha20Poly1305::new(key.as_bytes().into());
    let nonce = XNonce::try_from(nonce_bytes).map_err(|_| "Invalid nonce length".to_string())?;
    let aad = format!("{purpose}:{account_id}");
    let pt = cipher
        .decrypt(
            &nonce,
            Payload {
                msg: ciphertext,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "TOTP decryption failed".to_string())?;
    Ok(Zeroizing::new(pt))
}

pub struct TotpEnrollment {
    pub raw_secret: Zeroizing<Vec<u8>>,
    pub secret_base32: Zeroizing<String>,
    pub otpauth_uri: Zeroizing<String>,
    pub qr_png_base64: String,
}

/// Generates a fresh 160-bit (20-byte) RFC 6238 SHA-1 TOTP secret, URI, and raw base64 PNG QR code.
pub fn generate_totp_enrollment(issuer: &str, username: &str) -> Result<TotpEnrollment, String> {
    let raw = random_bytes::<20>()?;
    let raw_vec = Zeroizing::new(raw.to_vec());
    let secret = Secret::Raw(raw.to_vec());
    let base32 = Zeroizing::new(secret.to_encoded().to_string());
    let totp = TOTP::new(
        TotpAlgorithm::SHA1,
        6,
        1,
        30,
        raw.to_vec(),
        Some(issuer.to_string()),
        username.to_string(),
    )
    .map_err(|_| "TOTP construction failed".to_string())?;
    let uri = Zeroizing::new(totp.get_url());
    let qr_png_base64 = totp
        .get_qr_base64()
        .map_err(|_| "QR generation failed".to_string())?;
    Ok(TotpEnrollment {
        raw_secret: raw_vec,
        secret_base32: base32,
        otpauth_uri: uri,
        qr_png_base64,
    })
}

/// Verifies a 6-digit RFC 6238 TOTP code with skew=1 (`step-1..=step+1`) and returns the matched time step for replay prevention.
pub fn verify_totp_with_step(secret_bytes: &[u8], code: &str, now_unix: u64) -> Option<u64> {
    let trimmed = code.trim();
    if trimmed.len() != 6 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let totp = TOTP::new(
        TotpAlgorithm::SHA1,
        6,
        1,
        30,
        secret_bytes.to_vec(),
        None,
        "account".to_string(),
    )
    .ok()?;
    let current_step = now_unix / 30;
    let start_step = current_step.saturating_sub(1);
    let end_step = current_step.saturating_add(1);
    for step in start_step..=end_step {
        let candidate = totp.generate(step * 30);
        if ct_eq_str(&candidate, trimmed) {
            return Some(step);
        }
    }
    None
}

/// Derives the 32-byte backup-code HMAC key via HKDF-SHA256(salt=None, ikm=totp_key, info="backup-codes").
pub fn derive_backup_hmac_key(totp_key: &SecretKey32) -> Result<SecretKey32, String> {
    let hk = Hkdf::<Sha256>::new(None, totp_key.as_bytes());
    let mut okm = [0u8; 32];
    hk.expand(b"backup-codes", &mut okm)
        .map_err(|_| "HKDF expansion failed".to_string())?;
    Ok(SecretKey32::new(okm))
}

/// Generates 8 single-use 10-character Crockford Base32 backup codes formatted `XXXXX-XXXXX` (50 bits entropy each).
pub fn generate_backup_codes() -> Result<Vec<String>, String> {
    let mut codes = Vec::with_capacity(8);
    for _ in 0..8 {
        let raw = random_bytes::<10>()?;
        let mut chars = String::with_capacity(11);
        for (idx, &byte) in raw.iter().enumerate() {
            if idx == 5 {
                chars.push('-');
            }
            chars.push(CROCKFORD_ALPHABET[(byte & 0x1f) as usize] as char);
        }
        codes.push(chars);
    }
    Ok(codes)
}

/// Normalizes a user-supplied backup code (strip whitespace & `-`, uppercase, map I/L->1, O->0).
pub fn normalize_backup_code(input: &str) -> String {
    input
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            'I' | 'L' => '1',
            'O' => '0',
            other => other,
        })
        .collect()
}

pub fn hmac_backup_code(
    hmac_key: &SecretKey32,
    account_id: &str,
    normalized_code: &str,
) -> Result<String, String> {
    let mut mac = <HmacSha256 as HmacKeyInit>::new_from_slice(hmac_key.as_bytes())
        .map_err(|_| "HMAC init failed".to_string())?;
    mac.update(account_id.as_bytes());
    mac.update(b":");
    mac.update(normalized_code.as_bytes());
    Ok(hex_encode(&mac.finalize().into_bytes()))
}
