import crypto from "crypto";
import { encryptSecret, decryptSecret, sha256Hex, timingSafeEqualStr } from "./crypto.js";

/**
 * RFC 6238 TOTP Multi-Factor Authentication
 * - Base32 secret generation (160-bit)
 * - 6-digit HMAC-SHA1 TOTP with 30-second window (±1 step clock drift tolerance)
 * - Encrypted secret storage at rest
 * - Single-use recovery backup codes
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str) {
  const clean = String(str || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(email, issuer = "Postflyr") {
  const rawBytes = crypto.randomBytes(20);
  const secretBase32 = base32Encode(rawBytes);
  const label = encodeURIComponent(`${issuer}:${email}`);
  const otpauthUri = `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

  // Generate 8 single-use recovery backup codes
  const backupCodes = Array.from({ length: 8 }, () => {
    const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  });

  const backupCodeHashes = backupCodes.map((code) => sha256Hex(code.replace(/-/g, "").toUpperCase()));

  return {
    secretBase32,
    encryptedSecret: encryptSecret(secretBase32),
    otpauthUri,
    backupCodes,
    backupCodeHashes
  };
}

export function generateTotpCode(secretBase32, timestampMs = Date.now(), stepSeconds = 30) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;

  return String(code).padStart(6, "0");
}

export function verifyTotpCode(encryptedOrPlainSecret, inputCode, { window = 1, timestampMs = Date.now() } = {}) {
  const cleanCode = String(inputCode || "").replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const secretBase32 = decryptSecret(encryptedOrPlainSecret);
  if (!secretBase32) return false;

  for (let offset = -window; offset <= window; offset++) {
    const expected = generateTotpCode(secretBase32, timestampMs + offset * 30000);
    if (timingSafeEqualStr(cleanCode, expected)) {
      return true;
    }
  }
  return false;
}

export function verifyBackupCode(inputCode, storedHashes = []) {
  const normalized = String(inputCode || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!normalized || !Array.isArray(storedHashes) || storedHashes.length === 0) {
    return { valid: false, remainingHashes: storedHashes };
  }
  const candidateHash = sha256Hex(normalized);
  const idx = storedHashes.findIndex((h) => timingSafeEqualStr(h, candidateHash));
  if (idx === -1) {
    return { valid: false, remainingHashes: storedHashes };
  }
  const remainingHashes = storedHashes.filter((_, i) => i !== idx);
  return { valid: true, remainingHashes };
}
