import crypto from "node:crypto";
import { firebaseAuth, hasFirebaseAdminCredentials } from "@/lib/firebaseIdentity";
import { isEmailConfigured, sendEmailVerificationEmail, sendSignupOtpEmail } from "@/lib/email";
import { getSessionSigningKey } from "@/lib/security/crypto";
import { deliverOtp } from "./otpDispatch.mjs";

function sha256(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function signupOtpHash(email, otp, version = 2) {
  const value = `${email}:${otp}`;
  if (version !== 2) return sha256(value);
  return crypto.createHmac("sha256", getSessionSigningKey()).update("firebase-signup-otp:" + value).digest("hex");
}

function safeHexEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export function canUseFirebaseEmailOtp() {
  return (
    !process.env.FIREBASE_AUTH_EMULATOR_HOST &&
    isEmailConfigured() &&
    hasFirebaseAdminCredentials()
  );
}

/**
 * Issues a single-use 6-digit OTP and 1-click verification link stored hashed in MongoDB
 * and dispatches it over the configured mail transport (Gmail SMTP / Resend).
 */
export async function issueFirebaseEmailOtp(db, { email, uid = null, name = "" }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !canUseFirebaseEmailOtp()) {
    return { dispatched: false };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const linkToken = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();

  const res = await deliverOtp(db.collection("firebase_email_otps"),
    {
      email: cleanEmail,
      uid: uid || null,
      otpHash: signupOtpHash(cleanEmail, otp),
      otpHashVersion: 2,
      linkTokenHash: sha256(linkToken),
      attempts: 0,
      expiresAt: now + 15 * 60 * 1000,
      createdAt: new Date(now).toISOString()
    },
    () => sendEmailVerificationEmail({
      toEmail: cleanEmail,
      verificationToken: linkToken,
      otpCode: otp,
      userName: String(name || cleanEmail.split("@")[0]).slice(0, 100),
      expiresInHours: 0.25
    })
  );

  return {
    dispatched: Boolean(res?.dispatched),
    provider: res?.provider || null
  };
}

/**
 * Atomically verifies a Firebase email OTP or 1-click verification link and marks
 * the corresponding Firebase Auth account as emailVerified=true.
 */
export async function consumeFirebaseEmailOtp(db, { email = "", otp = "", token = "" }) {
  if (!canUseFirebaseEmailOtp()) {
    return { ok: false, status: 400, error: "Firebase OTP verification is not active." };
  }

  const now = Date.now();
  const cleanToken = String(token || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanOtp = String(otp || "").replace(/\D/g, "");

  let verifiedEmail = cleanEmail;
  let verifiedUid = null;

  if (cleanToken) {
    const consumed = await db.collection("firebase_email_otps").findOneAndDelete({
      linkTokenHash: sha256(cleanToken),
      expiresAt: { $gt: now }
    });
    const record = consumed?.value ?? consumed;
    if (!record?.email) {
      return { ok: false, status: 400, error: "Verification link is invalid or expired." };
    }
    verifiedEmail = record.email;
    verifiedUid = record.uid || null;
  } else {
    if (!cleanEmail || cleanOtp.length !== 6) {
      return { ok: false, status: 400, error: "Enter a valid email and 6-digit verification code." };
    }

    const record = await db.collection("firebase_email_otps").findOne({
      email: cleanEmail,
      expiresAt: { $gt: now }
    });

    if (!record) {
      return { ok: false, status: 400, error: "Verification code expired or not found. Request a new code." };
    }
    if ((record.attempts || 0) >= 5) {
      return { ok: false, status: 429, error: "Too many invalid attempts. Please request a new OTP." };
    }

    const expectedHash = signupOtpHash(cleanEmail, cleanOtp, record.otpHashVersion || 1);
    if (!safeHexEqual(expectedHash, record.otpHash)) {
      await db.collection("firebase_email_otps").updateOne(
        { email: cleanEmail, otpHash: record.otpHash, attempts: { $lt: 5 } },
        { $inc: { attempts: 1 } }
      );
      return { ok: false, status: 400, error: "Invalid 6-digit verification code." };
    }

    const deleted = await db.collection("firebase_email_otps").findOneAndDelete({
      email: cleanEmail,
      otpHash: record.otpHash, expiresAt: { $gt: Date.now() }, attempts: { $lt: 5 }
    });
    if (!(deleted?.value ?? deleted)) {
      return { ok: false, status: 400, error: "Verification code already used." };
    }
    verifiedEmail = record.email;
    verifiedUid = record.uid || null;
  }

  const auth = firebaseAuth();
  const fbUser = verifiedUid
    ? await auth.getUser(verifiedUid)
    : await auth.getUserByEmail(verifiedEmail);

  if (fbUser.disabled || fbUser.email?.trim().toLowerCase() !== verifiedEmail ||
      (verifiedUid && verifiedUid !== fbUser.uid)) {
    return { ok: false, status: 400, error: "Account changed. Request a new verification code." };
  }
  await auth.updateUser(fbUser.uid, { emailVerified: true });

  return {
    ok: true,
    email: verifiedEmail,
    uid: fbUser.uid
  };
}

/**
 * Sends a 6-digit OTP to an email address BEFORE creating the Firebase Auth user
 * (inline Send OTP -> Verify OTP -> Set Password Sign Up flow).
 */
export async function issuePreSignupOtp(db, { email, name = "" }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !canUseFirebaseEmailOtp()) {
    return { ok: false, status: 503, error: "Email OTP service is not configured." };
  }

  const auth = firebaseAuth();
  let existingFb;
  try {
    existingFb = await auth.getUserByEmail(cleanEmail);
  } catch (err) {
    if (err?.code !== "auth/user-not-found") {
      return { ok: false, status: 503, error: "Account verification is temporarily unavailable. Please try again." };
    }
  }
  if (existingFb) {
    return { ok: false, status: 409, error: "An account with this email already exists. Please log in instead." };
  }

  const existingUser = await db.collection("users").findOne({ email: cleanEmail }, { projection: { _id: 1 } });
  if (existingUser) {
    return { ok: false, status: 409, error: "An account with this email already exists. Please log in instead." };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = signupOtpHash(cleanEmail, otp);
  const now = Date.now();

  const sendRes = await deliverOtp(db.collection("firebase_signup_otps"),
    {
      email: cleanEmail,
      otpHash,
      otpHashVersion: 2,
      attempts: 0,
      verified: false,
      verificationTokenHash: null,
      expiresAt: now + 15 * 60 * 1000,
      proofExpiresAt: null,
      createdAt: new Date(now).toISOString()
    },
    () => sendSignupOtpEmail({
      toEmail: cleanEmail,
      otpCode: otp,
      userName: String(name || cleanEmail.split("@")[0]).slice(0, 100),
      expiresInMinutes: 15
    })
  );
  if (sendRes.busy) return { ok: false, status: 429, error: "An email is already being sent. Please wait." };
  if (sendRes.provider === "test-domain") return { ok: false, status: 400, error: "Use a working email address to receive a code." };
  if (!sendRes.dispatched) {
    return { ok: false, status: 502, error: "Could not send the verification email. Please try again." };
  }

  return {
    ok: true,
    dispatched: Boolean(sendRes?.dispatched),
    provider: sendRes?.provider || "smtp"
  };
}

/**
 * Verifies a pre-signup 6-digit OTP and returns a short-lived proof token
 * required by `complete_signup`.
 */
export async function verifyPreSignupOtp(db, { email, otp }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanOtp = String(otp || "").replace(/\D/g, "");
  if (!cleanEmail || cleanOtp.length !== 6) {
    return { ok: false, status: 400, error: "Enter a valid 6-digit OTP code." };
  }

  const now = Date.now();
  const record = await db.collection("firebase_signup_otps").findOne({
    email: cleanEmail,
    verified: { $ne: true },
    expiresAt: { $gt: now }
  });

  if (!record) {
    return { ok: false, status: 400, error: "OTP expired or not requested. Click Send OTP first." };
  }
  if ((record.attempts || 0) >= 5) {
    await db.collection("firebase_signup_otps").deleteOne({
      email: cleanEmail, otpHash: record.otpHash, verified: { $ne: true }, attempts: { $gte: 5 }
    });
    return { ok: false, status: 429, error: "Too many invalid OTP attempts. Request a new code." };
  }

  if (!safeHexEqual(signupOtpHash(cleanEmail, cleanOtp, record.otpHashVersion || 1), record.otpHash)) {
    await db.collection("firebase_signup_otps").updateOne(
      { email: cleanEmail, otpHash: record.otpHash, verified: { $ne: true }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } }
    );
    return { ok: false, status: 400, error: "Invalid 6-digit OTP code." };
  }

  const verificationToken = crypto.randomBytes(32).toString("base64url");
  const proofExpiresAt = now + 30 * 60 * 1000;
  const updated = await db.collection("firebase_signup_otps").findOneAndUpdate(
    { email: cleanEmail, otpHash: record.otpHash, verified: { $ne: true }, expiresAt: { $gt: now }, attempts: { $lt: 5 } },
    {
      $set: {
        verified: true,
        verificationTokenHash: sha256(verificationToken),
        proofExpiresAt
      }
    },
    { returnDocument: "after" }
  );

  if (!(updated?.value ?? updated)) {
    return { ok: false, status: 400, error: "OTP already consumed. Request a new code." };
  }

  return { ok: true, verificationToken };
}

/**
 * Atomically consumes a verified pre-signup proof token before creating the account.
 */
export async function consumePreSignupProof(db, { email, verificationToken }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanToken = String(verificationToken || "").trim();
  if (!cleanEmail || !cleanToken) {
    return { ok: false, status: 400, error: "Verify your email OTP before completing sign-up." };
  }

  const consumed = await db.collection("firebase_signup_otps").findOneAndDelete({
    email: cleanEmail,
    verified: true,
    verificationTokenHash: sha256(cleanToken),
    proofExpiresAt: { $gt: Date.now() }
  });

  if (!(consumed?.value ?? consumed)) {
    return { ok: false, status: 400, error: "Email verification expired. Request and verify a new OTP." };
  }

  return { ok: true };
}

