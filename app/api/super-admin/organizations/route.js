import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth, revokeAllUserSessions } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { deleteOrganizationData, exportOrganizationData } from "@/lib/security/tenant";
import { getIntegrationHealthSummary } from "@/lib/security/socialIntegration";
import { logSecurityEvent } from "@/lib/security/rateLimit";
import { sanitizeUser } from "@/lib/security/userSanitizer.mjs";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function GET(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;

  const db = await getDb();
  const { searchParams } = new URL(req.url);
  const detailOrgId = (searchParams.get("organizationId") || "").trim();

  if (detailOrgId) {
    const org = await db.collection("organizations").findOne({ organizationId: detailOrgId });
    if (!org) return NextResponse.json({ error: "Organization not found." }, { status: 404 });

    const [memberships, integrationStatus, activity, posts] = await Promise.all([
      db.collection("organization_memberships").find({ organizationId: detailOrgId }).toArray(),
      getIntegrationHealthSummary(detailOrgId),
      db
        .collection("security_events")
        .find({ organizationId: detailOrgId })
        .sort({ timestamp: -1 })
        .limit(30)
        .toArray(),
      db.collection("posts").find({ organizationId: detailOrgId }).toArray()
    ]);

    const memberIds = memberships.map((m) => m.userId);
    const users = memberIds.length
      ? await db.collection("users").find({ userId: { $in: memberIds } }).toArray()
      : [];
    const safeUsers = users.map(sanitizeUser);
    const storageUsageMb = Number((JSON.stringify(posts).length / (1024 * 1024)).toFixed(3));

    return NextResponse.json({
      success: true,
      organization: org,
      users: safeUsers,
      memberships,
      storageUsageMb,
      apiUsage: org.apiUsageCount || 0,
      integrationStatus,
      activity
    });
  }

  const orgs = await db.collection("organizations").find({}).sort({ createdAt: -1 }).toArray();
  const enriched = await Promise.all(
    orgs.map(async (org) => {
      const [memberCount, accountCount, postCount] = await Promise.all([
        db.collection("organization_memberships").countDocuments({ organizationId: org.organizationId }),
        db.collection("accounts").countDocuments({ organizationId: org.organizationId }),
        db.collection("posts").countDocuments({ organizationId: org.organizationId })
      ]);
      return {
        ...org,
        memberCount,
        accountCount,
        postCount
      };
    })
  );

  return NextResponse.json({ success: true, organizations: enriched });
}

export async function POST(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
  if (auth.error) return auth.error;

  const { name, plan = "5-Day Trial", limits = {} } = await req.json();
  const cleanName = String(name || "").trim();
  if (!cleanName || cleanName.length < 2) {
    return NextResponse.json({ error: "Organization name must be at least 2 characters." }, { status: 400 });
  }

  const db = await getDb();
  const organizationId = `org_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();

  const orgDoc = {
    organizationId,
    name: cleanName,
    slug: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    ownerUserId: null,
    plan,
    status: "Active",
    limits: {
      maxUsers: Number(limits.maxUsers) || 10,
      maxSocialAccounts: Number(limits.maxSocialAccounts) || 25,
      maxMonthlyPosts: Number(limits.maxMonthlyPosts) || 1000,
      maxStorageMb: Number(limits.maxStorageMb) || 2048
    },
    apiUsageCount: 0,
    createdBy: auth.userId,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  await db.collection("organizations").insertOne(orgDoc);
  await db.collection("workspaces").insertOne({
    workspaceId: `ws_${organizationId.slice(4)}`,
    organizationId,
    name: "Default Workspace",
    createdAt: nowIso
  });

  await logSecurityEvent({
    type: "ORGANIZATION_CREATED",
    severity: "INFO",
    userId: auth.userId,
    email: auth.user.email,
    organizationId,
    ip: auth.ip,
    userAgent: auth.userAgent,
    message: `Organization "${cleanName}" (${organizationId}) created by ${auth.user.email}`
  });

  return NextResponse.json({ success: true, organization: orgDoc }, { status: 201 });
}

export async function PATCH(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
  if (auth.error) return auth.error;

  const body = await req.json();
  const { organizationId, action, name, plan, limits, confirmationPhrase } = body;

  if (!organizationId || !action) {
    return NextResponse.json({ error: "organizationId and action are required." }, { status: 400 });
  }

  // SECURITY RULE (Module 4 Page 3): Never allow an administrator to silently transfer ownership of customer data
  if (body.ownerUserId !== undefined || action === "transfer_ownership") {
    await logSecurityEvent({
      type: "BLOCKED_SILENT_OWNERSHIP_TRANSFER",
      severity: "CRITICAL",
      userId: auth.userId,
      email: auth.user.email,
      organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Blocked attempt by ${auth.user.email} to silently transfer ownership of organization ${organizationId}`
    });
    return NextResponse.json(
      { error: "Policy Violation: Administrators are strictly prohibited from silently transferring ownership of customer data." },
      { status: 403 }
    );
  }

  const db = await getDb();
  const org = await db.collection("organizations").findOne({ organizationId });
  if (!org) return NextResponse.json({ error: "Organization not found." }, { status: 404 });

  const nowIso = new Date().toISOString();
  if (org.deletionPending) return NextResponse.json({ error: "Client deletion is pending. Resume it from User Management." }, { status: 409 });

  if (action === "edit") {
    const updateFields = { updatedAt: nowIso };
    if (name) updateFields.name = String(name).trim();
    if (plan) updateFields.plan = String(plan).trim();
    if (limits && typeof limits === "object") {
      updateFields.limits = { ...(org.limits || {}), ...limits };
    }
    await db.collection("organizations").updateOne({ organizationId }, { $set: updateFields });
    const updated = await db.collection("organizations").findOne({ organizationId });
    return NextResponse.json({ success: true, organization: updated });
  }

  if (action === "suspend" || action === "reactivate") {
    const newStatus = action === "suspend" ? "Suspended" : "Active";
    await db.collection("organizations").updateOne(
      { organizationId },
      { $set: { status: newStatus, updatedAt: nowIso } }
    );

    if (newStatus === "Suspended") {
      const members = await db.collection("organization_memberships").find({ organizationId }).toArray();
      await Promise.all(members.map((m) => revokeAllUserSessions(m.userId)));
    }

    await logSecurityEvent({
      type: `ORGANIZATION_${newStatus.toUpperCase()}`,
      severity: newStatus === "Suspended" ? "HIGH" : "INFO",
      userId: auth.userId,
      email: auth.user.email,
      organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Organization "${org.name}" (${organizationId}) ${newStatus.toLowerCase()} by ${auth.user.email}`
    });

    return NextResponse.json({ success: true, status: newStatus });
  }

  if (action === "export_data") {
    const bundle = await exportOrganizationData(organizationId, org.ownerUserId);
    await logSecurityEvent({
      type: "ADMIN_AUTHORIZED_ORG_EXPORT",
      severity: "MEDIUM",
      userId: auth.userId,
      email: auth.user.email,
      organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Authorized data export initiated for organization "${org.name}" by ${auth.user.email}`
    });
    return NextResponse.json({ success: true, export: bundle });
  }

  if (action === "delete_organization") {
    if (confirmationPhrase !== `DELETE ${organizationId}`) {
      return NextResponse.json(
        { error: `Verified deletion requires confirmationPhrase: "DELETE ${organizationId}"` },
        { status: 400 }
      );
    }
    const result = await deleteOrganizationData(organizationId, {
      actorUserId: auth.userId,
      reason: `Verified Super Admin deletion by ${auth.user.email}`
    });
    return NextResponse.json({ success: true, result });
  }

  return NextResponse.json({ error: "Unsupported organization action." }, { status: 400 });
}
