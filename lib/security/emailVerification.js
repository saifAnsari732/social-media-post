import crypto from "crypto";
import { generateSecureToken, sha256Hex } from "./crypto.js";

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(email, otp) {
  return sha256Hex(`${String(email || "").toLowerCase().trim()}:${String(otp || "").trim()}`);
}

/**
 * Issues a single-use hashed email verification link token AND 6-digit OTP,
 * invalidating any prior unused tokens for the user.
 */
export async function issueEmailVerificationToken(db, { userId, email }) {
  const cleanEmail = String(email || "").toLowerCase().trim();
  const rawToken = generateSecureToken(32);
  const otpCode = generateSixDigitOtp();
  const tokenHash = sha256Hex(rawToken);
  const otpHash = hashOtp(cleanEmail, otpCode);
  const nowIso = new Date().toISOString();

  await db.collection("email_verification_tokens").updateMany(
    { userId, used: false },
    { $set: { used: true, invalidatedAt: nowIso } }
  );

  await db.collection("email_verification_tokens").insertOne({
    tokenHash,
    otpHash,
    userId,
    email: cleanEmail,
    used: false,
    createdAt: nowIso,
    expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS).toISOString()
  });

  return { rawToken, otpCode, tokenHash, otpHash };
}

/**
 * Atomically consumes a single-use email verification token OR 6-digit OTP
 * (`{ ..., used: false, expiresAt: { $gt: nowIso } }` + `modifiedCount` check).
 * Prevents replay and concurrent double-consumption races.
 */
export async function consumeEmailVerificationToken(db, rawToken, { email, otp } = {}) {
  let query = null;

  if (rawToken && typeof rawToken === "string" && rawToken.trim()) {
    query = { tokenHash: sha256Hex(rawToken.trim()) };
  } else if (email && otp && /^\d{6}$/.test(String(otp).trim())) {
    const cleanEmail = String(email).toLowerCase().trim();
    query = { email: cleanEmail, otpHash: hashOtp(cleanEmail, String(otp).trim()) };
  } else {
    return { ok: false, status: 400, error: "A valid verification link token or 6-digit OTP code is required." };
  }

  const record = await db.collection("email_verification_tokens").findOne(query);
  if (!record || record.used) {
    return { ok: false, status: 400, error: "Invalid or already-used verification code." };
  }
  if (new Date(record.expiresAt) < new Date()) {
    return { ok: false, status: 400, error: "Verification code has expired. Please request a new one." };
  }

  const nowIso = new Date().toISOString();
  const consumeRes = await db.collection("email_verification_tokens").updateOne(
    { ...query, used: false, expiresAt: { $gt: nowIso } },
    { $set: { used: true, usedAt: nowIso } }
  );
  if (!consumeRes || consumeRes.modifiedCount === 0) {
    return { ok: false, status: 400, error: "Invalid, expired, or already-used verification code." };
  }

  await db.collection("users").updateOne(
    { userId: record.userId },
    { $set: { emailVerified: true, emailVerifiedAt: nowIso, updatedAt: nowIso } }
  );

  return { ok: true, record };
}
