import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getEncryptionKeyStatus, getSecretAccessAudit } from "@/lib/security/crypto";
import { logSecurityEvent } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function GET(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_SECURITY });
  if (auth.error) return auth.error;

  const db = await getDb();
  const [events, blockedIps, permissionLogs, sessions] = await Promise.all([
    db.collection("security_events").find({}).sort({ timestamp: -1 }).limit(150).toArray(),
    db.collection("blocked_ips").find({ active: true }).sort({ createdAt: -1 }).toArray(),
    db.collection("permission_audit_logs").find({}).sort({ timestamp: -1 }).limit(50).toArray(),
    db.collection("sessions").find({ revokedAt: null }).sort({ lastSeenAt: -1 }).limit(50).toArray()
  ]);

  const failedLogins = events.filter((e) => e.type === "FAILED_LOGIN" || e.type === "FAILED_MFA");
  const suspiciousLogins = events.filter((e) => e.type === "SUSPICIOUS_LOGIN" || e.type === "BRUTE_FORCE_LOCKOUT");
  const unusualIpActivity = events.filter(
    (e) => e.type === "UNUSUAL_IP_ACTIVITY" || e.type === "RATE_LIMIT_EXCEEDED"
  );
  const crossTenantAlerts = events.filter(
    (e) =>
      e.type === "CROSS_TENANT_ACCESS_ATTEMPT" ||
      e.type === "REFRESH_TOKEN_REUSE_DETECTED" ||
      e.type === "UNAUTHORIZED_SUPER_ADMIN_ACCESS"
  );

  // Aggregate top IPs by failed login count
  const ipFailureMap = {};
  for (const ev of failedLogins) {
    if (ev.ip && ev.ip !== "unknown") {
      ipFailureMap[ev.ip] = (ipFailureMap[ev.ip] || 0) + 1;
    }
  }
  const topSuspiciousIps = Object.entries(ipFailureMap)
    .map(([ip, count]) => ({ ip, failedAttempts: count }))
    .sort((a, b) => b.failedAttempts - a.failedAttempts)
    .slice(0, 10);

  const nowIso = new Date().toISOString();
  const activeSessions = sessions
    .filter((s) => s.expiresAt > nowIso)
    .map(({ tokenHash, csrfToken, ...safe }) => safe);

  return NextResponse.json({
    success: true,
    summary: {
      failedLoginsCount: failedLogins.length,
      suspiciousLoginsCount: suspiciousLogins.length,
      unusualIpCount: unusualIpActivity.length,
      criticalAlertsCount: crossTenantAlerts.length,
      blockedIpsCount: blockedIps.length,
      activeSessionsCount: activeSessions.length
    },
    failedLogins: failedLogins.slice(0, 40),
    suspiciousLogins: suspiciousLogins.slice(0, 40),
    unusualIpActivity: unusualIpActivity.slice(0, 40),
    crossTenantAlerts: crossTenantAlerts.slice(0, 40),
    topSuspiciousIps,
    blockedIps,
    activeSessions,
    permissionAuditLogs: permissionLogs,
    encryptionStatus: getEncryptionKeyStatus(),
    secretAccessAudit: getSecretAccessAudit().slice(0, 25)
  });
}

export async function POST(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_SECURITY });
  if (auth.error) return auth.error;

  const { action, ip, reason = "Blocked via Security Center" } = await req.json();
  if (!ip) return NextResponse.json({ error: "IP address is required." }, { status: 400 });

  const db = await getDb();
  const cleanIp = String(ip).trim();

  if (action === "block_ip") {
    await db.collection("blocked_ips").updateOne(
      { ip: cleanIp },
      {
        $set: {
          ip: cleanIp,
          active: true,
          reason,
          blockedBy: auth.user.email,
          createdAt: new Date().toISOString()
        }
      },
      { upsert: true }
    );
    await logSecurityEvent({
      type: "IP_BLOCKED",
      severity: "HIGH",
      userId: auth.userId,
      email: auth.user.email,
      ip: cleanIp,
      message: `IP ${cleanIp} blocked by ${auth.user.email}: ${reason}`
    });
    return NextResponse.json({ success: true, blocked: cleanIp });
  }

  if (action === "unblock_ip") {
    await db.collection("blocked_ips").updateOne(
      { ip: cleanIp },
      { $set: { active: false, unblockedAt: new Date().toISOString(), unblockedBy: auth.user.email } }
    );
    return NextResponse.json({ success: true, unblocked: cleanIp });
  }

  return NextResponse.json({ error: "Invalid security action." }, { status: 400 });
}
