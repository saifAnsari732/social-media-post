import clientPromise from "@/lib/mongodb";
import { ROLES, normalizeRole } from "./rbac";
import { logSecurityEvent } from "./rateLimit";
import { sanitizeUser } from "./userSanitizer.mjs";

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

  const [
    memberships,
    accounts,
    posts,
    comments,
    conversations,
    rules,
    invoices,
    socialAccounts,
    socialPosts,
    socialComments,
    socialConversations,
    socialMessages,
    socialNotifications,
    crmLeads,
    googleAdsLeads,
    metaAdsLeads,
    adAccounts,
    adCampaigns,
    contentSafetyReports,
    contentSafetyBrands,
    workspaceAiSettings,
    aiProviderAudit,
    googleAdsConnections,
    adLeadSchedules,
    marketingRuns,
    gmbLocations,
    gmbReviews,
    gmbPosts,
    gmbPerformance,
    gmbAuditLogs,
    gmbSettings,
    workspaceTemplates,
    onboardingProgress,
    businessProfiles
  ] = await Promise.all([
    db.collection("organization_memberships").find({ organizationId }).toArray(),
    db.collection("accounts").find(scopeFilter).toArray(),
    db.collection("posts").find(scopeFilter).toArray(),
    db.collection("comments").find(scopeFilter).toArray(),
    db.collection("conversations").find(scopeFilter).toArray(),
    db.collection("rules").find(scopeFilter).toArray(),
    db.collection("billing_history").find(scopeFilter).toArray(),
    db.collection("social_accounts").find({ tenant: organizationId }).toArray(),
    db.collection("social_posts").find({ tenant: organizationId }).toArray(),
    db.collection("social_comments").find({ tenant: organizationId }).toArray(),
    db.collection("social_conversations").find({ tenant: organizationId }).toArray(),
    db.collection("social_messages").find({ tenant: organizationId }).toArray(),
    db.collection("social_notifications").find({ tenant: organizationId }).toArray(),
    db.collection("crm_leads").find({ organizationId }).toArray(),
    db.collection("google_ads_leads").find({ organizationId }).toArray(),
    db.collection("meta_ads_leads").find({ organizationId }).toArray(),
    db.collection("ad_accounts").find(scopeFilter).toArray(),
    db.collection("ad_campaigns").find(scopeFilter).toArray(),
    db.collection("content_safety_reports").find({ organizationId }).toArray(),
    db.collection("content_safety_brands").find({ organizationId }).toArray(),
    db.collection("workspace_ai_settings").find({ organizationId }).toArray(),
    db.collection("ai_provider_audit").find({ organizationId }).toArray(),
    db.collection("google_ads_connections").find({ organizationId }).toArray(),
    db.collection("ad_lead_schedules").find({ organizationId }).toArray(),
    db.collection("marketing_runs").find({ organizationId }).toArray(),
    db.collection("gmb_locations").find({ organizationId }).toArray(),
    db.collection("gmb_reviews").find({ organizationId }).toArray(),
    db.collection("gmb_posts").find({ organizationId }).toArray(),
    db.collection("gmb_performance").find({ organizationId }).toArray(),
    db.collection("gmb_audit_logs").find({ organizationId }).toArray(),
    db.collection("gmb_settings").find({ organizationId }).toArray(),
    db.collection("workspace_templates").find({ organizationId }).toArray(),
    db.collection("onboarding_progress").find({ organizationId }).toArray(),
    db.collection("business_profiles").find({ organizationId }).toArray()
  ]);

  const memberIds = memberships.map((m) => m.userId);
  const users = memberIds.length
    ? await db.collection("users").find({ userId: { $in: memberIds } }).toArray()
    : [];

  // Strictly sanitize exported users & social accounts (ZERO secrets/tokens/hashes)
  const safeUsers = users.map(sanitizeUser);
  const safeAccounts = accounts.map(({ accessToken, refreshToken, pageAccessToken, shortToken, raw, ...a }) => a);
  const safeSocialAccounts = socialAccounts.map(({ token, ...a }) => a);
  const safeAdAccounts = adAccounts.map(({ accessToken, refreshToken, raw, ...a }) => a);
  const safeCrmLeads = crmLeads.map(({ details, notes, ...l }) => l);
  const safeGoogleAdsLeads = googleAdsLeads.map(({ payload, ...l }) => l);
  const safeMetaAdsLeads = metaAdsLeads.map(({ payload, ...l }) => l);
  const safeWorkspaceAiSettings = workspaceAiSettings.map(({ providers, apiKey, key, secret, ...s }) => ({
    ...s,
    providers: providers && typeof providers === "object"
      ? Object.fromEntries(
          Object.entries(providers).map(([p, entry]) => {
            if (!entry || typeof entry !== "object") return [p, entry];
            const { key: providerKey, apiKey: providerApiKey, secret: providerSecret, ...rest } = entry;
            return [p, { ...rest, hasKey: Boolean(providerKey || providerApiKey) }];
          })
        )
      : {}
  }));
  const safeGoogleAdsConnections = googleAdsConnections.map(({ refreshToken, accessToken, secret, raw, ...c }) => c);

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
      invoices: invoices.length,
      metaWorkspaceAccounts: safeSocialAccounts.length,
      metaWorkspacePosts: socialPosts.length,
      metaWorkspaceComments: socialComments.length,
      metaWorkspaceConversations: socialConversations.length,
      metaWorkspaceMessages: socialMessages.length,
      metaWorkspaceNotifications: socialNotifications.length,
      crmLeads: safeCrmLeads.length,
      googleAdsLeads: safeGoogleAdsLeads.length,
      metaAdsLeads: safeMetaAdsLeads.length,
      adAccounts: safeAdAccounts.length,
      adCampaigns: adCampaigns.length,
      contentSafetyReports: contentSafetyReports.length,
      contentSafetyBrands: contentSafetyBrands.length,
      workspaceAiSettings: safeWorkspaceAiSettings.length,
      aiProviderAudit: aiProviderAudit.length,
      googleAdsConnections: safeGoogleAdsConnections.length,
      adLeadSchedules: adLeadSchedules.length,
      marketingRuns: marketingRuns.length,
      gmbLocations: gmbLocations.length,
      gmbReviews: gmbReviews.length,
      gmbPosts: gmbPosts.length,
      gmbPerformance: gmbPerformance.length,
      gmbAuditLogs: gmbAuditLogs.length,
      gmbSettings: gmbSettings.length,
      workspaceTemplates: workspaceTemplates.length,
      onboardingProgress: onboardingProgress.length,
      businessProfiles: businessProfiles.length
    },
    data: {
      users: safeUsers,
      memberships,
      socialAccounts: safeAccounts,
      posts,
      comments,
      conversations,
      automationRules: rules,
      invoices,
      metaWorkspaceAccounts: safeSocialAccounts,
      metaWorkspacePosts: socialPosts,
      metaWorkspaceComments: socialComments,
      metaWorkspaceConversations: socialConversations,
      metaWorkspaceMessages: socialMessages,
      metaWorkspaceNotifications: socialNotifications,
      crmLeads: safeCrmLeads,
      googleAdsLeads: safeGoogleAdsLeads,
      metaAdsLeads: safeMetaAdsLeads,
      adAccounts: safeAdAccounts,
      adCampaigns,
      contentSafetyReports,
      contentSafetyBrands,
      workspaceAiSettings: safeWorkspaceAiSettings,
      aiProviderAudit,
      googleAdsConnections: safeGoogleAdsConnections,
      adLeadSchedules,
      marketingRuns,
      gmbLocations,
      gmbReviews,
      gmbPosts,
      gmbPerformance,
      gmbAuditLogs,
      gmbSettings,
      workspaceTemplates,
      onboardingProgress,
      businessProfiles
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
  // Only delete legacy records without organizationId so multi-org users do not lose data from other orgs.
  const scopeFilter = memberIds.length
    ? { $or: [{ organizationId }, { userId: { $in: memberIds }, organizationId: { $exists: false } }] }
    : { organizationId };

  // Only revoke sessions/refresh tokens for users who do not belong to any other organization.
  const otherMemberships = memberIds.length
    ? await db.collection("organization_memberships").find({
        userId: { $in: memberIds },
        organizationId: { $ne: organizationId },
        status: { $ne: "removed" }
      }).toArray()
    : [];
  const multiOrgUserIds = new Set(otherMemberships.map((m) => m.userId));
  const soleOrgMemberIds = memberIds.filter((uid) => !multiOrgUserIds.has(uid));

  const [
    accRes,
    postRes,
    cmtRes,
    convRes,
    ruleRes,
    socialAccRes,
    socialPostRes,
    socialCmtRes,
    socialConvRes,
    socialMsgRes,
    socialNotifRes,
    socialJobRes,
    socialAuditRes,
    crmRes,
    gAdsLeadRes,
    mAdsLeadRes,
    adAccRes,
    adCamRes,
    safetyReportRes,
    safetyBrandRes,
    aiSettingsRes,
    aiAuditRes,
    gAdsConnRes,
    adLeadSchedRes,
    mktRunRes,
    gmbLocRes,
    gmbRevRes,
    gmbPostRes,
    gmbPerfRes,
    gmbJobRes,
    gmbAudRes,
    gmbSetRes,
    gmbIdemRes,
    wsRes,
    memRes,
    sessRes,
    rtRes,
    roleRes,
    templateRes
  ] = await Promise.all([
    db.collection("accounts").deleteMany(scopeFilter),
    db.collection("posts").deleteMany(scopeFilter),
    db.collection("comments").deleteMany(scopeFilter),
    db.collection("conversations").deleteMany(scopeFilter),
    db.collection("rules").deleteMany(scopeFilter),
    db.collection("social_accounts").deleteMany({ tenant: organizationId }),
    db.collection("social_posts").deleteMany({ tenant: organizationId }),
    db.collection("social_comments").deleteMany({ tenant: organizationId }),
    db.collection("social_conversations").deleteMany({ tenant: organizationId }),
    db.collection("social_messages").deleteMany({ tenant: organizationId }),
    db.collection("social_notifications").deleteMany({ tenant: organizationId }),
    db.collection("social_jobs").deleteMany({ tenant: organizationId }),
    db.collection("social_audit").deleteMany({ tenant: organizationId }),
    db.collection("crm_leads").deleteMany({ organizationId }),
    db.collection("google_ads_leads").deleteMany({ organizationId }),
    db.collection("meta_ads_leads").deleteMany({ organizationId }),
    db.collection("ad_accounts").deleteMany(scopeFilter),
    db.collection("ad_campaigns").deleteMany(scopeFilter),
    db.collection("content_safety_reports").deleteMany({ organizationId }),
    db.collection("content_safety_brands").deleteMany({ organizationId }),
    db.collection("workspace_ai_settings").deleteMany({ organizationId }),
    db.collection("ai_provider_audit").deleteMany({ organizationId }),
    db.collection("google_ads_connections").deleteMany({ organizationId }),
    db.collection("ad_lead_schedules").deleteMany({ organizationId }),
    db.collection("marketing_runs").deleteMany({ organizationId }),
    db.collection("gmb_locations").deleteMany({ organizationId }),
    db.collection("gmb_reviews").deleteMany({ organizationId }),
    db.collection("gmb_posts").deleteMany({ organizationId }),
    db.collection("gmb_performance").deleteMany({ organizationId }),
    db.collection("gmb_sync_jobs").deleteMany({ organizationId }),
    db.collection("gmb_audit_logs").deleteMany({ organizationId }),
    db.collection("gmb_settings").deleteMany({ organizationId }),
    db.collection("gmb_idempotency").deleteMany({ organizationId }),
    db.collection("onboarding_progress").deleteMany({ organizationId }),
    db.collection("business_profiles").deleteMany({ organizationId }),
    db.collection("workspaces").deleteMany({ organizationId }),
    db.collection("organization_memberships").deleteMany({ organizationId }),
    soleOrgMemberIds.length ? db.collection("sessions").deleteMany({ userId: { $in: soleOrgMemberIds } }) : { deletedCount: 0 },
    soleOrgMemberIds.length ? db.collection("refresh_tokens").deleteMany({ userId: { $in: soleOrgMemberIds } }) : { deletedCount: 0 },
    db.collection("custom_roles").deleteMany({ organizationId }),
    db.collection("workspace_templates").deleteMany({ organizationId })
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
        socialAccounts: socialAccRes.deletedCount || 0,
        socialPosts: socialPostRes.deletedCount || 0,
        socialComments: socialCmtRes.deletedCount || 0,
        socialConversations: socialConvRes.deletedCount || 0,
        socialMessages: socialMsgRes.deletedCount || 0,
        socialNotifications: socialNotifRes.deletedCount || 0,
        socialJobs: socialJobRes.deletedCount || 0,
        socialAudit: socialAuditRes.deletedCount || 0,
        crmLeads: crmRes.deletedCount || 0,
        googleAdsLeads: gAdsLeadRes.deletedCount || 0,
        metaAdsLeads: mAdsLeadRes.deletedCount || 0,
        adAccounts: adAccRes.deletedCount || 0,
        adCampaigns: adCamRes.deletedCount || 0,
        contentSafetyReports: safetyReportRes.deletedCount || 0,
        contentSafetyBrands: safetyBrandRes.deletedCount || 0,
        workspaceAiSettings: aiSettingsRes.deletedCount || 0,
        aiProviderAudit: aiAuditRes.deletedCount || 0,
        googleAdsConnections: gAdsConnRes.deletedCount || 0,
        adLeadSchedules: adLeadSchedRes.deletedCount || 0,
        marketingRuns: mktRunRes.deletedCount || 0,
        workspaceTemplates: templateRes.deletedCount || 0,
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
      rules: ruleRes.deletedCount || 0,
      socialAccounts: socialAccRes.deletedCount || 0,
      socialPosts: socialPostRes.deletedCount || 0,
      socialComments: socialCmtRes.deletedCount || 0,
      socialConversations: socialConvRes.deletedCount || 0,
      socialMessages: socialMsgRes.deletedCount || 0,
      crmLeads: crmRes.deletedCount || 0,
      googleAdsLeads: gAdsLeadRes.deletedCount || 0,
      metaAdsLeads: mAdsLeadRes.deletedCount || 0,
      adAccounts: adAccRes.deletedCount || 0,
      adCampaigns: adCamRes.deletedCount || 0,
      contentSafetyReports: safetyReportRes.deletedCount || 0,
      contentSafetyBrands: safetyBrandRes.deletedCount || 0,
      workspaceAiSettings: aiSettingsRes.deletedCount || 0,
      aiProviderAudit: aiAuditRes.deletedCount || 0,
      googleAdsConnections: gAdsConnRes.deletedCount || 0,
      adLeadSchedules: adLeadSchedRes.deletedCount || 0,
      marketingRuns: mktRunRes.deletedCount || 0
    }
  };
}
