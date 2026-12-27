import crypto from "node:crypto";
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import {
  ALLOWED_PLACE_ACTION_TYPES,
  authorizedBusinessCall,
  buildLocalSeoScorecard,
  createBusinessLocation,
  createLocalPost,
  createLocationMedia,
  createLocationQuestion,
  createPlaceActionLink,
  deleteLocalPost,
  deleteLocationMedia,
  deleteLocationQuestion,
  deletePlaceActionLink,
  deleteQuestionAnswer,
  deleteReviewReply,
  deriveLocationStatus,
  fetchLocationPerformance,
  fetchSearchKeywords,
  fetchVerificationOptions,
  GBP_API_ENDPOINTS,
  GBP_OAUTH_SCOPE,
  GBP_OFFICIAL_MANAGE_URL,
  GBP_OFFICIAL_SETUP_URL,
  getBusinessLocation,
  getGoogleUpdatedLocation,
  getLocationAttributes,
  getNotificationSetting,
  getVoiceOfMerchantState,
  listBusinessCategories,
  listCategoryAttributes,
  listLocalPosts,
  listLocationMedia,
  listLocationQuestions,
  listLocationReviews,
  listLocationVerifications,
  listPlaceActionLinks,
  normalizeLocationResource,
  patchBusinessLocation,
  patchLocalPost,
  replyToReview,
  searchGoogleLocations,
  startLocationVerification,
  completeLocationVerification,
  updateLocationAttributes,
  updateNotificationSetting,
  upsertQuestionAnswer,
  validateBusinessProfilePayload,
  validateLocalPostPayload
} from "@/lib/googleBusiness.mjs";
import {
  analyzeReviewTopics,
  claimIdempotencyKey,
  enqueueGmbSyncJob,
  finishIdempotencyKey,
  getTenantGmbAccounts,
  isSensitiveReview,
  recordGmbAuditLog,
  refreshGoogleAccountToken,
  resolveAuthorizedGmbLocation,
  resolveTenantOrgId,
  retryDeadGmbJob,
  sanitizeGmbAccountForClient,
  starRatingToNumber,
  syncGmbAccount
} from "@/lib/gmbSync.mjs";
import { runGmbAssistant } from "@/lib/gmb-agent/agent";
import {
  buildBusinessConsistencyReport,
  buildLocationProfileCompleteness,
  GMB_TOOL_REGISTRY
} from "@/lib/gmb-agent/tools";
import { resolveWorkspaceAI } from "@/lib/ai/workspace";
import { futureDate } from "@/lib/scheduledPublishing.mjs";
import { bindGmbLocations } from "@/lib/gmbPostTargets.mjs";
import { approvedMediaUrl } from "@/lib/contentSafety.mjs";
import { serverCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

function normalizeLocationKey(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    return normalizeLocationResource(value);
  } catch {
    return value;
  }
}

const json = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const WRITE_ACTION_PERMISSIONS = {
  sync_workspace: PERMISSIONS.MANAGE_INTEGRATIONS,
  retry_sync_job: PERMISSIONS.MANAGE_INTEGRATIONS,
  create_business_location: PERMISSIONS.CREATE,
  start_verification: PERMISSIONS.UPDATE,
  complete_verification: PERMISSIONS.UPDATE,
  update_business_profile: PERMISSIONS.UPDATE,
  update_location_attributes: PERMISSIONS.UPDATE,
  upload_media: PERMISSIONS.CREATE,
  delete_media: PERMISSIONS.DELETE,
  create_post: PERMISSIONS.PUBLISH,
  update_post: PERMISSIONS.UPDATE,
  delete_post: PERMISSIONS.DELETE,
  publish_review_reply: PERMISSIONS.PUBLISH,
  delete_review_reply: PERMISSIONS.DELETE,
  create_question: PERMISSIONS.CREATE,
  upsert_question_answer: PERMISSIONS.PUBLISH,
  delete_question_answer: PERMISSIONS.DELETE,
  delete_question: PERMISSIONS.DELETE,
  create_place_action_link: PERMISSIONS.CREATE,
  delete_place_action_link: PERMISSIONS.DELETE,
  bulk_create_posts: PERMISSIONS.PUBLISH,
  update_settings: PERMISSIONS.MANAGE_INTEGRATIONS,
  update_notification_setting: PERMISSIONS.MANAGE_INTEGRATIONS
};

function isValidOrigin(req) {
  const reqOrigin = req.headers.get("origin");
  if (!reqOrigin) return true;
  const allowed = new Set();
  for (const raw of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_BASE_URL, req.url]) {
    if (!raw) continue;
    try { allowed.add(new URL(raw).origin); } catch {}
  }
  return allowed.has(reqOrigin);
}

async function resolveAccountForOrg(db, auth, accountDbId = null) {
  const accounts = await getTenantGmbAccounts(db, auth);
  if (!accounts.length) {
    throw Object.assign(new Error("Connect a Google Business Profile account first."), {
      status: 409,
      code: "not_connected"
    });
  }
  if (accountDbId) {
    const found = accounts.find((a) => String(a._id) === String(accountDbId));
    if (!found) {
      throw Object.assign(new Error("Requested Google account was not found in this workspace."), {
        status: 404,
        code: "not_found"
      });
    }
    return found;
  }
  return accounts[0];
}

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;

  const db = (await clientPromise).db("postfly");
  const organizationId = resolveTenantOrgId(auth);

  const [
    rawAccounts,
    locations,
    reviews,
    posts,
    performanceDocs,
    syncJobs,
    auditLogs,
    settingsDoc,
    aiConfig
  ] = await Promise.all([
    getTenantGmbAccounts(db, auth),
    db.collection("gmb_locations").find({ organizationId, stale: { $ne: true } }).sort({ verified: -1, title: 1 }).toArray(),
    db.collection("gmb_reviews").find({ organizationId }).sort({ updateTime: -1 }).limit(100).toArray(),
    db.collection("gmb_posts").find({ organizationId }).sort({ createTime: -1 }).limit(50).toArray(),
    db.collection("gmb_performance").find({ organizationId, periodKey: "last_30d" }).toArray(),
    db.collection("gmb_sync_jobs").find({ organizationId }).sort({ createdAt: -1 }).limit(30).toArray(),
    db.collection("gmb_audit_logs").find({ organizationId }).sort({ createdAt: -1 }).limit(50).toArray(),
    db.collection("gmb_settings").findOne({ organizationId }),
    resolveWorkspaceAI(db, organizationId, "gmb", { accountUsage: false }).catch(() => null)
  ]);

  const countByAccount = new Map();
  for (const l of locations) {
    const ids = new Set([
      ...(l.accountDbId ? [String(l.accountDbId)] : []),
      ...(Array.isArray(l.accountDbIds) ? l.accountDbIds.map(String) : [])
    ]);
    for (const key of ids) {
      countByAccount.set(key, (countByAccount.get(key) || 0) + 1);
    }
  }
  const accounts = rawAccounts.map((a) => sanitizeGmbAccountForClient(a, countByAccount.get(String(a._id)) || 0));
  const reviewSummary = analyzeReviewTopics(reviews);

  const verifiedCount = locations.filter((l) => l.verified).length;
  const verificationNeededCount = locations.filter((l) =>
    ["verification_required", "verification_pending", "created"].includes(l.status)
  ).length;
  const pendingReviewCount = locations.filter((l) => l.status === "pending_review" || l.metadata?.hasPendingEdits).length;

  const aggregatePerf = performanceDocs.reduce(
    (acc, doc) => {
      const t = doc.totals || {};
      acc.totalImpressions += Number(t.TOTAL_IMPRESSIONS || 0);
      acc.searchImpressions += Number(t.SEARCH_IMPRESSIONS || 0);
      acc.mapsImpressions += Number(t.MAPS_IMPRESSIONS || 0);
      acc.websiteClicks += Number(t.WEBSITE_CLICKS || 0);
      acc.callClicks += Number(t.CALL_CLICKS || 0);
      acc.directionRequests += Number(t.BUSINESS_DIRECTION_REQUESTS || 0);
      return acc;
    },
    { totalImpressions: 0, searchImpressions: 0, mapsImpressions: 0, websiteClicks: 0, callClicks: 0, directionRequests: 0 }
  );

  return json({
    overview: {
      connectedAccounts: accounts.length,
      totalLocations: locations.length,
      verifiedLocations: verifiedCount,
      verificationNeeded: verificationNeededCount,
      pendingReview: pendingReviewCount,
      totalReviews: reviewSummary.totalReviews,
      unansweredReviews: reviewSummary.unansweredCount,
      flaggedReviews: reviewSummary.flaggedCount,
      averageRating: reviewSummary.averageRating,
      totalPosts: posts.length,
      performance30d: performanceDocs.length ? aggregatePerf : null,
      performanceLocationsReporting: performanceDocs.length
    },
    accounts,
    locations: locations.map((loc) => ({
      ...loc,
      _id: undefined,
      completenessScore: buildLocationProfileCompleteness(loc).score
    })),
    reviewSummary,
    recentPosts: posts.slice(0, 12).map(({ _id, ...p }) => p),
    syncJobs: syncJobs.map(({ _id, lease, ...j }) => j),
    auditLogs: auditLogs.map(({ _id, ...a }) => a),
    settings: settingsDoc
      ? {
          notifyOnNewReviews: settingsDoc.notifyOnNewReviews !== false,
          autoSyncEnabled: settingsDoc.autoSyncEnabled !== false,
          defaultLanguageCode: settingsDoc.defaultLanguageCode || "en",
          defaultRegionCode: settingsDoc.defaultRegionCode || "US",
          pubsubTopic: settingsDoc.pubsubTopic || "",
          updatedAt: settingsDoc.updatedAt || null
        }
      : {
          notifyOnNewReviews: true,
          autoSyncEnabled: true,
          defaultLanguageCode: "en",
          defaultRegionCode: "US",
          pubsubTopic: ""
        },
    aiProvider: aiConfig
      ? { mode: aiConfig.mode, provider: aiConfig.provider, model: aiConfig.model, configured: Boolean(aiConfig.key) }
      : { mode: "deterministic", provider: "built-in", model: "rule-based", configured: false },
    apiMetadata: {
      oauthScope: GBP_OAUTH_SCOPE,
      officialSetupUrl: GBP_OFFICIAL_SETUP_URL,
      officialManageUrl: GBP_OFFICIAL_MANAGE_URL,
      endpoints: GBP_API_ENDPOINTS,
      tools: GMB_TOOL_REGISTRY
    }
  });
}

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Invalid JSON request body." }, 400);

  const action = String(body.action || body.tool || "").trim();
  const params = body.params && typeof body.params === "object" ? body.params : body;
  if (!action) return json({ error: "action is required." }, 400);

  const requiredPerm = WRITE_ACTION_PERMISSIONS[action];
  if (requiredPerm) {
    if (!isValidOrigin(req)) return json({ error: "Invalid request origin." }, 403);
    if (!await hasPermission(auth, requiredPerm)) {
      return json({ error: `Forbidden: Missing required permission (${requiredPerm}) for action "${action}".` }, 403);
    }
  }

  const db = (await clientPromise).db("postfly");
  const organizationId = resolveTenantOrgId(auth);
  const refreshFn = (acc) => refreshGoogleAccountToken(acc, { db });

  try {
    switch (action) {
      // ── 1. SYNC & BACKGROUND JOBS ─────────────────────────────────────────
      case "sync_workspace": {
        const accounts = await getTenantGmbAccounts(db, auth);
        if (!accounts.length) {
          return json({ error: "No connected Google Business accounts to sync." }, 409);
        }
        const targetAccounts = params.accountDbId
          ? accounts.filter((a) => String(a._id) === String(params.accountDbId))
          : accounts;
        if (!targetAccounts.length) {
          return json({ error: "Selected Google account was not found in this workspace." }, 404);
        }

        if (params.async === true) {
          const queued = [];
          for (const acc of targetAccounts) {
            const res = await enqueueGmbSyncJob(db, {
              organizationId,
              accountDbId: String(acc._id),
              kind: "full_sync",
              dedupeKey: `manual:${acc._id}`
            });
            queued.push({ accountDbId: String(acc._id), jobId: res.job.jobId, deduplicated: res.deduplicated });
          }
          return json({ success: true, queued }, 202);
        }

        const results = [];
        for (const acc of targetAccounts) {
          try {
            const summary = await syncGmbAccount(db, acc, {
              refresh: refreshFn,
              includeVoiceState: params.includeVoiceState !== false,
              includeReviews: params.includeReviews !== false,
              includePosts: params.includePosts !== false,
              includePerformance: params.includePerformance !== false
            });
            results.push(summary);
          } catch (err) {
            results.push({
              accountDbId: String(acc._id),
              googleEmail: acc.googleProfile?.email || acc.providerAccountId,
              status: "failed",
              code: err?.code || "unavailable",
              error: err?.message || "Sync failed"
            });
          }
        }
        return json({ success: true, results });
      }

      case "get_sync_logs": {
        const [jobs, audits] = await Promise.all([
          db.collection("gmb_sync_jobs").find({ organizationId }).sort({ createdAt: -1 }).limit(50).toArray(),
          db.collection("gmb_audit_logs").find({ organizationId }).sort({ createdAt: -1 }).limit(80).toArray()
        ]);
        return json({
          syncJobs: jobs.map(({ _id, lease, ...j }) => j),
          auditLogs: audits.map(({ _id, ...a }) => a)
        });
      }

      case "retry_sync_job": {
        const jobId = String(params.jobId || "").trim();
        if (!jobId) return json({ error: "jobId is required." }, 400);
        const retried = await retryDeadGmbJob(db, organizationId, jobId);
        if (!retried) return json({ error: "Dead or partial sync job not found." }, 404);
        return json({ success: true, job: { ...retried, _id: undefined, lease: undefined } });
      }

      // ── 2. CREATE NEW GOOGLE BUSINESS PROFILE WIZARD (18.3) ───────────────
      case "search_existing_locations": {
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          searchGoogleLocations(token, {
            query: params.query || "",
            location: params.location || null,
            pageSize: params.pageSize || 10
          })
        );
        return json({ success: true, matches: result.matches });
      }

      case "list_categories": {
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          listBusinessCategories(token, {
            regionCode: params.regionCode || "US",
            languageCode: params.languageCode || "en",
            filter: params.filter || "",
            view: params.view || "FULL",
            pageSize: params.pageSize || 50,
            pageToken: params.pageToken || ""
          })
        );
        return json({ success: true, ...result });
      }

      case "list_attributes": {
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          listCategoryAttributes(token, {
            categoryName: params.categoryName || "",
            regionCode: params.regionCode || "US",
            languageCode: params.languageCode || "en",
            pageSize: params.pageSize || 50,
            pageToken: params.pageToken || ""
          })
        );
        return json({ success: true, ...result });
      }

      case "validate_location_payload": {
        const local = validateBusinessProfilePayload(params.profile || params);
        if (!local.valid || params.liveValidate !== true) {
          return json({ success: local.valid, ...local, liveValidated: false });
        }
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const accountId = params.accountId || account.googleBusinessAccounts?.[0]?.name;
        if (!accountId) {
          return json({
            success: local.valid,
            ...local,
            liveValidated: false,
            warning: "No Google Business account ID discovered yet; local eligibility checks passed."
          });
        }
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          createBusinessLocation(token, accountId, params.profile || params, { validateOnly: true })
        );
        return json({ success: true, ...local, liveValidated: true, providerPreview: result.location });
      }

      case "create_business_location": {
        if (params.ownerAuthorized !== true) {
          return json(
            { error: "Explicit business owner/authorized representative confirmation (ownerAuthorized: true) is required." },
            400
          );
        }
        const profileInput = params.profile || params;
        const validation = validateBusinessProfilePayload(profileInput);
        if (!validation.valid) {
          return json({ error: validation.errors[0], errors: validation.errors, warnings: validation.warnings }, 400);
        }

        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const accountId = params.accountId || account.googleBusinessAccounts?.[0]?.name;
        if (!accountId) {
          return json(
            {
              error: "No Google Business account group is accessible via API yet. Use Google's official Business Profile setup link, then reconnect.",
              code: "no_business_account",
              officialSetupUrl: GBP_OFFICIAL_SETUP_URL
            },
            409
          );
        }

        const requestId = String(params.requestId || "").trim() || crypto.randomUUID();
        const reqHash = crypto.createHash("sha256").update(JSON.stringify({ accountId, payload: validation.normalizedPayload })).digest("hex");
        const idem = await claimIdempotencyKey(db, {
          organizationId,
          scope: "create_location",
          key: requestId,
          requestHash: reqHash
        });

        if (!idem.claimed) {
          if (idem.duplicate && idem.existing?.result) {
            return json({
              success: true,
              deduplicated: true,
              requestId,
              ...idem.existing.result
            });
          }
          if (idem.uncertain) {
            return json(
              {
                error: "A previous creation request with this requestId timed out before Google confirmed. Sync your locations first before retrying to avoid creating a duplicate listing.",
                code: "uncertain_delivery",
                requestId
              },
              409
            );
          }
          return json({ error: "Location creation is already in progress for this requestId.", code: "in_progress" }, 409);
        }

        try {
          const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
            createBusinessLocation(token, accountId, profileInput, { validateOnly: false, requestId })
          );
          const created = result.location;
          const locationId = created?.name;
          if (!locationId) {
            await finishIdempotencyKey(db, {
              organizationId,
              scope: "create_location",
              key: requestId,
              status: "uncertain",
              error: "Google returned no location resource name."
            });
            return json({ error: "Google did not confirm the created location resource. Sync locations before retrying.", code: "uncertain_delivery" }, 502);
          }

          let voiceState = null;
          try {
            const vRes = await authorizedBusinessCall(account, refreshFn, (token) => getVoiceOfMerchantState(token, locationId));
            voiceState = vRes.result;
          } catch {}

          const derived = deriveLocationStatus(created, voiceState, []);
          const nowIso = new Date().toISOString();
          const addr = created.storefrontAddress || {};
          const formattedAddress = [...(addr.addressLines || []), addr.locality, addr.administrativeArea, addr.postalCode, addr.regionCode]
            .filter(Boolean)
            .join(", ");

          const locationDoc = {
            organizationId,
            userId: auth.userId,
            accountDbId: String(account._id),
            googleEmail: account.googleProfile?.email || account.providerAccountId,
            accountId,
            accountName: account.googleBusinessAccounts?.find((a) => a.name === accountId)?.accountName || accountId,
            accountRole: account.googleBusinessAccounts?.find((a) => a.name === accountId)?.role || "OWNER",
            locationId,
            title: created.title || validation.normalizedPayload.title,
            storeCode: created.storeCode || "",
            primaryCategory: created.categories?.primaryCategory?.displayName || "",
            primaryCategoryId: created.categories?.primaryCategory?.name || "",
            description: created.profile?.description || "",
            primaryPhone: created.phoneNumbers?.primaryPhone || "",
            websiteUri: created.websiteUri || "",
            formattedAddress,
            storefrontAddress: created.storefrontAddress || null,
            serviceArea: created.serviceArea || null,
            regularHours: created.regularHours || null,
            specialHours: created.specialHours || null,
            metadata: created.metadata || null,
            voiceOfMerchantState: voiceState,
            verifications: [],
            status: derived.code,
            statusLabel: derived.label,
            verified: derived.verified,
            statusRecovery: derived.recovery || null,
            lastSyncedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso
          };

          await db.collection("gmb_locations").updateOne(
            { organizationId, locationId },
            { $set: locationDoc },
            { upsert: true }
          );

          const payloadOut = { location: locationDoc, derivedStatus: derived, warnings: result.warnings };
          await finishIdempotencyKey(db, {
            organizationId,
            scope: "create_location",
            key: requestId,
            status: "completed",
            result: payloadOut
          });
          await recordGmbAuditLog(db, {
            organizationId,
            userId: auth.userId,
            action: "create_business_location",
            locationId,
            accountId,
            status: "success",
            after: { title: locationDoc.title, status: locationDoc.status, requestId }
          });

          return json({ success: true, requestId, ...payloadOut }, 201);
        } catch (err) {
          await finishIdempotencyKey(db, {
            organizationId,
            scope: "create_location",
            key: requestId,
            status: err?.uncertainDelivery ? "uncertain" : "failed",
            error: err?.message
          });
          await recordGmbAuditLog(db, {
            organizationId,
            userId: auth.userId,
            action: "create_business_location",
            accountId,
            status: err?.uncertainDelivery ? "unconfirmed" : "failed",
            error: err?.message,
            metadata: { requestId, code: err?.code }
          });
          throw err;
        }
      }

      // ── 3. VERIFICATION (18.3 STEPS 6–7) ──────────────────────────────────
      case "get_verification_status": {
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, async (token) => {
          const [voiceState, verifications] = await Promise.all([
            getVoiceOfMerchantState(token, ctx.locationId),
            listLocationVerifications(token, ctx.locationId).catch(() => [])
          ]);
          return { voiceState, verifications };
        });
        const derived = deriveLocationStatus(ctx.locationDoc, result.voiceState, result.verifications);
        await db.collection("gmb_locations").updateOne(
          { organizationId, locationId: ctx.locationId },
          {
            $set: {
              voiceOfMerchantState: result.voiceState,
              verifications: result.verifications,
              status: derived.code,
              statusLabel: derived.label,
              verified: derived.verified,
              statusRecovery: derived.recovery || null,
              updatedAt: new Date().toISOString()
            }
          }
        );
        return json({
          success: true,
          locationId: ctx.locationId,
          voiceOfMerchantState: result.voiceState,
          verifications: result.verifications,
          derivedStatus: derived,
          officialManageUrl: GBP_OFFICIAL_MANAGE_URL
        });
      }

      case "fetch_verification_options": {
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          fetchVerificationOptions(token, ctx.locationId, { languageCode: params.languageCode || "en" })
        );
        return json({
          success: true,
          locationId: ctx.locationId,
          options: result.options,
          officialManageUrl: GBP_OFFICIAL_MANAGE_URL
        });
      }

      case "start_verification": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to start verification." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          startLocationVerification(token, ctx.locationId, {
            method: params.method,
            languageCode: params.languageCode || "en",
            phoneNumber: params.phoneNumber,
            emailAddress: params.emailAddress,
            mailerContact: params.mailerContact
          })
        );
        await db.collection("gmb_locations").updateOne(
          { organizationId, locationId: ctx.locationId },
          {
            $set: {
              status: "verification_pending",
              statusLabel: "Verification pending",
              updatedAt: new Date().toISOString()
            }
          }
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "start_verification",
          locationId: ctx.locationId,
          accountId: ctx.accountId,
          status: "success",
          after: { method: params.method, verification: result.verification || result }
        });
        return json({ success: true, verification: result.verification || result });
      }

      case "complete_verification": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to submit a verification PIN." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, async (token) => {
          const completed = await completeLocationVerification(token, params.verificationName, params.pin);
          const voiceState = await getVoiceOfMerchantState(token, ctx.locationId).catch(() => null);
          const verifications = await listLocationVerifications(token, ctx.locationId).catch(() => []);
          return { completed, voiceState, verifications };
        });
        // Never mark verified locally without Google VoiceOfMerchantState confirmation
        const derived = deriveLocationStatus(ctx.locationDoc, result.voiceState, result.verifications);
        await db.collection("gmb_locations").updateOne(
          { organizationId, locationId: ctx.locationId },
          {
            $set: {
              voiceOfMerchantState: result.voiceState,
              verifications: result.verifications,
              status: derived.code,
              statusLabel: derived.label,
              verified: derived.verified,
              statusRecovery: derived.recovery || null,
              updatedAt: new Date().toISOString()
            }
          }
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "complete_verification",
          locationId: ctx.locationId,
          accountId: ctx.accountId,
          status: "success",
          after: { derivedStatus: derived.code, verified: derived.verified }
        });
        return json({
          success: true,
          verification: result.completed?.verification || result.completed,
          derivedStatus: derived
        });
      }

      // ── 4. BUSINESS PROFILE MANAGEMENT (18.4) ─────────────────────────────
      case "get_business_profile": {
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        let liveLocation = null;
        let googleUpdated = null;
        let attributes = null;
        let providerWarning = null;

        if (params.live !== false) {
          try {
            const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, async (token) => {
              const [loc, gUpd, attrs] = await Promise.all([
                getBusinessLocation(token, ctx.locationId),
                getGoogleUpdatedLocation(token, ctx.locationId).catch(() => null),
                getLocationAttributes(token, ctx.locationId).catch(() => null)
              ]);
              return { loc, gUpd, attrs };
            });
            liveLocation = result.loc;
            googleUpdated = result.gUpd;
            attributes = result.attrs;
          } catch (err) {
            providerWarning = err?.message || "Showing cached location details.";
          }
        }

        const workspaceBrand = await db.collection("business_profiles").findOne({ organizationId }).catch(() => null);
        return json({
          success: true,
          location: { ...ctx.locationDoc, _id: undefined },
          liveLocation,
          googleUpdated,
          attributes,
          completeness: buildLocationProfileCompleteness(ctx.locationDoc),
          consistency: buildBusinessConsistencyReport(ctx.locationDoc, workspaceBrand),
          providerWarning
        });
      }

      case "update_business_profile": {
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const patch = params.patch && typeof params.patch === "object" ? params.patch : {};
        const updateMask = params.updateMask || [];
        const validateOnly = params.validateOnly === true;

        if (!validateOnly && params.approved !== true) {
          return json(
            {
              error: "Explicit approval (approved: true) is required before applying changes to Google Business Profile.",
              requiresApproval: true,
              before: {
                title: ctx.locationDoc.title,
                description: ctx.locationDoc.description,
                primaryPhone: ctx.locationDoc.primaryPhone,
                websiteUri: ctx.locationDoc.websiteUri,
                primaryCategory: ctx.locationDoc.primaryCategory
              },
              proposedPatch: patch,
              updateMask
            },
            400
          );
        }

        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, async (token) => {
          const patched = await patchBusinessLocation(token, ctx.locationId, patch, updateMask, { validateOnly });
          const refetched = validateOnly ? null : await getBusinessLocation(token, ctx.locationId).catch(() => patched.location);
          return { patched, refetched };
        });

        if (validateOnly) {
          return json({ success: true, validateOnly: true, preview: result.patched.location, updateMask: result.patched.updateMask });
        }

        const fresh = result.refetched || result.patched.location || {};
        const nowIso = new Date().toISOString();
        const addr = fresh.storefrontAddress || ctx.locationDoc.storefrontAddress || {};
        const formattedAddress = [...(addr.addressLines || []), addr.locality, addr.administrativeArea, addr.postalCode, addr.regionCode]
          .filter(Boolean)
          .join(", ");

        const updatedFields = {
          title: fresh.title ?? ctx.locationDoc.title,
          storeCode: fresh.storeCode ?? ctx.locationDoc.storeCode,
          description: fresh.profile?.description ?? ctx.locationDoc.description,
          primaryPhone: fresh.phoneNumbers?.primaryPhone ?? ctx.locationDoc.primaryPhone,
          websiteUri: fresh.websiteUri ?? ctx.locationDoc.websiteUri,
          primaryCategory: fresh.categories?.primaryCategory?.displayName ?? ctx.locationDoc.primaryCategory,
          primaryCategoryId: fresh.categories?.primaryCategory?.name ?? ctx.locationDoc.primaryCategoryId,
          additionalCategories: fresh.categories?.additionalCategories ?? ctx.locationDoc.additionalCategories,
          storefrontAddress: fresh.storefrontAddress ?? ctx.locationDoc.storefrontAddress,
          formattedAddress: formattedAddress || ctx.locationDoc.formattedAddress,
          serviceArea: fresh.serviceArea ?? ctx.locationDoc.serviceArea,
          regularHours: fresh.regularHours ?? ctx.locationDoc.regularHours,
          specialHours: fresh.specialHours ?? ctx.locationDoc.specialHours,
          openInfo: fresh.openInfo ?? ctx.locationDoc.openInfo,
          serviceItems: fresh.serviceItems ?? ctx.locationDoc.serviceItems,
          metadata: fresh.metadata ?? ctx.locationDoc.metadata,
          updatedAt: nowIso
        };

        await db.collection("gmb_locations").updateOne(
          { organizationId, locationId: ctx.locationId },
          { $set: updatedFields }
        );

        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "update_business_profile",
          locationId: ctx.locationId,
          accountId: ctx.accountId,
          status: "success",
          before: {
            title: ctx.locationDoc.title,
            description: ctx.locationDoc.description,
            primaryPhone: ctx.locationDoc.primaryPhone,
            websiteUri: ctx.locationDoc.websiteUri
          },
          after: {
            updateMask: result.patched.updateMask,
            title: updatedFields.title,
            description: updatedFields.description,
            primaryPhone: updatedFields.primaryPhone,
            websiteUri: updatedFields.websiteUri,
            hasPendingEdits: Boolean(fresh.metadata?.hasPendingEdits)
          }
        });

        return json({
          success: true,
          location: { ...ctx.locationDoc, ...updatedFields, _id: undefined },
          hasPendingEdits: Boolean(fresh.metadata?.hasPendingEdits),
          updateMask: result.patched.updateMask
        });
      }

      case "update_location_attributes": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to update location attributes." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          updateLocationAttributes(token, ctx.locationId, {
            attributes: params.attributes || [],
            attributeMask: params.attributeMask || ""
          })
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "update_location_attributes",
          locationId: ctx.locationId,
          status: "success",
          after: { attributeMask: params.attributeMask }
        });
        return json({ success: true, attributes: result });
      }

      case "list_media": {
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          listLocationMedia(token, ctx.accountId, ctx.locationId, { pageSize: params.pageSize || 50, pageToken: params.pageToken || "" })
        );
        return json({ success: true, ...result });
      }

      case "upload_media": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to upload media to GBP." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          createLocationMedia(token, ctx.accountId, ctx.locationId, {
            sourceUrl: params.sourceUrl,
            mediaFormat: params.mediaFormat || "PHOTO",
            category: params.category || "ADDITIONAL",
            description: params.description || ""
          })
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "upload_media",
          locationId: ctx.locationId,
          status: "success",
          after: { mediaName: result.name, category: params.category || "ADDITIONAL" }
        });
        return json({ success: true, media: result }, 201);
      }

      case "delete_media": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to delete media from GBP." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) => deleteLocationMedia(token, params.mediaName));
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_media",
          locationId: ctx.locationId,
          status: "success",
          before: { mediaName: params.mediaName }
        });
        return json({ success: true });
      }

      // ── 5. GOOGLE BUSINESS POSTS (18.5) ───────────────────────────────────
      case "list_posts": {
        const filter = { organizationId };
        if (params.locationId) {
          const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
          filter.locationId = ctx.locationId;
          if (params.live === true) {
            const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
              listLocalPosts(token, ctx.accountId, ctx.locationId, { pageSize: 50 })
            );
            const nowIso = new Date().toISOString();
            for (const p of result.localPosts) {
              const postId = String(p.name || "").split("/").pop();
              if (!postId) continue;
              await db.collection("gmb_posts").updateOne(
                { organizationId, locationId: ctx.locationId, postId },
                {
                  $set: {
                    organizationId,
                    accountDbId: String(ctx.accountDoc._id),
                    accountId: ctx.accountId,
                    locationId: ctx.locationId,
                    locationTitle: ctx.locationDoc.title,
                    postId,
                    name: p.name,
                    topicType: p.topicType || "STANDARD",
                    summary: p.summary || "",
                    languageCode: p.languageCode || "en",
                    callToAction: p.callToAction || null,
                    event: p.event || null,
                    offer: p.offer || null,
                    media: p.media || [],
                    state: p.state || "LIVE",
                    searchUrl: p.searchUrl || null,
                    createTime: p.createTime || nowIso,
                    updateTime: p.updateTime || nowIso,
                    syncedAt: nowIso
                  }
                },
                { upsert: true }
              );
            }
          }
        }
        const [posts, draftsAndScheduled] = await Promise.all([
          db.collection("gmb_posts").find(filter).sort({ createTime: -1 }).limit(100).toArray(),
          db
            .collection("posts")
            .find({
              organizationId,
              "gmbOptions.locationId": filter.locationId ? filter.locationId : { $exists: true },
              status: { $in: ["Draft", "Scheduled", "Publishing", "Unconfirmed", "Failed"] }
            })
            .sort({ createdAt: -1 })
            .limit(50)
            .toArray()
        ]);
        return json({
          success: true,
          posts: posts.map(({ _id, ...p }) => p),
          draftsAndScheduled: draftsAndScheduled.map(({ _id, ...d }) => ({ ...d, id: String(_id) }))
        });
      }

      case "create_post": {
        const postPayload = params.post || params;
        const validation = validateLocalPostPayload(postPayload);
        if (!validation.valid) {
          return json({ error: validation.errors[0], errors: validation.errors, warnings: validation.warnings }, 400);
        }

        const rawLocationIds = Array.isArray(params.locationIds) && params.locationIds.length
          ? params.locationIds
          : params.locationId
            ? [params.locationId]
            : [];
        const locationIds = [...new Set(rawLocationIds.map(normalizeLocationKey).filter(Boolean))];
        if (!locationIds.length) {
          return json({ error: "Select at least one target Google Business location." }, 400);
        }

        const mode = String(params.mode || "publish").toLowerCase(); // publish | draft | schedule
        if (mode === "draft" || mode === "schedule") {
          let dispatchAt = null;
          const mediaUrl = postPayload.media?.[0]?.sourceUrl || postPayload.mediaUrl || "";
          if (mode === "schedule") {
            if (process.env.NODE_ENV === "production" && Buffer.byteLength(process.env.SCHEDULE_DISPATCH_SECRET || "") < 32) {
              return json({ error: "Scheduled publishing worker is not configured. Save a draft until scheduling is available." }, 503);
            }
            dispatchAt = futureDate(params.scheduledAt);
            if (!dispatchAt) {
              return json({ error: "scheduledAt must be a valid future ISO date/time with a time zone." }, 400);
            }
            if (mediaUrl) {
              try {
                approvedMediaUrl(mediaUrl, process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT);
              } catch {
                return json({ error: "Scheduled posts require media hosted in the configured ImageKit library." }, 400);
              }
            }
          }
          // Resolve and bind all target locations before inserting any records so partial failures never leave orphans.
          const pendingRecords = [];
          for (const locId of locationIds) {
            const ctx = await resolveAuthorizedGmbLocation(db, auth, locId, { requireWrite: true });
            const baseGmbOptions = {
              locationId: ctx.locationId,
              locationTitle: ctx.locationDoc.title,
              topicType: validation.body.topicType,
              languageCode: validation.body.languageCode,
              summary: validation.body.summary,
              callToAction: validation.body.callToAction || null,
              event: validation.body.event || null,
              offer: validation.body.offer || null
            };
            let boundGmbOptions;
            try {
              boundGmbOptions = await bindGmbLocations(
                db,
                organizationId,
                [ctx.accountDoc],
                [String(ctx.accountDoc._id)],
                baseGmbOptions
              );
            } catch (bindErr) {
              return json({ error: bindErr?.message || "Check the selected Google Business location and posting access." }, 409);
            }
            const nowIso = new Date().toISOString();
            pendingRecords.push({
              id: `gmb_sched_${crypto.randomUUID()}`,
              userId: auth.userId,
              organizationId,
              title: postPayload.event?.title || postPayload.title || `${ctx.locationDoc.title} Update`,
              description: postPayload.summary || "",
              mediaUrl: mediaUrl || null,
              mediaType: mediaUrl ? (postPayload.media?.[0]?.mediaFormat === "VIDEO" ? "video" : "image") : null,
              accountIds: [String(ctx.accountDoc._id)],
              gmbOptions: boundGmbOptions,
              status: mode === "schedule" ? "Scheduled" : "Draft",
              ...(dispatchAt
                ? { scheduledAt: dispatchAt.toISOString(), scheduledDispatchAt: dispatchAt, scheduledBy: auth.userId }
                : { scheduledAt: null, scheduledDispatchAt: null, scheduledBy: null }),
              createdAt: nowIso,
              updatedAt: nowIso
            });
          }
          const createdRecords = [];
          for (const record of pendingRecords) {
            await db.collection("posts").insertOne(record);
            createdRecords.push(record);
          }
          try {
            serverCache.delete(`posts:${organizationId}:${auth.userId}`);
            serverCache.delete(`posts:${auth.userId}`);
            serverCache.revalidateTag("posts");
            serverCache.revalidateTag(`user:${auth.userId}`);
          } catch {}
          return json({ success: true, mode, records: createdRecords, warnings: validation.warnings }, 201);
        }

        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required before publishing to Google Business Profile." }, 400);
        }

        const requestId = String(params.requestId || "").trim() || crypto.randomUUID();
        const idem = await claimIdempotencyKey(db, {
          organizationId,
          scope: "create_post",
          key: requestId
        });
        if (!idem.claimed) {
          if (idem.duplicate && idem.existing?.result) {
            return json({ success: true, deduplicated: true, ...idem.existing.result });
          }
          return json(
            {
              error: "A publish attempt with this requestId is already in progress or unconfirmed. Refresh posts before retrying to prevent duplicates.",
              code: "duplicate_or_unconfirmed"
            },
            409
          );
        }

        const results = [];
        let anyUncertain = false;
        const nowIso = new Date().toISOString();

        for (const locId of locationIds) {
          try {
            const ctx = await resolveAuthorizedGmbLocation(db, auth, locId, { requireWrite: true });
            const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
              createLocalPost(token, ctx.accountId, ctx.locationId, postPayload)
            );
            const created = result.post;
            if (!created?.name) {
              anyUncertain = true;
              results.push({ locationId: ctx.locationId, status: "unconfirmed", error: "Google did not confirm post resource name." });
              continue;
            }
            const postId = String(created.name).split("/").pop();
            const postDoc = {
              organizationId,
              accountDbId: String(ctx.accountDoc._id),
              accountId: ctx.accountId,
              locationId: ctx.locationId,
              locationTitle: ctx.locationDoc.title,
              postId,
              name: created.name,
              topicType: created.topicType || validation.body.topicType,
              summary: created.summary || validation.body.summary,
              languageCode: created.languageCode || validation.body.languageCode,
              callToAction: created.callToAction || null,
              event: created.event || null,
              offer: created.offer || null,
              media: created.media || [],
              state: created.state || "LIVE",
              searchUrl: created.searchUrl || null,
              createTime: created.createTime || nowIso,
              updateTime: created.updateTime || nowIso,
              syncedAt: nowIso
            };
            await db.collection("gmb_posts").updateOne(
              { organizationId, locationId: ctx.locationId, postId },
              { $set: postDoc, $setOnInsert: { firstSeenAt: nowIso } },
              { upsert: true }
            );
            await recordGmbAuditLog(db, {
              organizationId,
              userId: auth.userId,
              action: "create_post",
              locationId: ctx.locationId,
              accountId: ctx.accountId,
              status: "success",
              after: { postName: created.name, topicType: postDoc.topicType }
            });
            results.push({ locationId: ctx.locationId, status: "published", post: postDoc });
          } catch (err) {
            if (err?.uncertainDelivery) anyUncertain = true;
            results.push({
              locationId: locId,
              status: err?.uncertainDelivery ? "unconfirmed" : "failed",
              code: err?.code || "unavailable",
              error: err?.message || "Failed to publish post"
            });
          }
        }

        const publishedCount = results.filter((r) => r.status === "published").length;
        const out = { results, publishedCount, totalTargeted: locationIds.length, warnings: validation.warnings };
        await finishIdempotencyKey(db, {
          organizationId,
          scope: "create_post",
          key: requestId,
          status: anyUncertain ? "uncertain" : publishedCount > 0 ? "completed" : "failed",
          result: out
        });

        return json({ success: publishedCount > 0 && !anyUncertain, ...out }, publishedCount > 0 ? 201 : 502);
      }

      case "update_post": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to edit a Google Business post." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          patchLocalPost(token, params.postName, params.patch || {}, params.updateMask || "summary")
        );
        await db.collection("gmb_posts").updateOne(
          { organizationId, locationId: ctx.locationId, name: params.postName },
          {
            $set: {
              summary: result.summary ?? params.patch?.summary,
              callToAction: result.callToAction ?? undefined,
              updateTime: result.updateTime || new Date().toISOString()
            }
          }
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "update_post",
          locationId: ctx.locationId,
          status: "success",
          after: { postName: params.postName }
        });
        return json({ success: true, post: result });
      }

      case "delete_post": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to delete a Google Business post." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) => deleteLocalPost(token, params.postName));
        await db.collection("gmb_posts").deleteOne({ organizationId, locationId: ctx.locationId, name: params.postName });
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_post",
          locationId: ctx.locationId,
          status: "success",
          before: { postName: params.postName }
        });
        return json({ success: true });
      }

      // ── 6. REVIEWS & REPUTATION (18.6) ────────────────────────────────────
      case "list_reviews": {
        const filter = { organizationId };
        if (params.locationId) {
          const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
          filter.locationId = ctx.locationId;
          if (params.live === true) {
            const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
              listLocationReviews(token, ctx.accountId, ctx.locationId, {
                pageSize: Number(params.pageSize) || 50,
                pageToken: params.pageToken || ""
              })
            );
            const nowIso = new Date().toISOString();
            for (const rev of result.reviews) {
              const reviewId = rev.reviewId || String(rev.name || "").split("/").pop();
              if (!reviewId) continue;
              const sensitive = isSensitiveReview(rev);
              await db.collection("gmb_reviews").updateOne(
                { organizationId, locationId: ctx.locationId, reviewId },
                {
                  $set: {
                    organizationId,
                    accountDbId: String(ctx.accountDoc._id),
                    accountId: ctx.accountId,
                    locationId: ctx.locationId,
                    locationTitle: ctx.locationDoc.title,
                    reviewId,
                    name: rev.name || `${ctx.accountId}/${ctx.locationId}/reviews/${reviewId}`,
                    reviewer: rev.reviewer || { displayName: "Google User" },
                    starRating: rev.starRating,
                    rating: starRatingToNumber(rev.starRating),
                    comment: rev.comment || "",
                    createTime: rev.createTime || nowIso,
                    updateTime: rev.updateTime || rev.createTime || nowIso,
                    reviewReply: rev.reviewReply || null,
                    replied: Boolean(rev.reviewReply?.comment),
                    flaggedForHumanReview: sensitive.flagged,
                    flagReasons: sensitive.reasons,
                    syncedAt: nowIso
                  }
                },
                { upsert: true }
              );
            }
          }
        }

        if (params.replyStatus === "unanswered") filter.replied = false;
        else if (params.replyStatus === "replied") filter.replied = true;
        if (params.flaggedOnly === true) filter.flaggedForHumanReview = true;
        if (params.rating) filter.rating = Number(params.rating);
        else if (params.minRating || params.maxRating) {
          filter.rating = {};
          if (params.minRating) filter.rating.$gte = Number(params.minRating);
          if (params.maxRating) filter.rating.$lte = Number(params.maxRating);
        }

        let items = await db.collection("gmb_reviews").find(filter).sort({ updateTime: -1 }).limit(200).toArray();
        if (params.search && String(params.search).trim()) {
          const q = String(params.search).trim().toLowerCase();
          items = items.filter(
            (r) =>
              String(r.comment || "").toLowerCase().includes(q) ||
              String(r.reviewer?.displayName || "").toLowerCase().includes(q) ||
              String(r.locationTitle || "").toLowerCase().includes(q)
          );
        }
        if (params.startDate) {
          const startIso = new Date(params.startDate).toISOString();
          items = items.filter((r) => String(r.updateTime || r.createTime || "") >= startIso);
        }
        if (params.endDate) {
          const endIso = new Date(params.endDate).toISOString();
          items = items.filter((r) => String(r.updateTime || r.createTime || "") <= endIso);
        }

        const page = Math.max(Number(params.page) || 1, 1);
        const pageSize = Math.min(Math.max(Number(params.pageSize) || 20, 1), 100);
        const total = items.length;
        const paginated = items.slice((page - 1) * pageSize, page * pageSize).map(({ _id, ...r }) => r);

        return json({
          success: true,
          reviews: paginated,
          pagination: { page, pageSize, total, totalPages: Math.max(Math.ceil(total / pageSize), 1) },
          summary: analyzeReviewTopics(items)
        });
      }

      case "publish_review_reply": {
        if (params.approved !== true) {
          return json({ error: "Explicit user approval (approved: true) is required before publishing a review reply." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          replyToReview(token, ctx.accountId, ctx.locationId, params.reviewId, params.comment)
        );
        const replyObj = {
          comment: result?.comment || String(params.comment).trim(),
          updateTime: result?.updateTime || new Date().toISOString()
        };
        await db.collection("gmb_reviews").updateOne(
          { organizationId, locationId: ctx.locationId, reviewId: String(params.reviewId).split("/").pop() },
          { $set: { reviewReply: replyObj, replied: true, updatedAt: new Date().toISOString() } }
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "publish_review_reply",
          locationId: ctx.locationId,
          accountId: ctx.accountId,
          status: "success",
          after: { reviewId: params.reviewId, replyLength: replyObj.comment.length }
        });
        return json({ success: true, reviewReply: replyObj });
      }

      case "delete_review_reply": {
        if (params.approved !== true) {
          return json({ error: "Explicit user approval (approved: true) is required to delete a review reply." }, 400);
        }
        const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(ctx.accountDoc, refreshFn, (token) =>
          deleteReviewReply(token, ctx.accountId, ctx.locationId, params.reviewId)
        );
        await db.collection("gmb_reviews").updateOne(
          { organizationId, locationId: ctx.locationId, reviewId: String(params.reviewId).split("/").pop() },
          { $set: { reviewReply: null, replied: false, updatedAt: new Date().toISOString() } }
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_review_reply",
          locationId: ctx.locationId,
          status: "success",
          before: { reviewId: params.reviewId }
        });
        return json({ success: true });
      }

      // ── 7. PERFORMANCE & LOCAL ANALYTICS (18.8) ───────────────────────────
      case "get_performance": {
        const days = Math.min(Math.max(Number(params.days) || 30, 7), 180);
        const endDate = params.endDate ? new Date(params.endDate) : new Date(Date.now() - 2 * 86400000);
        const startDate = params.startDate ? new Date(params.startDate) : new Date(endDate.getTime() - (days - 1) * 86400000);
        const prevEndDate = new Date(startDate.getTime() - 86400000);
        const prevStartDate = new Date(prevEndDate.getTime() - (days - 1) * 86400000);

        if (params.locationId) {
          const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
          if (params.live !== false) {
            try {
              const { result } = await authorizedBusinessCall(ctx.accountDoc, refreshFn, async (token) => {
                const [current, previous, keywords] = await Promise.all([
                  fetchLocationPerformance(token, ctx.locationId, { startDate, endDate }),
                  params.compare !== false
                    ? fetchLocationPerformance(token, ctx.locationId, { startDate: prevStartDate, endDate: prevEndDate }).catch(() => null)
                    : Promise.resolve(null),
                  fetchSearchKeywords(token, ctx.locationId, {}).catch(() => ({ keywords: [] }))
                ]);
                return { current, previous, keywords: keywords.keywords || [] };
              });
              const nowIso = new Date().toISOString();
              if (days === 30 && !params.startDate) {
                await db.collection("gmb_performance").updateOne(
                  { organizationId, locationId: ctx.locationId, periodKey: "last_30d" },
                  {
                    $set: {
                      organizationId,
                      accountDbId: String(ctx.accountDoc._id),
                      locationId: ctx.locationId,
                      locationTitle: ctx.locationDoc.title,
                      periodKey: "last_30d",
                      range: result.current.range,
                      totals: result.current.totals,
                      daily: result.current.daily,
                      reportingDelayNote: result.current.reportingDelayNote,
                      syncedAt: nowIso
                    }
                  },
                  { upsert: true }
                );
              }
              return json({
                success: true,
                source: "live",
                locationId: ctx.locationId,
                locationTitle: ctx.locationDoc.title,
                current: result.current,
                previous: result.previous,
                keywords: result.keywords,
                freshness: { syncedAt: nowIso, reportingDelayNote: result.current.reportingDelayNote }
              });
            } catch (err) {
              const cached = await db.collection("gmb_performance").findOne({
                organizationId,
                locationId: ctx.locationId,
                periodKey: "last_30d"
              });
              return json({
                success: Boolean(cached),
                source: cached ? "cached" : "unavailable",
                locationId: ctx.locationId,
                locationTitle: ctx.locationDoc.title,
                current: cached ? { range: cached.range, totals: cached.totals, daily: cached.daily } : null,
                previous: null,
                keywords: [],
                freshness: { syncedAt: cached?.syncedAt || null, reportingDelayNote: "Google Performance API metrics lag by 24–72 hours." },
                providerError: err?.message || "Performance metrics unavailable."
              });
            }
          }
        }

        // Multi-location summary from synced store (zero fake metrics)
        const perfDocs = await db.collection("gmb_performance").find({ organizationId, periodKey: "last_30d" }).toArray();
        return json({
          success: true,
          source: perfDocs.length ? "synced" : "unavailable",
          locations: perfDocs.map(({ _id, ...p }) => p),
          freshness: {
            syncedAt: perfDocs[0]?.syncedAt || null,
            reportingDelayNote: "Google Business Profile Performance metrics typically lag by 24–72 hours."
          }
        });
      }

      // ── 8. AI LOCAL BUSINESS ASSISTANT (18.7) ─────────────────────────────
      case "ai_assistant": {
        let locationDoc = {};
        let reviewDoc = null;
        let reviews = [];
        let performanceDoc = null;

        if (params.locationId) {
          const ctx = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
          locationDoc = ctx.locationDoc;
          [reviews, performanceDoc] = await Promise.all([
            db.collection("gmb_reviews").find({ organizationId, locationId: ctx.locationId }).sort({ updateTime: -1 }).limit(40).toArray(),
            db.collection("gmb_performance").findOne({ organizationId, locationId: ctx.locationId, periodKey: "last_30d" })
          ]);
          if (params.reviewId) {
            reviewDoc =
              reviews.find((r) => r.reviewId === params.reviewId) ||
              (await db.collection("gmb_reviews").findOne({ organizationId, locationId: ctx.locationId, reviewId: params.reviewId }));
          }
        } else {
          locationDoc = (await db.collection("gmb_locations").findOne({ organizationId })) || {};
          reviews = await db.collection("gmb_reviews").find({ organizationId }).sort({ updateTime: -1 }).limit(30).toArray();
        }

        const workspaceBrand = await db.collection("business_profiles").findOne({ organizationId }).catch(() => null);
        const aiResult = await runGmbAssistant({
          db,
          organizationId,
          userId: auth.userId,
          task: String(params.task || "chat"),
          location: locationDoc,
          review: reviewDoc || params.review || null,
          reviews,
          performance: performanceDoc,
          workspaceBrand,
          language: params.language || "English",
          topic: params.topic || "",
          prompt: params.prompt || params.message || ""
        });
        return json(aiResult);
      }

      // ── 9. SETTINGS & GOOGLE PUB/SUB NOTIFICATIONS (18.10–18.12) ──────────
      case "get_settings": {
        const settingsDoc = await db.collection("gmb_settings").findOne({ organizationId });
        return json({
          success: true,
          settings: settingsDoc
            ? {
                notifyOnNewReviews: settingsDoc.notifyOnNewReviews !== false,
                autoSyncEnabled: settingsDoc.autoSyncEnabled !== false,
                defaultLanguageCode: settingsDoc.defaultLanguageCode || "en",
                defaultRegionCode: settingsDoc.defaultRegionCode || "US",
                pubsubTopic: settingsDoc.pubsubTopic || "",
                updatedAt: settingsDoc.updatedAt || null
              }
            : {
                notifyOnNewReviews: true,
                autoSyncEnabled: true,
                defaultLanguageCode: "en",
                defaultRegionCode: "US",
                pubsubTopic: ""
              }
        });
      }

      case "update_settings": {
        const nextSettings = {
          organizationId,
          notifyOnNewReviews: params.notifyOnNewReviews !== false,
          autoSyncEnabled: params.autoSyncEnabled !== false,
          defaultLanguageCode: String(params.defaultLanguageCode || "en").slice(0, 10),
          defaultRegionCode: String(params.defaultRegionCode || "US").toUpperCase().slice(0, 2),
          pubsubTopic: String(params.pubsubTopic || "").trim().slice(0, 250),
          updatedAt: new Date().toISOString(),
          updatedBy: auth.userId
        };
        await db.collection("gmb_settings").updateOne({ organizationId }, { $set: nextSettings }, { upsert: true });
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "update_settings",
          status: "success",
          after: {
            notifyOnNewReviews: nextSettings.notifyOnNewReviews,
            autoSyncEnabled: nextSettings.autoSyncEnabled,
            defaultLanguageCode: nextSettings.defaultLanguageCode,
            defaultRegionCode: nextSettings.defaultRegionCode
          }
        });
        return json({ success: true, settings: nextSettings });
      }

      case "get_notification_setting": {
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const accountId = params.accountId || account.googleBusinessAccounts?.[0]?.name;
        if (!accountId) return json({ error: "No Google Business account ID found." }, 409);
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) => getNotificationSetting(token, accountId));
        return json({ success: true, notificationSetting: result });
      }

      case "update_notification_setting": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to update Google Pub/Sub notification settings." }, 400);
        }
        const account = await resolveAccountForOrg(db, auth, params.accountDbId);
        const accountId = params.accountId || account.googleBusinessAccounts?.[0]?.name;
        if (!accountId) return json({ error: "No Google Business account ID found." }, 409);
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          updateNotificationSetting(token, accountId, {
            pubsubTopic: params.pubsubTopic || "",
            notificationTypes: params.notificationTypes || ["NEW_REVIEW", "UPDATED_REVIEW", "GOOGLE_UPDATE"]
          })
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "update_notification_setting",
          accountId,
          status: "success",
          after: { pubsubTopic: result.pubsubTopic, notificationTypes: result.notificationTypes }
        });
        return json({ success: true, notificationSetting: result });
      }

      // ── 10. GOOGLE Q&A MANAGEMENT (mybusinessqanda.googleapis.com/v1) ─────
      case "list_questions": {
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        try {
          const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
            listLocationQuestions(token, location.locationId, {
              pageSize: params.pageSize || 20,
              pageToken: params.pageToken || ""
            })
          );
          await db.collection("gmb_questions_cache").updateOne(
            { organizationId, locationId: location.locationId },
            {
              $set: {
                organizationId,
                locationId: location.locationId,
                questions: result.questions,
                totalSize: result.totalSize,
                syncedAt: new Date().toISOString()
              }
            },
            { upsert: true }
          );
          return json({
            success: true,
            source: "live",
            locationId: location.locationId,
            questions: result.questions,
            totalSize: result.totalSize,
            nextPageToken: result.nextPageToken
          });
        } catch (err) {
          const cached = await db.collection("gmb_questions_cache").findOne({
            organizationId,
            locationId: location.locationId
          });
          return json({
            success: true,
            source: cached ? "cached" : "unavailable",
            locationId: location.locationId,
            questions: cached?.questions || [],
            totalSize: cached?.totalSize || 0,
            warning: err.message,
            code: err.code || "unavailable"
          });
        }
      }

      case "create_question": {
        if (params.approved !== true) {
          return json({ error: "Explicit owner approval (approved: true) is required to publish a public FAQ question." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result: created } = await authorizedBusinessCall(account, refreshFn, (token) =>
          createLocationQuestion(token, location.locationId, params.text)
        );
        let answerResult = null;
        if (params.answerText && String(params.answerText).trim() && created?.name) {
          const ansCall = await authorizedBusinessCall(account, refreshFn, (token) =>
            upsertQuestionAnswer(token, location.locationId, created.name, params.answerText)
          );
          answerResult = ansCall.result;
        }
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "create_question",
          locationId: location.locationId,
          status: "success",
          after: { questionName: created?.name, hasAnswer: Boolean(answerResult) }
        });
        return json({ success: true, question: created, answer: answerResult }, 201);
      }

      case "upsert_question_answer": {
        if (params.approved !== true) {
          return json({ error: "Explicit owner approval (approved: true) is required before posting a public Q&A answer." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          upsertQuestionAnswer(token, location.locationId, params.questionName || params.questionId, params.answerText)
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "upsert_question_answer",
          locationId: location.locationId,
          status: "success",
          after: { questionId: params.questionId || params.questionName }
        });
        return json({ success: true, answer: result });
      }

      case "delete_question_answer": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to delete an owner answer." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(account, refreshFn, (token) =>
          deleteQuestionAnswer(token, location.locationId, params.questionName || params.questionId)
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_question_answer",
          locationId: location.locationId,
          status: "success"
        });
        return json({ success: true });
      }

      case "delete_question": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to delete a question." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(account, refreshFn, (token) =>
          deleteLocationQuestion(token, location.locationId, params.questionName || params.questionId)
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_question",
          locationId: location.locationId,
          status: "success"
        });
        return json({ success: true });
      }

      case "draft_qa_answer": {
        const { locationDoc: location } = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        const questionText = String(params.questionText || "").trim();
        if (!questionText) return json({ error: "questionText is required to draft an AI answer." }, 400);
        const result = await runGmbAssistant({
          db,
          organizationId,
          userId: auth.userId,
          task: "qa_answer",
          location,
          prompt: questionText
        });
        return json({
          success: true,
          draftAnswer: result?.draftReply || result?.draftAnswer || result?.summary || "",
          aiProvider: result?.aiProvider || null,
          requiresApproval: true
        });
      }

      // ── 11. PLACE ACTION LINKS (Booking / Appointment / Order / Shop) ─────
      case "list_place_action_links": {
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        try {
          const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
            listPlaceActionLinks(token, location.locationId, {
              pageSize: params.pageSize || 50,
              pageToken: params.pageToken || ""
            })
          );
          await db.collection("gmb_action_links_cache").updateOne(
            { organizationId, locationId: location.locationId },
            {
              $set: {
                organizationId,
                locationId: location.locationId,
                placeActionLinks: result.placeActionLinks,
                syncedAt: new Date().toISOString()
              }
            },
            { upsert: true }
          );
          return json({
            success: true,
            source: "live",
            locationId: location.locationId,
            supportedTypes: Array.from(ALLOWED_PLACE_ACTION_TYPES),
            placeActionLinks: result.placeActionLinks,
            nextPageToken: result.nextPageToken
          });
        } catch (err) {
          const cached = await db.collection("gmb_action_links_cache").findOne({
            organizationId,
            locationId: location.locationId
          });
          return json({
            success: true,
            source: cached ? "cached" : "unavailable",
            locationId: location.locationId,
            supportedTypes: Array.from(ALLOWED_PLACE_ACTION_TYPES),
            placeActionLinks: cached?.placeActionLinks || [],
            warning: err.message,
            code: err.code || "unavailable"
          });
        }
      }

      case "create_place_action_link": {
        if (params.approved !== true) {
          return json({ error: "Explicit owner approval (approved: true) is required to add a public booking/action link." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        const { result } = await authorizedBusinessCall(account, refreshFn, (token) =>
          createPlaceActionLink(token, location.locationId, {
            placeActionType: params.placeActionType,
            uri: params.uri,
            isPreferred: params.isPreferred !== false
          })
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "create_place_action_link",
          locationId: location.locationId,
          status: "success",
          after: { placeActionType: result?.placeActionType, uri: result?.uri }
        });
        return json({ success: true, link: result }, 201);
      }

      case "delete_place_action_link": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required to remove a booking/action link." }, 400);
        }
        const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, params.locationId, { requireWrite: true });
        await authorizedBusinessCall(account, refreshFn, (token) =>
          deletePlaceActionLink(token, location.locationId, params.linkName || params.linkId)
        );
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "delete_place_action_link",
          locationId: location.locationId,
          status: "success"
        });
        return json({ success: true });
      }

      // ── 12. MULTI-LOCATION BULK GBP POST PUBLISHER ────────────────────────
      case "bulk_create_posts": {
        if (params.approved !== true) {
          return json({ error: "Explicit approval (approved: true) is required before publishing across multiple locations." }, 400);
        }
        const locationIds = Array.isArray(params.locationIds)
          ? Array.from(new Set(params.locationIds.map(normalizeLocationKey).filter(Boolean)))
          : [];
        if (!locationIds.length) {
          return json({ error: "Select at least one authorized location for multi-location publishing." }, 400);
        }
        if (locationIds.length > 25) {
          return json({ error: "Multi-location publishing supports up to 25 locations per batch." }, 400);
        }

        const postPayload = params.post || {};
        const validation = validateLocalPostPayload(postPayload);
        if (!validation.valid) {
          return json({ error: validation.errors[0], errors: validation.errors }, 400);
        }

        const batchId = String(params.batchId || crypto.randomUUID()).trim() || crypto.randomUUID();
        const safeBatchKey = batchId.length <= 48
          ? batchId
          : crypto.createHash("sha256").update(batchId).digest("hex").slice(0, 32);
        const results = [];
        for (const locId of locationIds) {
          const idemKey = `bulk_post:${safeBatchKey}:${locId}`;
          const claim = await claimIdempotencyKey(db, {
            organizationId,
            scope: "bulk_create_posts",
            key: idemKey
          });
          if (!claim.claimed) {
            if (claim.duplicate) {
              results.push({ locationId: locId, status: "duplicate_skipped", result: claim.existing?.result || null });
            } else {
              results.push({
                locationId: locId,
                status: claim.uncertain ? "uncertain" : "in_progress",
                error: "A publish attempt for this batch and location is already in progress or unconfirmed."
              });
            }
            continue;
          }
          try {
            const { locationDoc: location, accountDoc: account } = await resolveAuthorizedGmbLocation(db, auth, locId, { requireWrite: true });
            const { result: published } = await authorizedBusinessCall(account, refreshFn, (token) =>
              createLocalPost(token, location.accountId, location.locationId, validation.body)
            );
            const created = published?.post;
            if (!created?.name) {
              await finishIdempotencyKey(db, {
                organizationId,
                scope: "bulk_create_posts",
                key: idemKey,
                status: "uncertain",
                error: "Google did not confirm post resource name."
              });
              results.push({
                locationId: location.locationId,
                locationTitle: location.title,
                status: "uncertain",
                error: "Google did not confirm post resource name."
              });
              continue;
            }
            const postId = String(created.name).split("/").pop();
            const nowIso = new Date().toISOString();
            await db.collection("gmb_posts").updateOne(
              { organizationId, locationId: location.locationId, postId },
              {
                $set: {
                  organizationId,
                  accountDbId: String(account._id),
                  accountId: location.accountId,
                  locationId: location.locationId,
                  locationTitle: location.title,
                  postId,
                  name: created.name,
                  topicType: created.topicType || validation.body.topicType,
                  summary: created.summary || validation.body.summary,
                  languageCode: created.languageCode || validation.body.languageCode,
                  state: created.state || "LIVE",
                  callToAction: created.callToAction || validation.body.callToAction || null,
                  event: created.event || validation.body.event || null,
                  offer: created.offer || validation.body.offer || null,
                  media: created.media || [],
                  searchUrl: created.searchUrl || null,
                  createTime: created.createTime || nowIso,
                  updateTime: created.updateTime || nowIso,
                  syncedAt: nowIso
                },
                $setOnInsert: { firstSeenAt: nowIso }
              },
              { upsert: true }
            );
            const itemResult = { status: "published", postId, name: created.name };
            await finishIdempotencyKey(db, {
              organizationId,
              scope: "bulk_create_posts",
              key: idemKey,
              status: "completed",
              result: itemResult
            });
            results.push({ locationId: location.locationId, locationTitle: location.title, status: "published", postId, name: created.name });
          } catch (err) {
            await finishIdempotencyKey(db, {
              organizationId,
              scope: "bulk_create_posts",
              key: idemKey,
              status: err?.uncertainDelivery ? "uncertain" : "failed",
              error: err.message
            });
            results.push({
              locationId: locId,
              status: err?.uncertainDelivery ? "uncertain" : "failed",
              error: err.message,
              code: err.code || "error"
            });
          }
        }

        const publishedCount = results.filter((r) => r.status === "published").length;
        const skippedCount = results.filter((r) => r.status === "duplicate_skipped").length;
        const failedCount = results.filter((r) => r.status === "failed" || r.status === "uncertain" || r.status === "in_progress").length;
        await recordGmbAuditLog(db, {
          organizationId,
          userId: auth.userId,
          action: "bulk_create_posts",
          status: failedCount === 0 ? "success" : publishedCount > 0 ? "partial" : "failed",
          after: { batchId, requested: locationIds.length, publishedCount, skippedCount, failedCount }
        });

        return json({
          success: publishedCount > 0 || (skippedCount > 0 && failedCount === 0),
          deduplicated: publishedCount === 0 && skippedCount > 0 && failedCount === 0,
          batchId,
          publishedCount,
          skippedCount,
          failedCount,
          results
        });
      }

      // ── 13. DETERMINISTIC LOCAL SEO SCORECARD ─────────────────────────────
      case "get_local_seo_audit": {
        const { locationDoc: location } = await resolveAuthorizedGmbLocation(db, auth, params.locationId);
        const [reviews, posts, qaCache, linksCache] = await Promise.all([
          db.collection("gmb_reviews").find({ organizationId, locationId: location.locationId }).toArray(),
          db.collection("gmb_posts").find({ organizationId, locationId: location.locationId }).toArray(),
          db.collection("gmb_questions_cache").findOne({ organizationId, locationId: location.locationId }),
          db.collection("gmb_action_links_cache").findOne({ organizationId, locationId: location.locationId })
        ]);
        const scorecard = buildLocalSeoScorecard({
          location,
          reviews,
          posts,
          questions: qaCache?.questions || [],
          actionLinks: linksCache?.placeActionLinks || []
        });
        return json({ success: true, scorecard });
      }

      default:
        return json(
          { error: `Unknown Google Business Profile action "${action}".`, supportedActions: GMB_TOOL_REGISTRY.map((t) => t.name) },
          400
        );
    }
  } catch (err) {
    const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    return json(
      {
        error: err?.message || "Google Business Profile operation failed.",
        code: err?.code || "error",
        ...(err?.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
        ...(err?.errors ? { errors: err.errors } : {}),
        ...(err?.uncertainDelivery ? { uncertainDelivery: true } : {})
      },
      status
    );
  }
}
