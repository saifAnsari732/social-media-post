import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { firebaseAuth, firebaseIdentityRequest, verifyFirebaseIdToken } from "@/lib/firebaseIdentity";
import {
  canUseFirebaseEmailOtp,
  consumeFirebaseEmailOtp,
  consumePreSignupProof,
  issueFirebaseEmailOtp,
  issuePreSignupOtp,
  verifyPreSignupOtp
} from "@/lib/firebaseOtp";
import { registerUser } from "@/lib/db";
import { createSession, attachSessionCookies } from "@/lib/security/session";
import { getClientIp } from "@/lib/security/rateLimit";
import { firebaseRateLimit } from "@/lib/firebaseRateLimit.mjs";
import { isPlatformAdminRole, getDashboardPathForRole } from "@/lib/security/rbac";
import { verifyTotpCode, verifyBackupCode } from "@/lib/security/totp";
import { validatePasswordPolicy } from "@/lib/security/password";
import { generateSecureToken, sha256Hex } from "@/lib/security/crypto";
import { isEmailConfigured, sendPasswordResetEmail } from "@/lib/email";
import { refreshRealtimeOverviewAfterRegistration } from "@/lib/firebaseRealtime";

export const dynamic = "force-dynamic";

const json = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

function isAllowedOrigin(req) {
  const reqOrigin = req.headers.get("origin");
  if (!reqOrigin) return false;

  const allowed = new Set(
    (process.env.CORS_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  for (const envUrl of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_BASE_URL]) {
    if (envUrl) {
      try {
        allowed.add(new URL(envUrl).origin);
      } catch {}
    }
  }

  try {
    allowed.add(new URL(req.url).origin);
  } catch {}

  const reqHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (reqHost) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.host === reqHost) return true;
    } catch {}
  }

  return allowed.has(reqOrigin);
}

export async function POST(req) {
  if (!isAllowedOrigin(req)) return json({ error: "Invalid origin." }, 403);

  let db;
  try {
    db = (await clientPromise).db("postfly");
    if (!(await firebaseRateLimit(db, "firebase:ip:" + getClientIp(req), 20))) {
      return json({ error: "Too many attempts." }, 429);
    }
  } catch {
    return json({ error: "Authentication storage unavailable." }, 503);
  }

  const input = await req.json().catch(() => null);
  if (
    !input ||
    ![
      "signup",
      "login",
      "resend",
      "reset",
      "token",
      "verify_otp",
      "send_signup_otp",
      "verify_signup_otp",
      "complete_signup"
    ].includes(input.action)
  ) {
    return json({ error: "Invalid request." }, 400);
  }

  let email = String(input.email || "").trim().toLowerCase();
  let verifiedClaims = null;
  if (input.action === "token") {
    if (typeof input.idToken !== "string" || !input.idToken || input.idToken.length > 16000) {
      return json({ error: "Invalid token." }, 400);
    }
    try {
      verifiedClaims = await verifyFirebaseIdToken(input.idToken);
    } catch {
      return json({ error: "Your Google session could not be verified. Please sign in again." }, 401);
    }
    const tokenEmail = String(verifiedClaims.email || "").trim().toLowerCase();
    if (email && email !== tokenEmail) return json({ error: "Email does not match the verified account." }, 403);
    email = tokenEmail;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: "Enter a valid email." }, 400);
  }

  try {
    if (!(await firebaseRateLimit(db, "firebase:email:" + email, 30))) {
      return json({ error: "Too many attempts." }, 429);
    }

    if (input.action === "send_signup_otp") {
      if (!(await firebaseRateLimit(db, "firebase:signup-send:" + email, 5))) {
        return json({ error: "Too many OTP requests. Please try again in 15 minutes." }, 429);
      }
      const otpSend = await issuePreSignupOtp(db, { email, name: input.name || "" });
      if (!otpSend.ok || !otpSend.dispatched) return json({ error: otpSend.error || "OTP dispatch failed." }, otpSend.status || 502);
      return json({
        success: true,
        otpDispatched: otpSend.dispatched,
        message: `6-digit OTP sent to ${email}`
      });
    }

    if (input.action === "verify_signup_otp") {
      const otpCheck = await verifyPreSignupOtp(db, { email, otp: input.otp });
      if (!otpCheck.ok) return json({ error: otpCheck.error }, otpCheck.status || 400);
      return json({
        success: true,
        emailVerified: true,
        verificationToken: otpCheck.verificationToken,
        message: "Email verified! Set your password to complete sign-up."
      });
    }

    if (input.action === "complete_signup") {
      const fullName = String(input.name || "").trim().slice(0, 100);
      if (fullName.length < 2) return json({ error: "Enter a full name of at least 2 characters." }, 400);
      if (typeof input.password !== "string" || input.password.length < 6 || input.password.length > 128) {
        return json({ error: "Password must be between 6 and 128 characters." }, 400);
      }
      const policy = validatePasswordPolicy(input.password, { email, name: fullName });
      if (!policy.valid) return json({ error: policy.errors[0] }, 400);

      const proof = await consumePreSignupProof(db, { email, verificationToken: input.verificationToken });
      if (!proof.ok) return json({ error: proof.error }, proof.status || 400);

      const auth = firebaseAuth();
      const fbUser = await auth.createUser({
        email,
        password: input.password,
        displayName: fullName,
        emailVerified: true
      });
      const created = await registerUser({
        name: fullName,
        email,
        password: randomBytes(32).toString("base64url") + "Aa1!"
      });
      const user = await db.collection("users").findOne({ userId: created.userId });
      await db.collection("users").updateOne(
        { userId: user.userId },
        { $set: { firebaseUid: fbUser.uid, emailVerified: true } }
      );
      await refreshRealtimeOverviewAfterRegistration(db);
      const bundle = await createSession({ user: { ...user, firebaseUid: fbUser.uid, emailVerified: true }, req, mfaVerified: true, authProvider: "firebase" });
      const res = json({ success: true });
      attachSessionCookies(res, bundle);
      return res;
    }

    if (input.action === "verify_otp") {
      const otpRes = await consumeFirebaseEmailOtp(db, {
        email,
        otp: input.otp,
        token: input.token
      });
      if (!otpRes.ok) {
        return json({ error: otpRes.error }, otpRes.status || 400);
      }
      return json({
        success: true,
        emailVerified: true,
        message: "Email verified! You can now sign in to your Postflyr workspace."
      });
    }

    if (input.action === "reset") {
      const clientIp = getClientIp(req);
      // Trigger Firebase identity OOB request (preserves emulator tests & Firebase native users)
      await firebaseIdentityRequest("sendOobCode", { requestType: "PASSWORD_RESET", email }).catch(() => null);

      // Issue and dispatch reliable Gmail SMTP / Resend reset link when outside Firebase emulator
      if (!process.env.FIREBASE_AUTH_EMULATOR_HOST && isEmailConfigured()) {
        const appOrigin = req.headers.get("origin") || req.nextUrl?.origin || "";
        const dbUser = await db.collection("users").findOne({ email });
        if (dbUser) {
          const rawToken = generateSecureToken(32);
          const tokenHash = sha256Hex(rawToken);
          await db.collection("password_reset_tokens").updateMany(
            { userId: dbUser.userId, used: false },
            { $set: { used: true, invalidatedAt: new Date().toISOString() } }
          );
          await db.collection("password_reset_tokens").insertOne({
            tokenHash,
            userId: dbUser.userId,
            email,
            used: false,
            requestedIp: clientIp,
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString()
          });
          await sendPasswordResetEmail({
            toEmail: email,
            resetToken: rawToken,
            appUrlOverride: appOrigin,
            expiresInMinutes: 30
          });
        } else {
          // Firebase user may exist prior to first MongoDB login
          const fbUser = await firebaseAuth().getUserByEmail(email).catch(() => null);
          if (fbUser) {
            const fbResetLink = await firebaseAuth()
              .generatePasswordResetLink(email, appOrigin ? { url: `${appOrigin}/firebase-login` } : undefined)
              .catch(() => null);
            if (fbResetLink) {
              await sendPasswordResetEmail({
                toEmail: email,
                resetLinkOverride: fbResetLink,
                appUrlOverride: appOrigin,
                expiresInMinutes: 60
              });
            }
          }
        }
      }

      return json({
        success: true,
        message: "If an account exists for that email, a password reset link has been sent to your inbox."
      });
    }

    if (input.action === "resend" && !input.password && canUseFirebaseEmailOtp()) {
      try {
        const fbUser = await firebaseAuth().getUserByEmail(email);
        if (fbUser.emailVerified) {
          return json({
            success: true,
            alreadyVerified: true,
            message: "This email is already verified. Sign in with your password."
          });
        }
        const otpSend = await issueFirebaseEmailOtp(db, {
          email,
          uid: fbUser.uid,
          name: fbUser.displayName || ""
        });
        return json({
          success: true,
          otpDispatched: Boolean(otpSend?.dispatched),
          message: otpSend?.dispatched
            ? "A new 6-digit OTP and verification link were sent to your email."
            : "Verification request processed. Check your inbox."
        });
      } catch (error) {
        // Generic anti-enumeration message when account does not exist
        if (error?.code !== "auth/user-not-found") return json({ error: "Verification is temporarily unavailable." }, 503);
        return json({
          success: true,
          message: "If an unverified account exists for that email, a 6-digit OTP has been sent."
        });
      }
    }

    if (
      input.action !== "token" &&
      (typeof input.password !== "string" || input.password.length < 6 || input.password.length > 128)
    ) {
      return json({ error: "Enter a valid password." }, 400);
    }

    if (input.action === "signup") {
      const policy = validatePasswordPolicy(input.password, { email, name: input.name });
      if (!policy.valid) return json({ error: policy.errors[0] }, 400);
    }

    if (input.action === "token" && (typeof input.idToken !== "string" || input.idToken.length > 16000)) {
      return json({ error: "Invalid token." }, 400);
    }

    const credentials =
      input.action === "token"
        ? { idToken: input.idToken }
        : await firebaseIdentityRequest(
            input.action === "signup" ? "signUp" : "signInWithPassword",
            {
              email,
              password: input.password,
              ...(input.action === "signup" && input.name ? { displayName: String(input.name).slice(0, 100) } : {}),
              returnSecureToken: true
            }
          );

    if (!credentials.idToken) {
      return json({ error: "Complete Firebase multi-factor authentication with your configured provider." }, 401);
    }

    if (input.action === "signup" || input.action === "resend") {
      await firebaseIdentityRequest("sendOobCode", {
        requestType: "VERIFY_EMAIL",
        idToken: credentials.idToken
      });
      let otpDispatched = false;
      if (canUseFirebaseEmailOtp()) {
        const otpSend = await issueFirebaseEmailOtp(db, {
          email,
          uid: credentials.localId || null,
          name: input.name || ""
        }).catch(() => ({ dispatched: false }));
        otpDispatched = Boolean(otpSend?.dispatched);
      }
      return json({
        success: true,
        otpDispatched,
        message: otpDispatched
          ? "6-digit OTP and verification link sent to your email. Verify below or via inbox link."
          : "Verification email requested. Verify your email, then sign in."
      });
    }

    const claims = verifiedClaims || await verifyFirebaseIdToken(credentials.idToken);
    if (!["password", "google.com"].includes(claims.firebase?.sign_in_provider)) {
      return json({ error: "Unsupported sign-in provider." }, 403);
    }
    if (!claims.email_verified || claims.email?.toLowerCase() !== email) {
      return json({ error: "Verify your Firebase email first." }, 403);
    }

    let user = await db.collection("users").findOne({ firebaseUid: claims.uid });
    if (user && user.email?.toLowerCase() !== email) {
      return json({ error: "Your verified email has changed. Contact support to update your workspace." }, 403);
    }

    let needsLink = false;
    const isGoogleVerified =
      claims.firebase?.sign_in_provider === "google.com" && Boolean(claims.email_verified);
    if (!user) {
      const existing = await db.collection("users").findOne({ email });
      if (existing && isPlatformAdminRole(existing.role)) {
        return json({ error: "This administrator account must use its existing secure sign-in method. Contact an administrator to link Google." }, 403);
      }
      if (existing && !existing.emailVerified && !isGoogleVerified) {
        return json({ error: "Use the existing secure login for this account." }, 403);
      }
      if (existing) {
        user = existing;
      } else {
        const created = await registerUser({
          name: String(claims.name || input.name || email.split("@")[0] + " User").slice(0, 100),
          email,
          password: randomBytes(32).toString("base64url") + "Aa1!"
        });
        user = await db.collection("users").findOne({ userId: created.userId });
      }
      needsLink = true;
    }

    if (/^(suspended|blocked|disabled|deleted)$/i.test(user.status || "")) {
      return json({ error: "Your account has been suspended or disabled. Contact support." }, 403);
    }

    if (user.mfaEnabled) {
      let verified = false;
      if (input.totpCode) {
        verified = verifyTotpCode(user.totpSecretEncrypted, String(input.totpCode));
      } else if (input.backupCode) {
        const backup = verifyBackupCode(String(input.backupCode), user.totpBackupCodes || []);
        if (backup.valid) {
          const updated = await db.collection("users").updateOne(
            { userId: user.userId, totpBackupCodes: user.totpBackupCodes },
            { $set: { totpBackupCodes: backup.remainingHashes } }
          );
          verified = Boolean(updated.modifiedCount);
        }
      }
      if (!verified) {
        return json({ error: "Enter a valid authenticator or recovery code.", mfaRequired: true }, 401);
      }
    }

    if (needsLink) {
      const linked = await db.collection("users").updateOne(
        { userId: user.userId, $or: [{ firebaseUid: { $exists: false } }, { firebaseUid: claims.uid }] },
        { $set: { firebaseUid: claims.uid, emailVerified: true } }
      );
      if (!linked.matchedCount) return json({ error: "Account linking denied." }, 403);
      await db.collection("sessions").updateMany(
        { userId: user.userId, revokedAt: null },
        { $set: { revokedAt: new Date().toISOString(), revokeReason: "FIREBASE_LINKED" } }
      );
      await refreshRealtimeOverviewAfterRegistration(db);
    }

    const isAdminAccount = isPlatformAdminRole(user.role);
    const bundle = await createSession({
      user,
      req,
      mfaVerified: true,
      isSuperAdminSession: isAdminAccount,
      authProvider: "firebase"
    });
    const redirectTo = getDashboardPathForRole(user.role);
    const res = json({
      success: true,
      redirectTo,
      user: {
        userId: user.userId,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId || null
      }
    });
    attachSessionCookies(res, { ...bundle, isSuperAdmin: isAdminAccount });
    return res;
  } catch (err) {
    const safeError = err?.firebaseCode
      ? err.message
      : "Firebase sign-in failed or server Admin credentials are not configured.";
    return json({ error: safeError }, 401);
  }
}
