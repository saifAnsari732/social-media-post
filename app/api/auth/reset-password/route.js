import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { findUserByEmail, resetPasswordByEmail } from "@/lib/db";
import { generateSecureToken, sha256Hex } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp, getUserAgent, logSecurityEvent } from "@/lib/security/rateLimit";
import { validatePasswordPolicy } from "@/lib/security/password";
import { isEmailConfigured, sendPasswordResetEmail } from "@/lib/email";

/**
 * Secure Password Reset Flow (Single-Use, 30-Minute Expiring Token)
 * - action: "request_reset" -> issues a single-use hashed token stored in `password_reset_tokens`
 * - action: "confirm_reset" -> validates token, enforces password policy, updates Argon2id hash, revokes all sessions
 * - Never allows unauthenticated password reset by email alone!
 */

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  try {
    const rl = checkRateLimit(`reset:${ip}`, { maxRequests: 10, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many password reset requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const { action, email, token, newPassword } = body;
    const cleanEmail = String(email || "").toLowerCase().trim();

    if (action === "request_reset" || action === "verify_email") {
      if (!cleanEmail) {
        return NextResponse.json({ error: "Email address is required." }, { status: 400 });
      }

      const user = await findUserByEmail(cleanEmail);
      let devToken = null;

      if (user && !user.firebaseUid) {
        const db = await getDb();
        const rawToken = generateSecureToken(32);
        const tokenHash = sha256Hex(rawToken);

        // Invalidate any prior unused reset tokens for this user
        await db.collection("password_reset_tokens").updateMany(
          { userId: user.userId, used: false },
          { $set: { used: true, invalidatedAt: new Date().toISOString() } }
        );

        await db.collection("password_reset_tokens").insertOne({
          tokenHash,
          userId: user.userId,
          email: user.email,
          used: false,
          requestedIp: ip,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString()
        });

        await logSecurityEvent({
          type: "PASSWORD_RESET_REQUESTED",
          severity: "INFO",
          userId: user.userId,
          email: user.email,
          organizationId: user.organizationId || null,
          ip,
          userAgent,
          message: `Single-use password reset token issued for ${user.email}`
        });

        const emailConfigured = isEmailConfigured();
        if (emailConfigured) {
          await sendPasswordResetEmail({
            toEmail: user.email,
            resetToken: rawToken,
            expiresInMinutes: 30
          });
        }

        // Only expose raw token in non-production when no email provider is configured
        if (process.env.NODE_ENV !== "production" && !emailConfigured) {
          devToken = rawToken;
        }
      }

      // Generic non-enumerating response prevents account enumeration
      return NextResponse.json({
        success: true,
        message: "If an account exists for that email, a single-use password reset token has been sent (valid for 30 minutes).",
        ...(devToken ? { devResetToken: devToken } : {})
      });
    }

    if (action === "confirm_reset" || action === "reset_password") {
      if (!token || typeof token !== "string") {
        return NextResponse.json(
          { error: "A valid single-use password reset token is required." },
          { status: 400 }
        );
      }

      const policy = validatePasswordPolicy(newPassword, { email: cleanEmail });
      if (!policy.valid) {
        return NextResponse.json({ error: policy.errors[0], errors: policy.errors }, { status: 400 });
      }

      const db = await getDb();
      const tokenHash = sha256Hex(token.trim());
      const record = await db.collection("password_reset_tokens").findOne({ tokenHash });

      if (!record || record.used) {
        return NextResponse.json({ error: "Invalid or already-used password reset token." }, { status: 400 });
      }
      if (new Date(record.expiresAt) < new Date()) {
        return NextResponse.json({ error: "Password reset token has expired. Please request a new one." }, { status: 400 });
      }

      // Atomically mark token single-use consumed BEFORE updating password
      const consumeRes = await db.collection("password_reset_tokens").updateOne(
        { tokenHash, used: false },
        { $set: { used: true, usedAt: new Date().toISOString(), usedIp: ip } }
      );
      if (!consumeRes || consumeRes.modifiedCount === 0) {
        return NextResponse.json({ error: "Invalid or already-used password reset token." }, { status: 400 });
      }

      await resetPasswordByEmail({ email: record.email, newPassword });

      await logSecurityEvent({
        type: "PASSWORD_RESET_COMPLETED",
        severity: "INFO",
        userId: record.userId,
        email: record.email,
        ip,
        userAgent,
        message: `Password reset completed via single-use token for ${record.email}`
      });

      return NextResponse.json({
        success: true,
        message: "Password updated successfully and all prior sessions were revoked. Please sign in."
      });
    }

    return NextResponse.json({ error: "Invalid action specified." }, { status: 400 });
  } catch (error) {
    console.error("Password reset error:", error?.message);
    return NextResponse.json(
      { error: error.message || "Failed to process password reset request." },
      { status: 500 }
    );
  }
}
