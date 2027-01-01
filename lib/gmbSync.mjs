import { googleChannelClient } from "./providerConfig.mjs";
import { organizationScope } from "./security/organizationScope.mjs";
import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import clientPromise from "./mongodb.js";
import { decryptSecret, encryptSecret, isEncryptedValue, redactSecrets } from "./security/crypto.js";
import {
  authorizedBusinessCall,
  businessLocations,
  businessRequest,
  deriveLocationStatus,
  fetchLocationPerformance,
  getVoiceOfMerchantState,
  listLocalPosts,
  listLocationReviews,
  listLocationVerifications,
  normalizeLocationResource
} from "./googleBusiness.mjs";

export const GMB_COLLECTIONS = [
  "gmb_locations",
  "gmb_reviews",
  "gmb_posts",
  "gmb_performance",
  "gmb_sync_jobs",
  "gmb_audit_logs",
  "gmb_settings",
  "gmb_idempotency",
  "gmb_questions_cache",
  "gmb_action_links_cache"
];

const STAR_RATING_MAP = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5
};

const SENSITIVE_REVIEW_RE =
  /\b(lawyer|attorney|sue|lawsuit|fraud|scam|stolen|theft|harass|assault|unsafe|food\s+poisoning|hospital|allergy|discriminat|racis|police|report\s+you|bbb|chargeback|unauthorized\s+charge|hipaa|privacy\s+breach|data\s+leak)\b/i;

const TOPIC_PATTERNS = [
  { topic: "Customer Service", re: /\b(service|staff|friendly|rude|helpful|attentive|manager|employee|team|polite|professional)\b/i },
  { topic: "Wait Time & Speed", re: /\b(wait|slow|fast|quick|delay|minutes|hours|line|queue|prompt|on\s+time)\b/i },
  { topic: "Pricing & Value", re: /\b(price|expensive|cheap|cost|worth|value|overcharged|billing|refund|affordable|fee)\b/i },
  { topic: "Quality", re: /\b(quality|clean|dirty|fresh|broken|excellent|amazing|terrible|poor|great|best|worst)\b/i },
  { topic: "Communication", re: /\b(call|phone|email|response|reply|communicate|update|schedule|appointment|confirm)\b/i },
  { topic: "Location & Parking", re: /\b(parking|location|clean|atmosphere|ambiance|access|directions|store|office)\b/i }
];

async function getDefaultDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export function resolveTenantOrgId(auth) {
  return String(auth?.organizationId || auth?.userId || "").trim();
}

export function starRatingToNumber(starRating) {
  if (typeof starRating === "number") return starRating;
  return STAR_RATING_MAP[String(starRating || "").toUpperCase()] || 0;
}

export function isSensitiveReview(review = {}) {
  const rating = starRatingToNumber(review.starRating ?? review.rating);
  const text = String(review.comment || "").trim();
  const reasons = [];
  if (rating > 0 && rating <= 2) reasons.push("Low rating (1–2 stars)");
  if (SENSITIVE_REVIEW_RE.test(text)) reasons.push("Sensitive legal, safety, privacy, or billing complaint detected");
  return {
    flagged: reasons.length > 0,
    reasons
  };
}

export function analyzeReviewTopics(reviews = []) {
  const topicCounts = new Map();
  let unansweredCount = 0;
  let flaggedCount = 0;
  let ratingSum = 0;
  let ratedCount = 0;
  const ratingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  for (const rev of reviews) {
    const rating = starRatingToNumber(rev.starRating ?? rev.rating);
    if (rating >= 1 && rating <= 5) {
      ratingSum += rating;
      ratedCount += 1;
      ratingDistribution[rating] += 1;
    }
    if (!rev.reviewReply?.comment && !rev.replyComment) {
      unansweredCount += 1;
    }
    const sensitive = isSensitiveReview(rev);
    if (sensitive.flagged) flaggedCount += 1;

    const text = String(rev.comment || "");
    if (!text.trim()) continue;
    for (const { topic, re } of TOPIC_PATTERNS) {
      if (re.test(text)) {
        const entry = topicCounts.get(topic) || { topic, count: 0, positive: 0, negative: 0 };
        entry.count += 1;
        if (rating >= 4) entry.positive += 1;
        else if (rating > 0 && rating <= 2) entry.negative += 1;
        topicCounts.set(topic, entry);
      }
    }
  }

  const topics = Array.from(topicCounts.values()).sort((a, b) => b.count - a.count);
  return {
    totalReviews: reviews.length,
    averageRating: ratedCount ? Number((ratingSum / ratedCount).toFixed(2)) : null,
    unansweredCount,
    flaggedCount,
    ratingDistribution,
    topics
  };
}

export async function ensureGmbIndexes(dbInstance = null) {
  const db = dbInstance || (await getDefaultDb());
  await Promise.allSettled([
    db.collection("gmb_locations").createIndex({ organizationId: 1, locationId: 1 }, { unique: true }),
    db.collection("gmb_locations").createIndex({ organizationId: 1, accountDbId: 1 }),
    db.collection("gmb_locations").createIndex({ organizationId: 1, accountDbIds: 1 }),
    db.collection("gmb_reviews").createIndex({ organizationId: 1, locationId: 1, reviewId: 1 }, { unique: true }),
    db.collection("gmb_reviews").createIndex({ organizationId: 1, updateTime: -1 }),
    db.collection("gmb_posts").createIndex({ organizationId: 1, locationId: 1, postId: 1 }, { unique: true }),
    db.collection("gmb_posts").createIndex({ organizationId: 1, createTime: -1 }),
    db.collection("gmb_performance").createIndex({ organizationId: 1, locationId: 1, periodKey: 1 }, { unique: true }),
    db.collection("gmb_sync_jobs").createIndex({ status: 1, availableAt: 1 }),
    db.collection("gmb_sync_jobs").createIndex({ status: 1, leaseUntil: 1 }),
    db.collection("gmb_sync_jobs").createIndex({ organizationId: 1, dedupeKey: 1 }),
    db.collection("gmb_audit_logs").createIndex({ organizationId: 1, createdAt: -1 }),
    db.collection("gmb_settings").createIndex({ organizationId: 1 }, { unique: true }),
    db.collection("gmb_idempotency").createIndex({ organizationId: 1, scope: 1, key: 1 }, { unique: true }),
    db.collection("gmb_idempotency").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("gmb_questions_cache").createIndex({ organizationId: 1, locationId: 1 }, { unique: true }),
    db.collection("gmb_action_links_cache").createIndex({ organizationId: 1, locationId: 1 }, { unique: true })
  ]);
}

function decryptAccountForGmb(doc) {
  if (!doc) return null;
  const out = { ...doc };
  try {
    if (out.accessToken && isEncryptedValue(out.accessToken)) out.accessToken = decryptSecret(out.accessToken);
    if (out.refreshToken && isEncryptedValue(out.refreshToken)) out.refreshToken = decryptSecret(out.refreshToken);
  } catch {
    out.accessToken = "";
    out.refreshToken = "";
    out.decryptionFailed = true;
  }
  return out;
}

export async function refreshGoogleAccountToken(accountDoc, { db: dbOverride = null, fetcher = fetch } = {}) {
  const db = dbOverride || (await getDefaultDb());
  const decrypted = decryptAccountForGmb(accountDoc);
  if (!decrypted?.refreshToken) {
    throw Object.assign(new Error("No Google refresh token available. Reconnect your Google Business account."), {
      status: 401,
      code: "unauthorized"
    });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
  const clientSecret = googleChannelClient("gmb").clientSecret || "";
  if (!clientId || !clientSecret) {
    throw Object.assign(new Error("Google OAuth client credentials are not configured on the server."), {
      status: 500,
      code: "configuration_error"
    });
  }

  const res = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: decrypted.refreshToken,
      grant_type: "refresh_token"
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const revoked = data?.error === "invalid_grant";
    await db.collection("accounts").updateOne(
      { _id: accountDoc._id },
      {
        $set: {
          connectionStatus: "reconnect_required",
          syncError: revoked
            ? "Google refresh token was revoked or expired. Reconnect Google Business."
            : "Failed to refresh Google access token.",
          updatedAt: new Date().toISOString()
        }
      }
    );
    throw Object.assign(
      new Error(revoked ? "Google authorization was revoked. Reconnect your Google Business account." : "Google token refresh failed."),
      { status: 401, code: "unauthorized" }
    );
  }

  const nextExpiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
  const updateSet = {
    accessToken: encryptSecret(data.access_token),
    tokensEncrypted: true,
    tokenExpiresAt: nextExpiresAt,
    lastTokenRefreshAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (data.refresh_token) {
    updateSet.refreshToken = encryptSecret(data.refresh_token);
  }

  await db.collection("accounts").updateOne({ _id: accountDoc._id }, { $set: updateSet });
  return data.access_token;
}

export async function getTenantGmbAccounts(dbInstance, auth, { includeDisconnected = false } = {}) {
  const db = dbInstance || (await getDefaultDb());
  const organizationId = resolveTenantOrgId(auth);
  if (!organizationId) return [];

  const scopeFilter = auth?.organizationId
    ? { platform: "gmb", ...await organizationScope(db, auth.userId, auth.organizationId) }
    : { platform: "gmb", userId: auth.userId, organizationId: null };

  if (!includeDisconnected) {
    scopeFilter.connectionStatus = { $ne: "disconnected" };
  }

  const docs = await db.collection("accounts").find(scopeFilter).sort({ connectedAt: -1 }).toArray();
  return docs.map(decryptAccountForGmb);
}

export function sanitizeGmbAccountForClient(acc, locationCount = 0) {
  if (!acc) return null;
  const expiresAt = acc.tokenExpiresAt || null;
  const isExpired = expiresAt ? Date.parse(expiresAt) < Date.now() : false;
  const grantedScopes = Array.isArray(acc.grantedScopes)
    ? acc.grantedScopes
    : String(acc.scope || "").split(/\s+/).filter(Boolean);
  const hasBusinessScope = grantedScopes.some((s) => s.includes("business.manage"));

  return {
    id: String(acc._id),
    providerAccountId: acc.providerAccountId || "",
    email: acc.googleProfile?.email || acc.name || acc.email || "",
    displayName: acc.googleProfile?.name || acc.name || "",
    picture: acc.googleProfile?.picture || "",
    connectedAt: acc.connectedAt || null,
    reconnectedAt: acc.reconnectedAt || null,
    lastSyncedAt: acc.lastSyncedAt || null,
    lastPartialSyncAt: acc.lastPartialSyncAt || null,
    connectionStatus: acc.decryptionFailed || !acc.accessToken
      ? "reconnect_required"
      : acc.connectionStatus || (isExpired && !acc.refreshToken ? "reconnect_required" : "active"),
    tokenStatus: (acc.decryptionFailed || !acc.accessToken) ? "reconnect" : isExpired ? (acc.refreshToken ? "refreshable" : "expired") : "valid",
    hasRefreshToken: Boolean(acc.refreshToken),
    hasBusinessScope,
    grantedScopes,
    googleBusinessAccounts: (acc.googleBusinessAccounts || []).map((a) => ({
      name: a.name,
      accountName: a.accountName || a.name,
      type: a.type || "PERSONAL",
      role: a.role || "OWNER",
      verificationState: a.verificationState || null,
      vettedState: a.vettedState || null
    })),
    locationCount,
    syncError: acc.syncError || null
  };
}

export async function recordGmbAuditLog(
  dbInstance,
  {
    organizationId,
    userId = null,
    action,
    locationId = null,
    accountId = null,
    status = "success",
    before = null,
    after = null,
    error = null,
    metadata = {}
  }
) {
  const db = dbInstance || (await getDefaultDb());
  const doc = {
    auditId: `gmb_aud_${crypto.randomUUID()}`,
    organizationId: String(organizationId || ""),
    userId: userId || null,
    action: String(action || "unknown"),
    locationId: locationId || null,
    accountId: accountId || null,
    status,
    before: before ? redactSecrets(before) : null,
    after: after ? redactSecrets(after) : null,
    error: error ? String(error).slice(0, 500) : null,
    metadata: redactSecrets(metadata || {}),
    createdAt: new Date().toISOString()
  };
  await db.collection("gmb_audit_logs").insertOne(doc);
  return doc;
}

export async function claimIdempotencyKey(dbInstance, { organizationId, scope, key, requestHash = "" }) {
  if (!key) return { claimed: true, existing: null };
  const db = dbInstance || (await getDefaultDb());
  const cleanKey = String(key).trim().slice(0, 120);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const col = db.collection("gmb_idempotency");

  const classify = (doc) => {
    if (doc?.status === "completed") return { claimed: false, duplicate: true, existing: doc };
    if (doc?.status === "uncertain") return { claimed: false, uncertain: true, existing: doc };
    return { claimed: false, inProgress: true, existing: doc || null };
  };

  const existing = await col.findOne({ organizationId, scope, key: cleanKey });
  if (existing) {
    if (existing.status === "completed") {
      return { claimed: false, duplicate: true, existing };
    }
    if (existing.status === "in_progress") {
      const ageMs = now.getTime() - new Date(existing.updatedAt || existing.createdAt).getTime();
      if (ageMs < 5 * 60 * 1000) {
        return { claimed: false, inProgress: true, existing };
      }
    }
    if (existing.status === "uncertain") {
      return { claimed: false, uncertain: true, existing };
    }

    // Retry failed or stale in_progress key atomically via compare-and-swap
    const reclaimed = await col.updateOne(
      { _id: existing._id, status: existing.status, updatedAt: existing.updatedAt },
      {
        $set: {
          status: "in_progress",
          requestHash,
          updatedAt: nowIso,
          expiresAt
        }
      }
    );
    if (reclaimed.modifiedCount === 1) {
      return { claimed: true, existing: null };
    }
    const latest = await col.findOne({ organizationId, scope, key: cleanKey });
    return classify(latest);
  }

  try {
    await col.insertOne({
      organizationId,
      scope,
      key: cleanKey,
      status: "in_progress",
      requestHash,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt
    });
    return { claimed: true, existing: null };
  } catch (err) {
    if (err?.code === 11000) {
      const latest = await col.findOne({ organizationId, scope, key: cleanKey });
      return classify(latest);
    }
    throw err;
  }
}

export async function finishIdempotencyKey(dbInstance, { organizationId, scope, key, status = "completed", result = null, error = null }) {
  if (!key) return;
  const db = dbInstance || (await getDefaultDb());
  await db.collection("gmb_idempotency").updateOne(
    { organizationId, scope, key: String(key).trim().slice(0, 120) },
    {
      $set: {
        status,
        result: result ? redactSecrets(result) : null,
        error: error ? String(error).slice(0, 500) : null,
        updatedAt: new Date().toISOString()
      }
    }
  );
}

export async function resolveAuthorizedGmbLocation(dbInstance, auth, locationIdInput, { requireWrite = false, preferredAccountDbId = null } = {}) {
  const db = dbInstance || (await getDefaultDb());
  const organizationId = resolveTenantOrgId(auth);
  if (!organizationId) {
    throw Object.assign(new Error("Unauthorized tenant context."), { status: 401, code: "unauthorized" });
  }

  const normalizedLoc = normalizeLocationResource(locationIdInput);
  const locationDoc = await db.collection("gmb_locations").findOne({
    organizationId,
    locationId: normalizedLoc
  });

  if (!locationDoc) {
    // Check if location exists under another organization to log cross-tenant attempt without leaking details
    const foreign = await db.collection("gmb_locations").findOne({ locationId: normalizedLoc });
    if (foreign) {
      await recordGmbAuditLog(db, {
        organizationId,
        userId: auth?.userId,
        action: "cross_tenant_location_denied",
        locationId: normalizedLoc,
        status: "denied",
        error: "Cross-tenant GBP location access blocked"
      });
      throw Object.assign(new Error("Forbidden: You do not have access to this Google Business location."), {
        status: 403,
        code: "permission_denied"
      });
    }
    throw Object.assign(new Error("Google Business location not found in this workspace. Run sync first."), {
      status: 404,
      code: "not_found"
    });
  }

  if (requireWrite && locationDoc.stale) {
    throw Object.assign(
      new Error("This Google Business location was removed from Google. Re-sync your account before publishing."),
      { status: 409, code: "not_found" }
    );
  }

  const accounts = await getTenantGmbAccounts(db, auth);
  const locAccountDbIds = new Set([
    ...(locationDoc.accountDbId ? [String(locationDoc.accountDbId)] : []),
    ...(Array.isArray(locationDoc.accountDbIds) ? locationDoc.accountDbIds.map(String) : [])
  ]);
  let accountDoc = null;
  if (preferredAccountDbId) {
    const prefId = String(preferredAccountDbId);
    const prefAcc = accounts.find((a) => String(a._id) === prefId);
    if (prefAcc && (locAccountDbIds.has(prefId) || prefAcc.providerAccountId === locationDoc.googleEmail)) {
      accountDoc = prefAcc;
    }
  } else {
    accountDoc = accounts.find(
      (a) => locAccountDbIds.has(String(a._id)) || a.providerAccountId === locationDoc.googleEmail
    );
  }

  if (!accountDoc) {
    throw Object.assign(
      new Error("The Google account owning this location is disconnected. Reconnect the Google account to manage it."),
      { status: 401, code: "unauthorized" }
    );
  }

  if (requireWrite) {
    const role = String(locationDoc.accountRole || "").toUpperCase();
    if (role && !["OWNER", "PRIMARY_OWNER", "MANAGER", "SITE_MANAGER", "ADMIN"].includes(role)) {
      throw Object.assign(
        new Error(`Google account role "${role}" does not permit modifying this Business Profile.`),
        { status: 403, code: "permission_denied" }
      );
    }
  }

  return {
    organizationId,
    locationDoc,
    accountDoc,
    accountId: locationDoc.accountId,
    locationId: locationDoc.locationId
  };
}

export async function notifyWorkspaceNewReviews(dbInstance, { organizationId, locationId, locationTitle, newReviews = [] }) {
  if (!newReviews.length) return 0;
  const db = dbInstance || (await getDefaultDb());

  const settings = await db.collection("gmb_settings").findOne({ organizationId });
  if (settings && settings.notifyOnNewReviews === false) return 0;

  const memberships = await db
    .collection("organization_memberships")
    .find({ organizationId, status: /^active$/i })
    .toArray();
  const recipientUserIds = memberships.length
    ? memberships.map((m) => m.userId).filter(Boolean)
    : [];

  if (!recipientUserIds.length) return 0;

  const now = new Date();
  const docs = [];
  for (const rev of newReviews.slice(0, 10)) {
    const rating = starRatingToNumber(rev.starRating);
    const sensitive = isSensitiveReview(rev);
    for (const userId of recipientUserIds) {
      const notifId = `notif_gmb_${crypto.randomUUID()}`;
      docs.push({
        _id: notifId,
        id: notifId,
        organizationId,
        userId,
        kind: "gmb_review",
        type: sensitive.flagged ? "gmb_review_flagged" : "gmb_review_new",
        severity: sensitive.flagged ? "warning" : "info",
        title: sensitive.flagged
          ? `Action needed: ${rating}★ review on ${locationTitle}`
          : `New ${rating}★ Google review on ${locationTitle}`,
        message: `${rev.reviewer?.displayName || "Customer"}: "${String(rev.comment || "Left a star rating").slice(0, 140)}"`,
        link: `/gmb?tab=reviews&location=${encodeURIComponent(locationId)}`,
        readAt: null,
        createdAt: now
      });
    }
  }
  if (docs.length) {
    await db.collection("workspace_notifications").insertMany(docs).catch(async () => {
      for (const d of docs) await db.collection("workspace_notifications").insertOne(d);
    });
  }
  return docs.length;
}

export async function syncGmbAccount(
  dbInstance,
  accountDoc,
  {
    request = businessRequest,
    refresh = null,
    includeVoiceState = true,
    includeReviews = true,
    includePosts = true,
    includePerformance = true
  } = {}
) {
  const db = dbInstance || (await getDefaultDb());
  const organizationId = String(accountDoc.organizationId || accountDoc.userId || "").trim();
  const accountDbId = String(accountDoc._id);
  const googleEmail = accountDoc.googleProfile?.email || accountDoc.name || accountDoc.providerAccountId || "";
  const refreshFn = refresh || ((acc) => refreshGoogleAccountToken(acc, { db }));
  const nowIso = new Date().toISOString();

  const summary = {
    accountDbId,
    googleEmail,
    accountsDiscovered: 0,
    locationsSynced: 0,
    reviewsSynced: 0,
    newReviewsDetected: 0,
    postsSynced: 0,
    performanceSynced: 0,
    partialErrors: [],
    status: "success"
  };

  let discovery;
  try {
    const callRes = await authorizedBusinessCall(accountDoc, refreshFn, (token) => businessLocations(token, request));
    discovery = callRes;
  } catch (err) {
    const nextConnStatus =
      err?.code === "unauthorized"
        ? "reconnect_required"
        : err?.code === "approval_required"
          ? "approval_required"
          : err?.code === "permission_denied"
            ? "permission_denied"
            : accountDoc.connectionStatus || "error";

    await db.collection("accounts").updateOne(
      { _id: accountDoc._id },
      {
        $set: {
          connectionStatus: nextConnStatus,
          syncError: err?.message || "Failed to sync Google Business account.",
          updatedAt: nowIso
        }
      }
    );
    await recordGmbAuditLog(db, {
      organizationId,
      userId: accountDoc.userId,
      action: "gmb_sync_account",
      status: "failed",
      error: err?.message,
      metadata: { accountDbId, code: err?.code }
    });
    throw err;
  }

  const token = discovery.token;
  const { accounts = [], locations = [], partialErrors = [] } = discovery.result;
  summary.accountsDiscovered = accounts.length;
  summary.partialErrors.push(...partialErrors);

  const discoveredIds = new Set();

  for (const loc of locations) {
    discoveredIds.add(loc.locationId);

    let voiceState = null;
    let verifications = [];
    if (includeVoiceState) {
      try {
        voiceState = await getVoiceOfMerchantState(token, loc.locationId, request);
      } catch (err) {
        summary.partialErrors.push({
          scope: "verification",
          locationId: loc.locationId,
          code: err?.code || "unavailable",
          message: err?.message || "VoiceOfMerchantState unavailable"
        });
      }
      try {
        verifications = await listLocationVerifications(token, loc.locationId, request);
      } catch {
        verifications = [];
      }
    }

    const derivedStatus = deriveLocationStatus(loc.raw, voiceState, verifications);
    const addr = loc.raw?.storefrontAddress || {};
    const formattedAddress = [
      ...(addr.addressLines || []),
      addr.locality,
      addr.administrativeArea,
      addr.postalCode,
      addr.regionCode
    ].filter(Boolean).join(", ");

    const locationRecord = {
      organizationId,
      userId: accountDoc.userId || null,
      accountDbId,
      googleEmail,
      accountId: loc.accountId,
      accountName: loc.accountName,
      accountRole: loc.accountRole,
      accountType: loc.accountType,
      locationId: loc.locationId,
      title: loc.title || loc.raw?.title || "Untitled Business",
      storeCode: loc.raw?.storeCode || "",
      primaryCategory: loc.raw?.categories?.primaryCategory?.displayName || "",
      primaryCategoryId: loc.raw?.categories?.primaryCategory?.name || "",
      additionalCategories: (loc.raw?.categories?.additionalCategories || []).map((c) => ({
        name: c.name || "",
        displayName: c.displayName || ""
      })),
      description: loc.raw?.profile?.description || "",
      primaryPhone: loc.raw?.phoneNumbers?.primaryPhone || "",
      websiteUri: loc.raw?.websiteUri || "",
      formattedAddress,
      storefrontAddress: loc.raw?.storefrontAddress || null,
      serviceArea: loc.raw?.serviceArea || null,
      regularHours: loc.raw?.regularHours || null,
      specialHours: loc.raw?.specialHours || null,
      openInfo: loc.raw?.openInfo || null,
      metadata: loc.raw?.metadata || null,
      serviceItems: loc.raw?.serviceItems || [],
      labels: loc.raw?.labels || [],
      voiceOfMerchantState: voiceState,
      verifications,
      status: derivedStatus.code,
      statusLabel: derivedStatus.label,
      verified: derivedStatus.verified,
      statusRecovery: derivedStatus.recovery || null,
      stale: false,
      staleAt: null,
      lastSyncedAt: nowIso,
      updatedAt: nowIso
    };

    const existingLoc = await db.collection("gmb_locations").findOne(
      { organizationId, locationId: loc.locationId },
      { projection: { accountDbId: 1 } }
    );
    const preservedAccountIds = Array.from(new Set([
      accountDbId,
      ...(existingLoc?.accountDbId ? [String(existingLoc.accountDbId)] : [])
    ]));
    await db.collection("gmb_locations").updateOne(
      { organizationId, locationId: loc.locationId },
      { $set: locationRecord, $addToSet: { accountDbIds: { $each: preservedAccountIds } }, $setOnInsert: { createdAt: nowIso } },
      { upsert: true }
    );
    summary.locationsSynced += 1;

    // Reviews sync (paginated)
    if (includeReviews) {
      try {
        const newReviews = [];
        let pageToken = "";
        let pages = 0;
        let avgRating = null;
        let totalReviewCount = 0;
        do {
          const revRes = await listLocationReviews(token, loc.accountId, loc.locationId, { pageSize: 50, pageToken }, request);
          if (revRes.averageRating !== null) avgRating = revRes.averageRating;
          if (revRes.totalReviewCount) totalReviewCount = revRes.totalReviewCount;

          for (const rev of revRes.reviews || []) {
            const reviewId = rev.reviewId || String(rev.name || "").split("/").pop();
            if (!reviewId) continue;
            const existing = await db.collection("gmb_reviews").findOne({
              organizationId,
              locationId: loc.locationId,
              reviewId
            });
            const ratingNum = starRatingToNumber(rev.starRating);
            const sensitive = isSensitiveReview(rev);
            await db.collection("gmb_reviews").updateOne(
              { organizationId, locationId: loc.locationId, reviewId },
              {
                $set: {
                  organizationId,
                  accountDbId,
                  accountId: loc.accountId,
                  locationId: loc.locationId,
                  locationTitle: locationRecord.title,
                  reviewId,
                  name: rev.name || `${loc.accountId}/${loc.locationId}/reviews/${reviewId}`,
                  reviewer: rev.reviewer || { displayName: "Google User" },
                  starRating: rev.starRating || "STAR_RATING_UNSPECIFIED",
                  rating: ratingNum,
                  comment: rev.comment || "",
                  createTime: rev.createTime || nowIso,
                  updateTime: rev.updateTime || rev.createTime || nowIso,
                  reviewReply: rev.reviewReply || null,
                  replied: Boolean(rev.reviewReply?.comment),
                  flaggedForHumanReview: sensitive.flagged,
                  flagReasons: sensitive.reasons,
                  syncedAt: nowIso
                },
                $setOnInsert: { firstSeenAt: nowIso }
              },
              { upsert: true }
            );
            summary.reviewsSynced += 1;
            if (!existing && !rev.reviewReply?.comment) {
              newReviews.push(rev);
            }
          }
          pageToken = revRes.nextPageToken || "";
          pages += 1;
        } while (pageToken && pages < 10);

        await db.collection("gmb_locations").updateOne(
          { organizationId, locationId: loc.locationId },
          {
            $set: {
              averageRating: avgRating,
              totalReviewCount
            }
          }
        );

        if (newReviews.length) {
          summary.newReviewsDetected += newReviews.length;
          await notifyWorkspaceNewReviews(db, {
            organizationId,
            locationId: loc.locationId,
            locationTitle: locationRecord.title,
            newReviews
          });
        }
      } catch (err) {
        summary.partialErrors.push({
          scope: "reviews",
          locationId: loc.locationId,
          code: err?.code || "unavailable",
          message: err?.message || "Failed to sync reviews"
        });
      }
    }

    // Local Posts sync
    if (includePosts) {
      try {
        let pageToken = "";
        let pages = 0;
        do {
          const postRes = await listLocalPosts(token, loc.accountId, loc.locationId, { pageSize: 50, pageToken }, request);
          for (const p of postRes.localPosts || []) {
            const postId = String(p.name || "").split("/").pop();
            if (!postId) continue;
            await db.collection("gmb_posts").updateOne(
              { organizationId, locationId: loc.locationId, postId },
              {
                $set: {
                  organizationId,
                  accountDbId,
                  accountId: loc.accountId,
                  locationId: loc.locationId,
                  locationTitle: locationRecord.title,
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
                  updateTime: p.updateTime || p.createTime || nowIso,
                  syncedAt: nowIso
                },
                $setOnInsert: { firstSeenAt: nowIso }
              },
              { upsert: true }
            );
            summary.postsSynced += 1;
          }
          pageToken = postRes.nextPageToken || "";
          pages += 1;
        } while (pageToken && pages < 5);
      } catch (err) {
        summary.partialErrors.push({
          scope: "posts",
          locationId: loc.locationId,
          code: err?.code || "unavailable",
          message: err?.message || "Failed to sync local posts"
        });
      }
    }

    // Performance metrics sync (last 30d)
    if (includePerformance) {
      try {
        const perf = await fetchLocationPerformance(token, loc.locationId, {}, request);
        await db.collection("gmb_performance").updateOne(
          { organizationId, locationId: loc.locationId, periodKey: "last_30d" },
          {
            $set: {
              organizationId,
              accountDbId,
              locationId: loc.locationId,
              locationTitle: locationRecord.title,
              periodKey: "last_30d",
              range: perf.range,
              totals: perf.totals,
              daily: perf.daily,
              reportingDelayNote: perf.reportingDelayNote,
              syncedAt: nowIso
            }
          },
          { upsert: true }
        );
        summary.performanceSynced += 1;
      } catch (err) {
        summary.partialErrors.push({
          scope: "performance",
          locationId: loc.locationId,
          code: err?.code || "unavailable",
          message: err?.message || "Performance metrics unavailable"
        });
      }
    }
  }

  // Prune / mark stale locations for this account ONLY when discovery had no account-level errors
  summary.staleLocationsPruned = 0;
  if ((partialErrors || []).length === 0) {
    const discoveredList = Array.from(discoveredIds);
    const missingLocations = await db
      .collection("gmb_locations")
      .find({
        organizationId,
        stale: { $ne: true },
        $or: [{ accountDbId }, { accountDbIds: accountDbId }],
        ...(discoveredList.length > 0 ? { locationId: { $nin: discoveredList } } : {})
      })
      .toArray();
    for (const staleLoc of missingLocations) {
      const remainingIds = (Array.isArray(staleLoc.accountDbIds) ? staleLoc.accountDbIds.map(String) : []).filter(
        (id) => id !== accountDbId
      );
      if (remainingIds.length > 0) {
        await db.collection("gmb_locations").updateOne(
          { _id: staleLoc._id },
          {
            $set: {
              accountDbIds: remainingIds,
              ...(String(staleLoc.accountDbId) === accountDbId ? { accountDbId: remainingIds[0] } : {}),
              updatedAt: nowIso
            }
          }
        );
      } else {
        await db.collection("gmb_locations").updateOne(
          { _id: staleLoc._id },
          {
            $set: {
              stale: true,
              staleAt: nowIso,
              status: "removed",
              statusLabel: "Removed from Google",
              accountDbIds: [],
              updatedAt: nowIso
            }
          }
        );
        summary.staleLocationsPruned += 1;
      }
    }
  }

  const nextConnectionStatus = accounts.length === 0 ? "no_profiles" : "active";
  const hasPartialErrors = summary.partialErrors.length > 0;
  summary.status = hasPartialErrors ? "partial" : "success";

  const accountUpdate = {
    googleBusinessAccounts: accounts,
    connectionStatus: nextConnectionStatus,
    syncError: hasPartialErrors
      ? `Partial sync: ${summary.partialErrors.length} item(s) could not be fetched (${summary.partialErrors[0]?.message || ""})`
      : null,
    updatedAt: nowIso
  };
  if (!hasPartialErrors) {
    accountUpdate.lastSyncedAt = nowIso;
  } else {
    accountUpdate.lastPartialSyncAt = nowIso;
  }

  await db.collection("accounts").updateOne({ _id: accountDoc._id }, { $set: accountUpdate });
  await recordGmbAuditLog(db, {
    organizationId,
    userId: accountDoc.userId,
    action: "gmb_sync_account",
    status: summary.status,
    metadata: {
      accountDbId,
      accountsDiscovered: summary.accountsDiscovered,
      locationsSynced: summary.locationsSynced,
      reviewsSynced: summary.reviewsSynced,
      postsSynced: summary.postsSynced,
      performanceSynced: summary.performanceSynced,
      partialErrorCount: summary.partialErrors.length
    }
  });

  return summary;
}

export async function enqueueGmbSyncJob(
  dbInstance,
  { organizationId, accountDbId, kind = "full_sync", payload = {}, dedupeKey = null }
) {
  const db = dbInstance || (await getDefaultDb());
  const key = dedupeKey || `${kind}:${accountDbId}`;
  const existing = await db.collection("gmb_sync_jobs").findOne({
    organizationId,
    dedupeKey: key,
    status: { $in: ["pending", "processing"] }
  });
  if (existing) return { job: existing, deduplicated: true };

  const now = new Date();
  const job = {
    jobId: `gmb_job_${crypto.randomUUID()}`,
    organizationId,
    accountDbId: String(accountDbId),
    kind,
    dedupeKey: key,
    payload,
    status: "pending",
    attempts: 0,
    maxAttempts: 5,
    availableAt: now,
    error: null,
    result: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
  await db.collection("gmb_sync_jobs").insertOne(job);
  return { job, deduplicated: false };
}

export async function scheduleGmbSync(dbInstance = null) {
  const db = dbInstance || (await getDefaultDb());
  const accounts = await db
    .collection("accounts")
    .find({ platform: "gmb", connectionStatus: { $nin: ["disconnected", "reconnect_required"] } })
    .toArray();

  const cutoff = Date.now() - 30 * 60 * 1000;
  const orgEligibleCache = new Map();
  let enqueued = 0;
  for (const acc of accounts) {
    const lastSync = acc.lastSyncedAt ? Date.parse(acc.lastSyncedAt) : 0;
    if (lastSync && lastSync > cutoff) continue;
    const organizationId = String(acc.organizationId || acc.userId || "").trim();
    if (!organizationId) continue;

    if (!orgEligibleCache.has(organizationId)) {
      const [org, settings] = await Promise.all([
        db.collection("organizations").findOne({ organizationId }, { projection: { status: 1 } }),
        db.collection("gmb_settings").findOne({ organizationId }, { projection: { autoSyncEnabled: 1 } })
      ]);
      const orgActive = Boolean(org && /^active$/i.test(org.status || ""));
      const autoSyncEnabled = settings?.autoSyncEnabled !== false;
      orgEligibleCache.set(organizationId, orgActive && autoSyncEnabled);
    }
    if (!orgEligibleCache.get(organizationId)) continue;

    const { deduplicated } = await enqueueGmbSyncJob(db, {
      organizationId,
      accountDbId: String(acc._id),
      kind: "full_sync",
      dedupeKey: `scheduled:${acc._id}`
    });
    if (!deduplicated) enqueued += 1;
  }
  return { enqueued };
}

export async function runGmbSyncJob({ db: dbOverride = null, request = businessRequest, refresh = null } = {}) {
  const db = dbOverride || (await getDefaultDb());
  const jobs = db.collection("gmb_sync_jobs");
  const lease = crypto.randomUUID();
  const now = new Date();

  const job = await jobs.findOneAndUpdate(
    {
      $or: [
        { status: "pending", availableAt: { $lte: now } },
        { status: "processing", leaseUntil: { $lte: now } }
      ]
    },
    {
      $set: {
        status: "processing",
        lease,
        leaseUntil: new Date(now.getTime() + 10 * 60 * 1000),
        updatedAt: now.toISOString()
      },
      $inc: { attempts: 1 }
    },
    { sort: { availableAt: 1 }, returnDocument: "after" }
  );

  if (!job) return false;
  const filter = { _id: job._id, lease };

  try {
    const org = await db.collection("organizations").findOne(
      { organizationId: job.organizationId },
      { projection: { status: 1 } }
    );
    if (org && !/^active$/i.test(org.status || "")) {
      await jobs.updateOne(filter, {
        $set: { status: "dead", error: "Organization is suspended or inactive.", updatedAt: new Date().toISOString() },
        $unset: { lease: "", leaseUntil: "" }
      });
      return true;
    }

    const idCandidates = [String(job.accountDbId)];
    if (ObjectId.isValid(job.accountDbId)) {
      try { idCandidates.push(new ObjectId(job.accountDbId)); } catch {}
    }
    const rawAccount = await db.collection("accounts").findOne({
      _id: { $in: idCandidates },
      platform: "gmb",
      $or: [
        { organizationId: job.organizationId },
        { userId: job.organizationId, organizationId: { $exists: false } },
        { userId: job.organizationId, organizationId: null }
      ]
    });
    if (!rawAccount || rawAccount.connectionStatus === "disconnected") {
      await jobs.updateOne(filter, {
        $set: { status: "dead", error: "Connected Google account no longer exists or was disconnected.", updatedAt: new Date().toISOString() },
        $unset: { lease: "", leaseUntil: "" }
      });
      return true;
    }

    const accountDoc = decryptAccountForGmb(rawAccount);
    const result = await syncGmbAccount(db, accountDoc, {
      request,
      refresh,
      includeReviews: job.payload?.includeReviews !== false,
      includePosts: job.payload?.includePosts !== false,
      includePerformance: job.payload?.includePerformance !== false,
      includeVoiceState: job.payload?.includeVoiceState !== false
    });

    await jobs.updateOne(filter, {
      $set: {
        status: result.status === "partial" ? "partial" : "done",
        result,
        error: result.partialErrors?.length ? result.partialErrors[0]?.message : null,
        updatedAt: new Date().toISOString()
      },
      $unset: { lease: "", leaseUntil: "" }
    });
  } catch (err) {
    const nonRetryable = ["unauthorized", "approval_required", "permission_denied", "validation_error"].includes(err?.code);
    const attempts = Number(job.attempts || 1);
    const maxAttempts = Number(job.maxAttempts || 5);
    const nextStatus = nonRetryable || attempts >= maxAttempts ? "dead" : "pending";
    const delaySeconds = err?.retryAfterSeconds
      ? Math.min(3600, Number(err.retryAfterSeconds))
      : Math.min(3600, 30 * 2 ** attempts);

    await jobs.updateOne(filter, {
      $set: {
        status: nextStatus,
        error: String(err?.message || "Sync job failed").slice(0, 500),
        errorCode: err?.code || "unavailable",
        availableAt: new Date(Date.now() + delaySeconds * 1000),
        updatedAt: new Date().toISOString()
      },
      $unset: { lease: "", leaseUntil: "" }
    });
  }
  return true;
}

export async function retryDeadGmbJob(dbInstance, organizationId, jobId) {
  const db = dbInstance || (await getDefaultDb());
  const now = new Date();
  const res = await db.collection("gmb_sync_jobs").findOneAndUpdate(
    { organizationId, jobId, status: { $in: ["dead", "partial"] } },
    {
      $set: {
        status: "pending",
        attempts: 0,
        error: null,
        availableAt: now,
        updatedAt: now.toISOString()
      },
      $unset: { lease: "", leaseUntil: "" }
    },
    { returnDocument: "after" }
  );
  return res || null;
}
