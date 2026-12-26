import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getEncryptionKeyStatus } from "@/lib/security/crypto";
import { getIntegrationHealthSummary } from "@/lib/security/socialIntegration";
import { hasActivePaidPlan } from "@/lib/billing/subscriptionStatus.mjs";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

function estimatePlanMrr(planName = "") {
  const p = String(planName || "").toLowerCase();
  if (p.includes("enterprise")) return 14999;
  if (p.includes("pro") || p.includes("unlimited") || p.includes("agency")) return 7999;
  if (p.includes("growth")) return 4999;
  if (p.includes("starter") && !p.includes("free") && !p.includes("trial")) return 2999;
  return 0;
}

export async function GET(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;

  const db = await getDb();
  const last24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    users,
    organizations,
    posts,
    accounts,
    rules,
    webhookLogs,
    securityEvents,
    activeSessions,
    integrationHealth
  ] = await Promise.all([
    db.collection("users").find({}).toArray(),
    db.collection("organizations").find({}).toArray(),
    db.collection("posts").find({}).toArray(),
    db.collection("accounts").find({}).toArray(),
    db.collection("rules").find({}).toArray(),
    db.collection("webhook_logs").find({}).toArray(),
    db.collection("security_events").find({}).sort({ timestamp: -1 }).limit(100).toArray(),
    db.collection("sessions").find({ revokedAt: null }).toArray(),
    getIntegrationHealthSummary()
  ]);

  const activeUsers = users.filter((u) => (u.status || "Active") === "Active").length;
  const suspendedUsers = users.filter((u) => u.status === "Suspended" || u.status === "Blocked").length;

  let activeSubscriptions = 0;
  let mrr = 0;
  for (const u of users) {
    if (!hasActivePaidPlan(u) || String(u.plan || "").toLowerCase().includes("super admin")) continue;
    const planMrr = estimatePlanMrr(u.plan);
    activeSubscriptions++;
    mrr += planMrr || 2999;
  }

  const publishedPosts = posts.filter((p) => String(p.status || "").toLowerCase() === "published").length;
  const totalApiRequests = organizations.reduce((sum, o) => sum + (Number(o.apiUsageCount) || 0), 0);

  // Real background job metrics derived from scheduled posts & webhook processing logs
  const scheduledJobs = posts.filter((p) => String(p.status || "").toLowerCase() === "scheduled").length;
  const failedPosts = posts.filter((p) => String(p.status || "").toLowerCase() === "failed").length;
  const failedWebhooks = webhookLogs.filter((w) => w.processed === false || w.error).length;
  const backgroundJobs = scheduledJobs + rules.length + webhookLogs.length;
  const failedJobs = failedPosts + failedWebhooks;

  // Estimate storage footprint from actual DB document sizes (in MB)
  const sampleBytes =
    JSON.stringify(posts).length +
    JSON.stringify(accounts.map(({ accessToken, refreshToken, ...a }) => a)).length +
    JSON.stringify(webhookLogs).length;
  const storageUsageMb = Number((sampleBytes / (1024 * 1024)).toFixed(3));

  const recentAlerts = securityEvents.filter(
    (e) => (e.severity === "HIGH" || e.severity === "CRITICAL") && e.timestamp >= last24hIso
  );

  const mem = process.memoryUsage();
  const nowIso = new Date().toISOString();
  const validActiveSessions = activeSessions.filter((s) => s.expiresAt > nowIso).length;

  return NextResponse.json({
    success: true,
    metrics: {
      totalRegisteredUsers: users.length,
      totalOrganizations: organizations.length,
      activeUsers,
      suspendedUsers,
      activeSubscriptions,
      monthlyRecurringRevenue: mrr,
      currency: "INR",
      totalSocialConnections: accounts.length,
      totalPublishedPosts: publishedPosts,
      totalPosts: posts.length,
      storageUsageMb,
      apiRequests: totalApiRequests,
      backgroundJobs,
      failedJobs,
      activeSessions: validActiveSessions,
      securityAlertsCount: recentAlerts.length
    },
    integrationHealth,
    systemHealth: {
      status: recentAlerts.some((a) => a.severity === "CRITICAL") ? "ATTENTION" : "HEALTHY",
      databaseMode: process.env.DATABASE_URL ? "MongoDB Connected" : "In-Memory Fallback",
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      nodeVersion: process.version,
      encryption: getEncryptionKeyStatus()
    },
    recentSecurityAlerts: securityEvents.slice(0, 15)
  });
}
