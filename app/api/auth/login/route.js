import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { authenticateUser } from "@/lib/db";
import { createSession, attachSessionCookies } from "@/lib/security/session";
import {
  checkRateLimit,
  checkLoginLockout,
  evaluateSuspiciousLogin,
  getClientIp,
  getUserAgent,
  isIpBlocked,
  logSecurityEvent
} from "@/lib/security/rateLimit";
import { getDashboardPathForRole, isPlatformAdminRole } from "@/lib/security/rbac";
import { verifyTotpCode, verifyBackupCode } from "@/lib/security/totp";

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  try {
    if (await isIpBlocked(ip)) {
      return NextResponse.json({ error: "Access denied from this IP address." }, { status: 403 });
    }

    // Per-IP login rate limiting (20 attempts per 15 min)
    const ipRl = checkRateLimit(`login:ip:${ip}`, { maxRequests: 20, windowMs: 15 * 60 * 1000 });
    if (!ipRl.allowed) {
      await logSecurityEvent({
        type: "RATE_LIMIT_EXCEEDED",
        severity: "MEDIUM",
        ip,
        userAgent,
        message: `Login rate limit exceeded for IP ${ip}`
      });
      return NextResponse.json(
        { error: "Too many login attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSec) } }
      );
    }

    const { email, password, totpCode, backupCode } = await req.json();
    const cleanEmail = String(email || "").toLowerCase().trim();

    if (!cleanEmail || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    // Account-level brute-force lockout check
    const lockout = await checkLoginLockout(cleanEmail, ip);
    if (lockout.locked) {
      await logSecurityEvent({
        type: "BRUTE_FORCE_LOCKOUT",
        severity: "HIGH",
        email: cleanEmail,
        ip,
        userAgent,
        message: `Brute-force lockout triggered for ${cleanEmail} after ${lockout.attempts} failed attempts`
      });
      return NextResponse.json(
        { error: "Account temporarily locked due to repeated failed login attempts. Try again in 15 minutes." },
        { status: 429, headers: { "Retry-After": String(lockout.retryAfterSec) } }
      );
    }

    let user;
    try {
      user = await authenticateUser({ email: cleanEmail, password });
    } catch (authErr) {
      await logSecurityEvent({
        type: "FAILED_LOGIN",
        severity: "MEDIUM",
        email: cleanEmail,
        ip,
        userAgent,
        message: `Failed login attempt for ${cleanEmail}: ${authErr.message}`
      });
      return NextResponse.json(
        { error: authErr.message || "Invalid email or password." },
        { status: 401 }
      );
    }

    // Check if TOTP MFA is enabled on this account
    let mfaVerified = !user.mfaEnabled;
    if (user.mfaEnabled) {
      const client = await clientPromise;
      const db = client.db("postfly");
      const fullUser = await db.collection("users").findOne({ userId: user.userId });

      if (totpCode) {
        const ok = verifyTotpCode(fullUser?.totpSecretEncrypted, totpCode);
        if (!ok) {
          await logSecurityEvent({
            type: "FAILED_MFA",
            severity: "HIGH",
            userId: user.userId,
            email: user.email,
            organizationId: user.organizationId,
            ip,
            userAgent,
            message: `Invalid TOTP MFA code during login for ${user.email}`
          });
          return NextResponse.json({ error: "Invalid MFA verification code.", mfaRequired: true }, { status: 401 });
        }
        mfaVerified = true;
      } else if (backupCode) {
        const resBackup = verifyBackupCode(backupCode, fullUser?.totpBackupCodes || []);
        if (!resBackup.valid) {
          await logSecurityEvent({
            type: "FAILED_MFA",
            severity: "HIGH",
            userId: user.userId,
            email: user.email,
            organizationId: user.organizationId,
            ip,
            userAgent,
            message: `Invalid MFA backup code during login for ${user.email}`
          });
          return NextResponse.json({ error: "Invalid recovery backup code.", mfaRequired: true }, { status: 401 });
        }
        const consumed = await db.collection("users").updateOne(
          { userId: user.userId, totpBackupCodes: fullUser.totpBackupCodes },
          { $set: { totpBackupCodes: resBackup.remainingHashes, updatedAt: new Date().toISOString() } }
        );
        if (!consumed.modifiedCount) {
          return NextResponse.json({ error: "Recovery backup code already used.", mfaRequired: true }, { status: 401 });
        }
        mfaVerified = true;
      }
    }

    // Detect suspicious IP / device anomalies
    const risk = await evaluateSuspiciousLogin({ user, ip, userAgent });

    const isPlatformAdmin = isPlatformAdminRole(user.role);
    const sessionBundle = await createSession({
      user,
      req,
      mfaVerified,
      isSuperAdminSession: isPlatformAdmin && mfaVerified
    });

    await logSecurityEvent({
      type: "LOGIN_SUCCESS",
      severity: risk.suspicious ? "MEDIUM" : "INFO",
      userId: user.userId,
      email: user.email,
      organizationId: user.organizationId,
      ip,
      userAgent,
      message: `Successful login for ${user.email}${mfaVerified ? "" : " (pending MFA)"}`,
      details: { suspicious: risk.suspicious, reasons: risk.reasons, mfaVerified }
    });

    const res = NextResponse.json({
      success: true,
      message: mfaVerified ? "Login successful!" : "Password verified. Please enter your 6-digit MFA code.",
      mfaRequired: !mfaVerified,
      suspiciousLoginAlert: risk.suspicious ? risk.reasons : null,
      redirectTo: getDashboardPathForRole(user.role),
      user
    });

    attachSessionCookies(res, {
      cookieValue: sessionBundle.cookieValue,
      accessToken: sessionBundle.accessToken,
      accessTokenMaxAgeSec: sessionBundle.accessTokenMaxAgeSec,
      refreshCookieValue: sessionBundle.refreshCookieValue,
      refreshMaxAgeSec: sessionBundle.refreshMaxAgeSec,
      csrfToken: sessionBundle.csrfToken,
      maxAgeSec: sessionBundle.maxAgeSec,
      isSuperAdmin: isPlatformAdmin && mfaVerified
    });

    return res;
  } catch (error) {
    console.error("Login Error:", error?.message);
    return NextResponse.json(
      { error: "Authentication failed. Please try again." },
      { status: 500 }
    );
  }
}
