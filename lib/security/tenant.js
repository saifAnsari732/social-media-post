import clientPromise from "@/lib/mongodb";
import { ROLES, normalizeRole } from "./rbac";
import { logSecurityEvent } from "./rateLimit";

/**
 * Postflyr Multi-Tenant Data Isolation Engine (Module 2)
 * - Every company/organization has its own `organizationId` and default `workspaceId`
 * - Tenant context is ALWAYS derived from authenticated user's DB membership (never trusted from client input)
 * - Strict tenant scoping and IDOR protection across all collections
 * - Cross-tenant access attempts are rejected (403) and logged to `security_events`
 * - Authorized customer self-service export & verified deletion workflows
 */

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function getOrganizationContext(userId, organizationId) {
  if (!userId || !organizationId) return null;
  const db = await getDb();
  const membership = await db.collection("organization_memberships").findOne({userId,organizationId,status:"Active"});
  if (!membership) return null;
  const [organization,workspace] = await Promise.all([
    db.collection("organizations").findOne({organizationId}),
    db.collection("workspaces").findOne({organizationId})
  ]);
  return organization && workspace ? {membership,organization,workspace} : null;
}

export async function ensureUserOrganization(user) {
  if (!user?.userId) return null;
  const db = await getDb();
  if (user.organizationId) {
    const primary = await getOrganizationContext(user.userId,user.organizationId);
    if (primary) return primary;
    const revoked = await db.collection("organization_memberships").findOne({userId:user.userId,organizationId:user.organizationId});
    if (revoked) return null;
  }

  // 1. Check existing membership
  let membership = await db.collection("organization_memberships").findOne({
    userId: user.userId, ...(user.organizationId ? {organizationId:user.organizationId} : {}),
    status: { $ne: "removed" }
  });

  if (membership) {
    const organization = await db.collection("organizations").findOne({
      organizationId: membership.organizationId
    });
    if (organization) {
      let workspace = await db.collection("workspaces").findOne({
        organizationId: organization.organizationId
      });
      if (!workspace) {
        workspace = {
          workspaceId: `ws_${organization.organizationId.slice(4)}`,
          organizationId: organization.organizationId,
          name: "Default Workspace",
          createdAt: new Date().toISOString()
        };
        await db.collection("workspaces").insertOne(workspace);
      }
      return { organization, workspace, membership };
    }
  }

  // 2. Provision a dedicated Organization & Workspace for this user
  const organizationId = user.organizationId || `org_${user.userId.replace(/^usr_/, "")}`;
  const workspaceId = `ws_${organizationId.replace(/^org_/, "")}`;
  const nowIso = new Date().toISOString();

  let organization = await db.collection("organizations").findOne({ organizationId });
  if (!organization) {
    organization = {
      organizationId,
      name: `${user.name || user.email?.split("@")[0] || "Company"} Workspace`,
      slug: organizationId.toLowerCase(),
      ownerUserId: user.userId,
      plan: user.plan || "5-Day Trial",
      status: "Active",
      limits: {
        maxUsers: 10,
        maxSocialAccounts: 25,
        maxMonthlyPosts: 1000,
        maxStorageMb: 2048
      },
      apiUsageCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await db.collection("organizations").insertOne(organization);
  }

  let workspace = await db.collection("workspaces").findOne({ organizationId });
  if (!workspace) {
    workspace = {
      workspaceId,
      organizationId,
      name: "Default Workspace",
      createdAt: nowIso
    };
    await db.collection("workspaces").insertOne(workspace);
  }

  const orgRole = normalizeRole(user.role) === ROLES.SUPER_ADMIN ? ROLES.ORG_OWNER : normalizeRole(user.role || ROLES.ORG_OWNER);
  membership = {
    membershipId: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    organizationId,
    workspaceId: workspace.workspaceId,
    userId: user.userId,
    role: orgRole,
    status: "Active",
    createdAt: nowIso,
    updatedAt: nowIso
  };
  await db.collection("organization_memberships").insertOne(membership);

  // Persist organizationId on user document if missing
  if (!user.organizationId) {
    await db.collection("users").updateOne(
      { userId: user.userId },
      { $set: { organizationId, workspaceId: workspace.workspaceId, updatedAt: nowIso } }
    );
  }

  return { organization, workspace, membership };
}

/**
 * Builds a strict tenant-scoped DB query filter.
 * Matches records belonging to the user's authorized organizationId (or legacy userId records before backfill).
 */
export function buildTenantFilter(authCtx, extraFilter = {}) {
  if (!authCtx?.userId || !authCtx?.organizationId) {
    throw new Error("Missing tenant context for database query.");
  }

  const tenantScope = {
    $or: [
      { organizationId: authCtx.organizationId },
      // Legacy records created before organizationId migration (only if owned by this exact userId & no other org)
      { userId: authCtx.userId, organizationId: { $exists: false } }
    ]
  };

  if (!extraFilter || Object.keys(extraFilter).length === 0) {
    return tenantScope;
  }

  return { $and: [tenantScope, extraFilter] };
}

/**
 * Verifies that a fetched resource belongs to the authenticated caller's organization.
 * Rejects & logs any cross-tenant IDOR attempt.
 */
export async function assertTenantOwnership(authCtx, resource, resourceType = "resource", reqMeta = {}) {
  if (!resource) return false;

  const resOrgId = resource.organizationId || null;
  const resUserId = resource.userId || resource.user || null;

  const belongsToOrg = resOrgId
    ? resOrgId === authCtx.organizationId
    : resUserId === authCtx.userId;

  if (!belongsToOrg) {
    await logSecurityEvent({
      type: "CROSS_TENANT_ACCESS_ATTEMPT",
      severity: "CRITICAL",
      userId: authCtx.userId,
      email: authCtx.user?.email || null,
      organizationId: authCtx.organizationId,
      ip: reqMeta.ip || "unknown",
      userAgent: reqMeta.userAgent || "unknown",
      message: `Blocked cross-tenant IDOR attempt on ${resourceType} (targetOrg=${resOrgId || "unknown"}, targetUser=${resUserId || "unknown"})`,
      details: {
        resourceType,
        resourceId: resource._id?.toString?.() || resource.id || null,
        targetOrganizationId: resOrgId,
        actorOrganizationId: authCtx.organizationId
      }
    });
    const err = new Error("Forbidden: Cross-tenant access denied.");
    err.statusCode = 403;
    throw err;
  }

  return true;
}

/**
 * Authorized Tenant Data Export (never exposes OAuth tokens or password hashes)
 */
export async function exportOrganizationData(organizationId, ownerUserId = null) {
  const db = await getDb();
  const org = await db.collection("organizations").findOne({ organizationId });
  if (!org) throw new Error("Organization not found.");

  const scopeFilter = ownerUserId
    ? { $or: [{ organizationId }, { userId: ownerUserId, organizationId: { $exists: false } }] }
    : { organizationId };

  const [memberships, accounts, posts, comments, conversations, rules, invoices] = await Promise.all([
    db.collection("organization_memberships").find({ organizationId }).toArray(),
    db.collection("accounts").find(scopeFilter).toArray(),
    db.collection("posts").find(scopeFilter).toArray(),
    db.collection("comments").find(scopeFilter).toArray(),
    db.collection("conversations").find(scopeFilter).toArray(),
    db.collection("rules").find(scopeFilter).toArray(),
    db.collection("billing_history").find(scopeFilter).toArray()
  ]);

  const memberIds = memberships.map((m) => m.userId);
  const users = memberIds.length
    ? await db.collection("users").find({ userId: { $in: memberIds } }).toArray()
    : [];

  // Strictly sanitize exported users & social accounts (ZERO secrets/tokens/hashes)
  const safeUsers = users.map(({ passwordHash, totpSecretEncrypted, totpBackupCodes, ...u }) => u);
  const safeAccounts = accounts.map(({ accessToken, refreshToken, pageAccessToken, shortToken, raw, ...a }) => a);

  return {
    exportedAt: new Date().toISOString(),
    organization: org,
    summary: {
      users: safeUsers.length,
      socialAccounts: safeAccounts.length,
      posts: posts.length,
      comments: comments.length,
      conversations: conversations.length,
      automationRules: rules.length,
      invoices: invoices.length
    },
    data: {
      users: safeUsers,
      memberships,
      socialAccounts: safeAccounts,
      posts,
      comments,
      conversations,
      automationRules: rules,
      invoices
    }
  };
}

/**
 * Verified Tenant Data Deletion Workflow
 */
export async function deleteOrganizationData(organizationId, { actorUserId, reason = "Authorized deletion" } = {}) {
  const db = await getDb();
  const org = await db.collection("organizations").findOne({ organizationId });
  if (!org) throw new Error("Organization not found.");

  const memberships = await db.collection("organization_memberships").find({ organizationId }).toArray();
  const memberIds = memberships.map((m) => m.userId);
  const scopeFilter = memberIds.length
    ? { $or: [{ organizationId }, { userId: { $in: memberIds } }] }
    : { organizationId };

  const [accRes, postRes, cmtRes, convRes, ruleRes, wsRes, memRes, sessRes, rtRes, roleRes] = await Promise.all([
    db.collection("accounts").deleteMany(scopeFilter),
    db.collection("posts").deleteMany(scopeFilter),
    db.collection("comments").deleteMany(scopeFilter),
    db.collection("conversations").deleteMany(scopeFilter),
    db.collection("rules").deleteMany(scopeFilter),
    db.collection("workspaces").deleteMany({ organizationId }),
    db.collection("organization_memberships").deleteMany({ organizationId }),
    memberIds.length ? db.collection("sessions").deleteMany({ userId: { $in: memberIds } }) : { deletedCount: 0 },
    memberIds.length ? db.collection("refresh_tokens").deleteMany({ userId: { $in: memberIds } }) : { deletedCount: 0 },
    db.collection("custom_roles").deleteMany({ organizationId })
  ]);

  await db.collection("organizations").deleteOne({ organizationId });

  await logSecurityEvent({
    type: "ORGANIZATION_DELETED",
    severity: "HIGH",
    userId: actorUserId || null,
    organizationId,
    message: `Organization ${org.name} (${organizationId}) permanently deleted. Reason: ${reason}`,
    details: {
      deletedCounts: {
        accounts: accRes.deletedCount || 0,
        posts: postRes.deletedCount || 0,
        comments: cmtRes.deletedCount || 0,
        conversations: convRes.deletedCount || 0,
        rules: ruleRes.deletedCount || 0,
        workspaces: wsRes.deletedCount || 0,
        memberships: memRes.deletedCount || 0,
        sessions: sessRes.deletedCount || 0
      }
    }
  });

  return {
    deleted: true,
    organizationId,
    deletedCounts: {
      accounts: accRes.deletedCount || 0,
      posts: postRes.deletedCount || 0,
      comments: cmtRes.deletedCount || 0,
      conversations: convRes.deletedCount || 0,
      rules: ruleRes.deletedCount || 0
    }
  };
}
