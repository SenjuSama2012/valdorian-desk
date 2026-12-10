use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, KeyInit, Payload},
};
use hkdf::Hkdf;
use qrcodegen::{QrCode, QrCodeEcc};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

const CROCKFORD: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
pub const KEY_CHECK_PLAINTEXT: &[u8] = b"valdorian-sync-key-check-v1";

/// Client-held 256-bit Sync Recovery Key. Redacts in Debug/Display and zeroizes on drop.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct SyncRecoveryKey([u8; 32]);

impl SyncRecoveryKey {
    pub fn generate() -> Result<Self, String> {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).map_err(|_| "CSPRNG failure".to_string())?;
        Ok(Self(bytes))
    }

    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    pub fn to_hex(&self) -> Zeroizing<String> {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(64);
        for &b in &self.0 {
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
        Zeroizing::new(out)
    }

    pub fn from_hex(raw: &str) -> Result<Self, String> {
        let s = raw.trim();
        if s.len() != 64 {
            return Err("Invalid recovery key length".to_string());
        }
        let mut out = [0u8; 32];
        let b = s.as_bytes();
        for i in 0..32 {
            let hi = hex_val(b[i * 2])?;
            let lo = hex_val(b[i * 2 + 1])?;
            out[i] = (hi << 4) | lo;
        }
        Ok(Self(out))
    }

    /// Formats as `VALD-XXXXX-...` (53 Crockford Base32 chars = 32 key bytes + 1 checksum byte).
    pub fn format_crockford(&self) -> Zeroizing<String> {
        let crc = Sha256::digest(self.0)[0];
        let mut raw = [0u8; 33];
        raw[..32].copy_from_slice(&self.0);
        raw[32] = crc;

        // Pack 264 bits MSB-first into 53 × 5-bit symbols (1 trailing 0 bit)
        let mut symbols = String::with_capacity(53);
        let mut bit_pos: usize = 0;
        for _ in 0..53 {
            let mut val: u8 = 0;
            for _ in 0..5 {
                val <<= 1;
                if bit_pos < 264 {
                    let byte = raw[bit_pos / 8];
                    let shift = 7 - (bit_pos % 8);
                    val |= (byte >> shift) & 1;
                }
                bit_pos += 1;
            }
            symbols.push(CROCKFORD[val as usize] as char);
        }
        raw.zeroize();

        let mut grouped = String::with_capacity(68);
        grouped.push_str("VALD");
        for chunk in symbols.as_bytes().chunks(5) {
            grouped.push('-');
            if let Ok(part) = std::str::from_utf8(chunk) {
                grouped.push_str(part);
            }
        }
        Zeroizing::new(grouped)
    }

    /// Strict decoder:
    /// 1. Trim, uppercase, strip optional `VALD-` / `VALD ` prefix FIRST (so `L` in `VALD` isn't mapped to `1`).
    /// 2. Strip whitespace & `-`, map `I`/`L` -> `1`, `O` -> `0`, require exact 53 Crockford chars.
    /// 3. Unpack 265 bits MSB-first; reject non-zero trailing bit.
    /// 4. Constant-time checksum verify against `SHA-256(key[0..32])[0]`.
    pub fn parse_crockford(input: &str) -> Result<Self, String> {
        let upper = input.trim().to_ascii_uppercase();
        let after_prefix = upper
            .strip_prefix("VALD-")
            .or_else(|| upper.strip_prefix("VALD "))
            .unwrap_or(&upper);

        let mut cleaned = Vec::with_capacity(53);
        for ch in after_prefix.chars() {
            if ch.is_whitespace() || ch == '-' {
                continue;
            }
            let mapped = match ch {
                'I' | 'L' => '1',
                'O' => '0',
                other => other,
            };
            let idx = CROCKFORD
                .iter()
                .position(|&c| c as char == mapped)
                .ok_or_else(|| "Invalid Sync Recovery Key format".to_string())?;
            cleaned.push(idx as u8);
        }
        if cleaned.len() != 53 {
            return Err("Invalid Sync Recovery Key length".to_string());
        }

        let mut raw = [0u8; 33];
        let mut bit_pos: usize = 0;
        let mut trailing_bit: u8 = 0;
        for sym in cleaned {
            for bit_idx in (0..5).rev() {
                let bit = (sym >> bit_idx) & 1;
                if bit_pos < 264 {
                    if bit == 1 {
                        raw[bit_pos / 8] |= 1 << (7 - (bit_pos % 8));
                    }
                } else {
                    trailing_bit = bit;
                }
                bit_pos += 1;
            }
        }
        if trailing_bit != 0 {
            raw.zeroize();
            return Err("Invalid Sync Recovery Key padding".to_string());
        }

        let expected_crc = Sha256::digest(&raw[..32])[0];
        if !bool::from(expected_crc.ct_eq(&raw[32])) {
            raw.zeroize();
            return Err("Sync Recovery Key checksum mismatch".to_string());
        }
        let mut key = [0u8; 32];
        key.copy_from_slice(&raw[..32]);
        raw.zeroize();
        Ok(Self(key))
    }

    pub fn derive_sync_dek(&self, account_id: &str) -> Result<Zeroizing<[u8; 32]>, String> {
        derive_subkey(&self.0, &format!("valdorian-sync:v1:dek:{account_id}"))
    }

    pub fn derive_key_verify(&self, account_id: &str) -> Result<Zeroizing<[u8; 32]>, String> {
        derive_subkey(&self.0, &format!("valdorian-sync:v1:key-verify:{account_id}"))
    }
}

impl std::fmt::Debug for SyncRecoveryKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SyncRecoveryKey([REDACTED])")
    }
}

fn hex_val(b: u8) -> Result<u8, String> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        _ => Err("Invalid hex byte".to_string()),
    }
}

fn derive_subkey(ikm: &[u8; 32], info: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let hk = Hkdf::<Sha256>::new(None, ikm);
    let mut okm = [0u8; 32];
    hk.expand(info.as_bytes(), &mut okm)
        .map_err(|_| "HKDF expansion failed".to_string())?;
    Ok(Zeroizing::new(okm))
}

/// Builds canonical NUL-delimited AAD binding `delta_id` and `hlc` against server-side rollback/replay.
pub fn delta_aad(
    account_id: &str,
    delta_id: &str,
    entity_type: &str,
    entity_sync_id: &str,
    op: &str,
    hlc: &str,
) -> Vec<u8> {
    format!("v1\0{account_id}\0{delta_id}\0{entity_type}\0{entity_sync_id}\0{op}\0{hlc}").into_bytes()
}

pub fn encrypt_delta(
    dek: &[u8; 32],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<(String, String), String> {
    let mut nonce_bytes = [0u8; 24];
    getrandom::fill(&mut nonce_bytes).map_err(|_| "CSPRNG failure".to_string())?;
    let cipher = XChaCha20Poly1305::new(dek.into());
    let nonce = XNonce::from(nonce_bytes);
    let ct = cipher
        .encrypt(&nonce, Payload { msg: plaintext, aad })
        .map_err(|_| "Delta encryption failed".to_string())?;
    Ok((B64.encode(nonce_bytes), B64.encode(ct)))
}

pub fn decrypt_delta(
    dek: &[u8; 32],
    aad: &[u8],
    nonce_b64: &str,
    ciphertext_b64: &str,
) -> Result<Vec<u8>, String> {
    let nonce_vec = B64
        .decode(nonce_b64.trim())
        .map_err(|_| "Invalid nonce_b64".to_string())?;
    let ct = B64
        .decode(ciphertext_b64.trim())
        .map_err(|_| "Invalid ciphertext_b64".to_string())?;
    let nonce = XNonce::try_from(nonce_vec.as_slice())
        .map_err(|_| "Invalid nonce length".to_string())?;
    let cipher = XChaCha20Poly1305::new(dek.into());
    cipher
        .decrypt(&nonce, Payload { msg: ct.as_slice(), aad })
        .map_err(|_| "Delta integrity verification failed".to_string())
}

pub fn make_key_check_blob(
    key: &SyncRecoveryKey,
    account_id: &str,
) -> Result<(String, String), String> {
    let kv = key.derive_key_verify(account_id)?;
    let aad = format!("v1\0{account_id}\0key-check");
    encrypt_delta(&kv, aad.as_bytes(), KEY_CHECK_PLAINTEXT)
}

pub fn verify_key_check_blob(
    key: &SyncRecoveryKey,
    account_id: &str,
    nonce_b64: &str,
    ciphertext_b64: &str,
) -> Result<(), String> {
    let kv = key.derive_key_verify(account_id)?;
    let aad = format!("v1\0{account_id}\0key-check");
    let pt = decrypt_delta(&kv, aad.as_bytes(), nonce_b64, ciphertext_b64)?;
    if bool::from(pt.as_slice().ct_eq(KEY_CHECK_PLAINTEXT)) {
        Ok(())
    } else {
        Err("Sync Recovery Key does not match this account".to_string())
    }
}

/// Renders a crisp monochrome PNG QR code as raw base64 (no `data:` prefix).
pub fn render_qr_png_base64(text: &str) -> Result<String, String> {
    let qr = QrCode::encode_text(text, QrCodeEcc::Medium)
        .map_err(|_| "QR encoding failed".to_string())?;
    let scale: u32 = 4;
    let border: i32 = 2;
    let modules = qr.size();
    let dim = ((modules + border * 2) as u32) * scale;
    let mut pixels = vec![255u8; (dim * dim) as usize];
    for y in 0..modules {
        for x in 0..modules {
            if qr.get_module(x, y) {
                let px0 = ((x + border) as u32) * scale;
                let py0 = ((y + border) as u32) * scale;
                for dy in 0..scale {
                    for dx in 0..scale {
                        pixels[((py0 + dy) * dim + (px0 + dx)) as usize] = 0;
                    }
                }
            }
        }
    }
    let mut png_buf = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_buf, dim, dim);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder
            .write_header()
            .map_err(|_| "PNG header failed".to_string())?;
        writer
            .write_image_data(&pixels)
            .map_err(|_| "PNG encode failed".to_string())?;
    }
    Ok(B64.encode(png_buf))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_key_roundtrip_typo_rejection_and_key_check() {
        let key = SyncRecoveryKey::generate().expect("gen");
        let formatted = key.format_crockford();
        assert!(formatted.starts_with("VALD-"));
        let parsed = SyncRecoveryKey::parse_crockford(&formatted).expect("parse");
        assert_eq!(parsed.as_bytes(), key.as_bytes());

        // Case-insensitive + spaces tolerated
        let spaced = formatted.to_ascii_lowercase().replace('-', " ");
        let parsed2 = SyncRecoveryKey::parse_crockford(&spaced).expect("parse spaced");
        assert_eq!(parsed2.as_bytes(), key.as_bytes());

        // Single-char typo rejected by checksum
        let mut bad = formatted.to_string();
        let last = bad.pop().expect("last");
        bad.push(if last == '0' { '1' } else { '0' });
        assert!(SyncRecoveryKey::parse_crockford(&bad).is_err());

        // Key-check blob passes for right key, fails for wrong key
        let (n, ct) = make_key_check_blob(&key, "acct-1").expect("kc");
        assert!(verify_key_check_blob(&key, "acct-1", &n, &ct).is_ok());
        let wrong = SyncRecoveryKey::generate().expect("wrong");
        assert!(verify_key_check_blob(&wrong, "acct-1", &n, &ct).is_err());

        // AEAD NUL-AAD tamper detection
        let dek = key.derive_sync_dek("acct-1").expect("dek");
        let aad1 = delta_aad("acct-1", "d1", "board_card", "s1", "upsert", "100:000001:dev1");
        let aad2 = delta_aad("acct-1", "d1", "board_card", "s1", "upsert", "999:000001:dev1");
        let (dn, dct) = encrypt_delta(&dek, &aad1, b"{\"title\":\"ok\"}").expect("enc");
        assert!(decrypt_delta(&dek, &aad1, &dn, &dct).is_ok());
        assert!(decrypt_delta(&dek, &aad2, &dn, &dct).is_err());

        // QR PNG renders cleanly
        let qr = render_qr_png_base64(&formatted).expect("qr");
        assert!(!qr.is_empty());
    }
}
