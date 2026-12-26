import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  attachSessionCookies,
  issueAccessToken,
  markSessionMfaVerified,
  requireAuth,
  revokeSession,
  createSession
} from "@/lib/security/session";
import { generateTotpSecret, verifyBackupCode, verifyTotpCode } from "@/lib/security/totp";
import { logSecurityEvent } from "@/lib/security/rateLimit";
import { isPlatformAdminRole } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function POST(req) {
  const auth = await requireAuth(req, { allowMfaPending: true });
  if (auth.error) return auth.error;

  const { action, code, backupCode } = await req.json();
  const db = await getDb();

  // 1. Begin TOTP enrollment (generates encrypted secret + otpauth URI + single-use backup codes)
  if (action === "setup") {
    if (auth.mfaEnabled && !auth.mfaVerified) {
      return NextResponse.json({ error: "Complete your current MFA challenge before modifying MFA settings." }, { status: 403 });
    }
    const enrollment = generateTotpSecret(auth.user.email, "Postflyr");
    await db.collection("users").updateOne(
      { userId: auth.userId },
      {
        $set: {
          totpPendingSecretEncrypted: enrollment.encryptedSecret,
          totpPendingBackupCodes: enrollment.backupCodeHashes,
          updatedAt: new Date().toISOString()
        }
      }
    );

    return NextResponse.json({
      success: true,
      otpauthUri: enrollment.otpauthUri,
      manualSecret: enrollment.secretBase32,
      backupCodes: enrollment.backupCodes
    });
  }

  // 2. Confirm TOTP enrollment with a valid 6-digit authenticator code
  if (action === "enable") {
    const fullUser = await db.collection("users").findOne({ userId: auth.userId });
    if (!fullUser?.totpPendingSecretEncrypted) {
      return NextResponse.json({ error: "No pending MFA setup found. Start setup first." }, { status: 400 });
    }

    const valid = verifyTotpCode(fullUser.totpPendingSecretEncrypted, code);
    if (!valid) {
      return NextResponse.json({ error: "Invalid 6-digit TOTP code. Please try again." }, { status: 400 });
    }

    await db.collection("users").updateOne(
      { userId: auth.userId },
      {
        $set: {
          mfaEnabled: true,
          totpSecretEncrypted: fullUser.totpPendingSecretEncrypted,
          totpBackupCodes: fullUser.totpPendingBackupCodes || [],
          mfaEnabledAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        $unset: {
          totpPendingSecretEncrypted: "",
          totpPendingBackupCodes: ""
        }
      }
    );

    await markSessionMfaVerified(auth.session.sessionId);

    await logSecurityEvent({
      type: "MFA_ENABLED",
      severity: "INFO",
      userId: auth.userId,
      email: auth.user.email,
      organizationId: auth.organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `TOTP Multi-Factor Authentication enabled for ${auth.user.email}`
    });

    const res = NextResponse.json({ success: true, mfaEnabled: true, message: "TOTP MFA enabled successfully." });
    const freshAccessToken = issueAccessToken({
      sessionId: auth.session.sessionId,
      userId: auth.userId,
      organizationId: auth.organizationId,
      role: auth.role,
      mfaVerified: true
    });
    attachSessionCookies(res, { accessToken: freshAccessToken });
    return res;
  }

  // 3. Complete MFA challenge for a pending login session
  if (action === "verify_challenge") {
    const fullUser = await db.collection("users").findOne({ userId: auth.userId });
    if (!fullUser?.mfaEnabled || !fullUser?.totpSecretEncrypted) {
      return NextResponse.json({ error: "MFA is not enabled on this account." }, { status: 400 });
    }

    let ok = false;
    if (code) {
      ok = verifyTotpCode(fullUser.totpSecretEncrypted, code);
    } else if (backupCode) {
      const resBackup = verifyBackupCode(backupCode, fullUser.totpBackupCodes || []);
      if (resBackup.valid) {
        const consumed = await db.collection("users").updateOne(
          { userId: auth.userId, totpBackupCodes: fullUser.totpBackupCodes },
          { $set: { totpBackupCodes: resBackup.remainingHashes, updatedAt: new Date().toISOString() } }
        );
        ok = consumed.modifiedCount === 1;
      }
    }

    if (!ok) {
      await logSecurityEvent({
        type: "FAILED_MFA",
        severity: "HIGH",
        userId: auth.userId,
        email: auth.user.email,
        organizationId: auth.organizationId,
        ip: auth.ip,
        userAgent: auth.userAgent,
        message: `Failed MFA challenge verification for ${auth.user.email}`
      });
      return NextResponse.json({ error: "Invalid verification code." }, { status: 401 });
    }

    await markSessionMfaVerified(auth.session.sessionId);
    const isPlatformAdmin = isPlatformAdminRole(auth.role);
    const res = NextResponse.json({ success: true, mfaVerified: true, message: "MFA verified." });

    // Upgrade platform admin cookie on MFA completion and revoke the pre-MFA pending session
    if (isPlatformAdmin) {
      await revokeSession(auth.session.sessionId, auth.userId);
      const elevated = await createSession({
        user: auth.user,
        req,
        mfaVerified: true,
        isSuperAdminSession: true
      });
      attachSessionCookies(res, {
        cookieValue: elevated.cookieValue,
        accessToken: elevated.accessToken,
        accessTokenMaxAgeSec: elevated.accessTokenMaxAgeSec,
        refreshCookieValue: elevated.refreshCookieValue,
        refreshMaxAgeSec: elevated.refreshMaxAgeSec,
        csrfToken: elevated.csrfToken,
        maxAgeSec: elevated.maxAgeSec,
        isSuperAdmin: true
      });
    } else {
      const freshAccessToken = issueAccessToken({
        sessionId: auth.session.sessionId,
        userId: auth.userId,
        organizationId: auth.organizationId,
        role: auth.role,
        mfaVerified: true
      });
      attachSessionCookies(res, { accessToken: freshAccessToken });
    }

    return res;
  }

  // 4. Disable MFA (requires valid current TOTP code)
  if (action === "disable") {
    if (!auth.mfaVerified) {
      return NextResponse.json({ error: "MFA verification required before disabling MFA." }, { status: 403 });
    }
    const fullUser = await db.collection("users").findOne({ userId: auth.userId });
    if (!verifyTotpCode(fullUser?.totpSecretEncrypted, code)) {
      return NextResponse.json({ error: "Current 6-digit TOTP code is required to disable MFA." }, { status: 400 });
    }

    await db.collection("users").updateOne(
      { userId: auth.userId },
      {
        $set: { mfaEnabled: false, updatedAt: new Date().toISOString() },
        $unset: { totpSecretEncrypted: "", totpBackupCodes: "" }
      }
    );

    await logSecurityEvent({
      type: "MFA_DISABLED",
      severity: "MEDIUM",
      userId: auth.userId,
      email: auth.user.email,
      organizationId: auth.organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `TOTP Multi-Factor Authentication disabled for ${auth.user.email}`
    });

    return NextResponse.json({ success: true, mfaEnabled: false });
  }

  return NextResponse.json({ error: "Invalid MFA action." }, { status: 400 });
}
