import { organizationScope } from "./organizationScope.mjs";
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
  const membership = await db.collection("organization_memberships").findOne({userId,organizationId,status:/^active$/i});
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

  const scopeFilter = await organizationScope(db, ownerUserId, organizationId);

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
    metaLeadPages,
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
    gmbQuestionsCache,
    gmbActionLinksCache,
    workspaceTemplates,
    onboardingProgress,
    businessProfiles,
    leadAutomationRules,
    marketingControls,
    marketingCampaignPlans,
    workspaceNotifications,
    mediaAssets,
    settings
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
    db.collection("meta_lead_page_links").find({ organizationId }, {
      projection: { _id: 0, pageId: 1, pageName: 1, state: 1, updatedAt: 1 }
    }).toArray(),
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
    db.collection("gmb_questions_cache").find({ organizationId }).toArray(),
    db.collection("gmb_action_links_cache").find({ organizationId }).toArray(),
    db.collection("workspace_templates").find({ organizationId }).toArray(),
    db.collection("onboarding_progress").find({ organizationId }).toArray(),
    db.collection("business_profiles").find({ organizationId }).toArray(),
    db.collection("lead_automation_rules").find({ organizationId }).toArray(),
    db.collection("marketing_controls").find({ organizationId }).toArray(),
    db.collection("marketing_campaign_plans").find({ organizationId }).toArray(),
    db.collection("workspace_notifications").find({ organizationId }).toArray(),
    db.collection("media_assets").find({ organizationId }).toArray(),
    db.collection("settings").find(scopeFilter).toArray()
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
  const safeSettings = settings.map(({ geminiApiKey, apiKey, key, secret, ...s }) => s);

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
      metaLeadPages: metaLeadPages.length,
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
      gmbQuestionsCache: gmbQuestionsCache.length,
      gmbActionLinksCache: gmbActionLinksCache.length,
      workspaceTemplates: workspaceTemplates.length,
      onboardingProgress: onboardingProgress.length,
      businessProfiles: businessProfiles.length,
      leadAutomationRules: leadAutomationRules.length,
      marketingControls: marketingControls.length,
      marketingCampaignPlans: marketingCampaignPlans.length,
      workspaceNotifications: workspaceNotifications.length,
      mediaAssets: mediaAssets.length,
      settings: safeSettings.length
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
      metaLeadPages,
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
      gmbQuestionsCache,
      gmbActionLinksCache,
      workspaceTemplates,
      onboardingProgress,
      businessProfiles,
      leadAutomationRules,
      marketingControls,
      marketingCampaignPlans,
      workspaceNotifications,
      mediaAssets,
      settings: safeSettings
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
  // Only the primary workspace owns a user's legacy, unscoped documents.
  const members = await db.collection("users").find({ userId: { $in: memberIds } },
    { projection: { userId: 1, organizationId: 1 } }).toArray();
  const primaryIds = members.filter(u => (u.organizationId || `org_${u.userId.replace(/^usr_/, "")}`) === organizationId)
    .map(u => u.userId);
  const scopeFilter = primaryIds.length
    ? { $or: [{ organizationId }, { userId: { $in: primaryIds }, organizationId: { $exists: false } }] }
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

  // Keep the operation and its audit label together. Position-based counters
  // silently misreport later collections whenever a new cleanup is inserted.
  const deletes = {
    accounts: ["accounts", scopeFilter], posts: ["posts", scopeFilter],
    comments: ["comments", scopeFilter], conversations: ["conversations", scopeFilter], rules: ["rules", scopeFilter],
    socialAccounts: ["social_accounts", { tenant: organizationId }],
    socialPosts: ["social_posts", { tenant: organizationId }],
    socialComments: ["social_comments", { tenant: organizationId }],
    socialConversations: ["social_conversations", { tenant: organizationId }],
    socialMessages: ["social_messages", { tenant: organizationId }],
    socialNotifications: ["social_notifications", { tenant: organizationId }],
    socialJobs: ["social_jobs", { tenant: organizationId }],
    socialAudit: ["social_audit", { tenant: organizationId }],
    crmLeads: ["crm_leads"], googleAdsLeads: ["google_ads_leads"], metaAdsLeads: ["meta_ads_leads"],
    metaLeadPages: ["meta_lead_page_links"], metaLeadAds: ["meta_lead_ad_creations"], webhookLogs: ["webhook_logs"],
    adAccounts: ["ad_accounts", scopeFilter], adCampaigns: ["ad_campaigns", scopeFilter],
    contentSafetyReports: ["content_safety_reports"], contentSafetyBrands: ["content_safety_brands"],
    contentSafetyJobs: ["content_safety_jobs"], contentSafetyCredits: ["content_safety_credits"],
    workspaceAiSettings: ["workspace_ai_settings"], workspaceAiUsage: ["workspace_ai_usage"],
    aiProviderAudit: ["ai_provider_audit"],
    aiExecutionAudit: ["ai_execution_audit"], aiProviderErrors: ["ai_provider_errors"],
    googleAdsConnections: ["google_ads_connections"], adLeadSchedules: ["ad_lead_schedules"],
    marketingRuns: ["marketing_runs"], marketingControls: ["marketing_controls"],
    marketingCampaignPlans: ["marketing_campaign_plans"], marketingCreditUsage: ["marketing_credit_usage"],
    marketingDailyJobs: ["marketing_daily_jobs"],
    workspaceNotifications: ["workspace_notifications"], leadAutomationRules: ["lead_automation_rules"],
    mediaAssets: ["media_assets"], mediaHidden: ["media_hidden"],
    workspaceInvites: ["workspace_invites"], settings: ["settings", scopeFilter],
    gmbLocations: ["gmb_locations"], gmbReviews: ["gmb_reviews"],
    gmbPosts: ["gmb_posts"], gmbPerformance: ["gmb_performance"], gmbJobs: ["gmb_sync_jobs"],
    gmbAuditLogs: ["gmb_audit_logs"], gmbSettings: ["gmb_settings"], gmbIdempotency: ["gmb_idempotency"],
    gmbQuestionsCache: ["gmb_questions_cache"], gmbActionLinksCache: ["gmb_action_links_cache"],
    onboardingProgress: ["onboarding_progress"], businessProfiles: ["business_profiles"],
    workspaces: ["workspaces"], memberships: ["organization_memberships"],
    sessions: ["sessions", { userId: { $in: soleOrgMemberIds } }],
    refreshTokens: ["refresh_tokens", { userId: { $in: soleOrgMemberIds } }],
    customRoles: ["custom_roles"], workspaceTemplates: ["workspace_templates"]
  };
  const deletedCounts = Object.fromEntries(await Promise.all(
    Object.entries(deletes).map(async ([name, [collection, filter = { organizationId }]]) => {
      const result = await db.collection(collection).deleteMany(filter);
      return [name, result.deletedCount];
    })
  ));

  await db.collection("organizations").deleteOne({ organizationId });
  await logSecurityEvent({
    type: "ORGANIZATION_DELETED",
    severity: "HIGH",
    userId: actorUserId || null,
    organizationId,
    message: `Organization ${org.name} (${organizationId}) permanently deleted. Reason: ${reason}`,
    details: { deletedCounts }
  });
  return { deleted: true, organizationId, deletedCounts };
}
