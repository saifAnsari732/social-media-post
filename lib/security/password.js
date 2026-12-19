import crypto from "crypto";
import { hash as argon2Hash, verify as argon2Verify, Algorithm } from "@node-rs/argon2";
import { timingSafeEqualStr } from "./crypto.js";
import { accountPasswordError } from "../passwordPolicy.mjs";

/**
 * Postflyr Password Security Module
 * - Argon2id password hashing (OWASP ASVS recommended parameters)
 * - Account password policy and optional administrator policy
 * - Transparent legacy SHA-256 verification + automatic rehash migration on login
 */

const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456, // 19 MiB (OWASP minimum for Argon2id)
  timeCost: 2,
  parallelism: 1
};

const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "admin123",
  "welcome123",
  "letmein123",
  "postflyr123",
  "changeme123",
  "iloveyou123"
]);

export function validatePasswordPolicy(password, { email = "", requireStrong = false } = {}) {
  if (!requireStrong) {
    const error = accountPasswordError(password);
    return { valid: !error, errors: error ? [error] : [] };
  }
  const errors = [];
  const pwd = String(password || "");

  if (pwd.length < (requireStrong ? 10 : 6)) {
    errors.push(`Password must be at least ${requireStrong ? 10 : 6} characters long.`);
  }
  if (pwd.length > 128) {
    errors.push("Password must not exceed 128 characters.");
  }
  if (requireStrong && !/[A-Z]/.test(pwd)) {
    errors.push("Password must include at least one uppercase letter.");
  }
  if (requireStrong && !/[a-z]/.test(pwd)) {
    errors.push("Password must include at least one lowercase letter.");
  }
  if (requireStrong && !/[0-9]/.test(pwd)) {
    errors.push("Password must include at least one number.");
  }
  if (requireStrong && !/[^A-Za-z0-9]/.test(pwd)) {
    errors.push("Password must include at least one special character (e.g. !@#$%^&*).");
  }
  if (requireStrong && COMMON_WEAK_PASSWORDS.has(pwd.toLowerCase())) {
    errors.push("Password is too common. Please choose a stronger passphrase.");
  }

  const emailLocal = String(email || "").split("@")[0].toLowerCase().trim();
  if (requireStrong && emailLocal && emailLocal.length >= 4 && pwd.toLowerCase().includes(emailLocal)) {
    errors.push("Password must not contain your email username.");
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export async function hashPasswordArgon2id(password) {
  if (!password) throw new Error("Password is required");
  return argon2Hash(String(password), ARGON2_OPTIONS);
}

/**
 * Verifies a password against an Argon2id hash OR legacy SHA-256 hash.
 * Returns { valid: boolean, needsRehash: boolean }
 */
export async function verifyPassword(password, storedHash) {
  if (!password || !storedHash) {
    return { valid: false, needsRehash: false };
  }

  const pwd = String(password);
  const hashStr = String(storedHash);

  if (hashStr.startsWith("$argon2")) {
    try {
      const valid = await argon2Verify(hashStr, pwd);
      const needsRehash = valid && !hashStr.startsWith("$argon2id$");
      return { valid, needsRehash };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy unsalted SHA-256 hex (64 hex chars) — verify timing-safely and flag for immediate Argon2id upgrade
  if (/^[0-9a-f]{64}$/i.test(hashStr)) {
    const legacyHash = crypto.createHash("sha256").update(pwd).digest("hex");
    const valid = timingSafeEqualStr(legacyHash, hashStr.toLowerCase());
    return { valid, needsRehash: valid };
  }

  return { valid: false, needsRehash: false };
}
