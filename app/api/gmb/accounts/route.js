import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { revokeProviderToken, auditSocialConnection } from "@/lib/security/socialIntegration";
import { decryptSecret, isEncryptedValue } from "@/lib/security/crypto";
import { GBP_OAUTH_SCOPE, GBP_OFFICIAL_SETUP_URL, GBP_OFFICIAL_MANAGE_URL } from "@/lib/googleBusiness.mjs";
import {
  getTenantGmbAccounts,
  recordGmbAuditLog,
  resolveTenantOrgId,
  sanitizeGmbAccountForClient,
  syncGmbAccount
} from "@/lib/gmbSync.mjs";
import { serverCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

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

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;

  const db = (await clientPromise).db("postfly");
  const organizationId = resolveTenantOrgId(auth);
  const url = new URL(req.url);
  const liveRefresh = url.searchParams.get("refresh") === "true";

  const connected = await getTenantGmbAccounts(db, auth);
  const errors = [];

  if (liveRefresh) {
    for (const acc of connected) {
      try {
        await syncGmbAccount(db, acc, {
          includeVoiceState: true,
          includeReviews: true,
          includePosts: true,
          includePerformance: true
        });
      } catch (err) {
        errors.push({
          account: acc.googleProfile?.email || acc.providerAccountId || acc.name,
          code: err?.code || "unavailable",
          message: err?.message || "Failed to sync Google Business account."
        });
      }
    }
  }

  const refreshedAccounts = liveRefresh ? await getTenantGmbAccounts(db, auth) : connected;
  const storedLocations = await db
    .collection("gmb_locations")
    .find({ organizationId, stale: { $ne: true } })
    .sort({ verified: -1, title: 1 })
    .toArray();

  const countByAccountDbId = new Map();
  for (const loc of storedLocations) {
    const ids = new Set([
      ...(loc.accountDbId ? [String(loc.accountDbId)] : []),
      ...(Array.isArray(loc.accountDbIds) ? loc.accountDbIds.map(String) : [])
    ]);
    for (const key of ids) {
      countByAccountDbId.set(key, (countByAccountDbId.get(key) || 0) + 1);
    }
  }

  const accounts = refreshedAccounts.map((acc) => {
    const safe = sanitizeGmbAccountForClient(acc, countByAccountDbId.get(String(acc._id)) || 0);
    return {
      ...safe,
      dbId: safe.id,
      accountId: safe.googleBusinessAccounts?.[0]?.name || `accounts/${safe.id}`,
      accountName: safe.displayName || safe.email,
      googleEmail: safe.email
    };
  });

  // Also check workspace YouTube & Google Ads separation status (without assuming sign-in grants GBP)
  const [youtubeCount, googleAdsConn] = await Promise.all([
    db.collection("accounts").countDocuments({
      platform: "youtube",
      $or: [{ organizationId }, { userId: auth.userId, organizationId: { $exists: false } }]
    }),
    db.collection("google_ads_connections").findOne({ organizationId })
  ]);

  const locations = storedLocations.map((loc) => ({
    locationId: loc.locationId,
    accountId: loc.accountId,
    accountName: loc.accountName || loc.accountId,
    accountRole: loc.accountRole || null,
    accountDbId: loc.accountDbId,
    accountDbIds: Array.isArray(loc.accountDbIds) ? loc.accountDbIds : (loc.accountDbId ? [String(loc.accountDbId)] : []),
    googleEmail: loc.googleEmail || "",
    title: loc.title || "Untitled Business",
    storeCode: loc.storeCode || "",
    category: loc.primaryCategory || "",
    primaryCategoryId: loc.primaryCategoryId || "",
    additionalCategories: loc.additionalCategories || [],
    description: loc.description || "",
    city: loc.storefrontAddress?.locality || "",
    address: loc.formattedAddress || "",
    storefrontAddress: loc.storefrontAddress || null,
    serviceArea: loc.serviceArea || null,
    phone: loc.primaryPhone || "",
    website: loc.websiteUri || "",
    rating: loc.averageRating ?? null,
    reviewCount: loc.totalReviewCount ?? 0,
    verified: Boolean(loc.verified),
    status: loc.status || "created",
    statusLabel: loc.statusLabel || "Created",
    statusRecovery: loc.statusRecovery || null,
    hasPendingEdits: Boolean(loc.metadata?.hasPendingEdits),
    hasGoogleUpdated: Boolean(loc.metadata?.hasGoogleUpdated),
    mapsUrl: loc.metadata?.mapsUri || "",
    newReviewUri: loc.metadata?.newReviewUri || "",
    placeId: loc.metadata?.placeId || "",
    regularHours: loc.regularHours?.periods || [],
    specialHours: loc.specialHours?.specialHourPeriods || [],
    openInfo: loc.openInfo || null,
    voiceOfMerchantState: loc.voiceOfMerchantState || null,
    verifications: loc.verifications || [],
    lastSyncedAt: loc.lastSyncedAt || null
  }));

  return json({
    accounts,
    locations,
    errors,
    totalAccounts: accounts.length,
    totalLocations: locations.length,
    scopeSeparation: {
      googleBusinessProfile: {
        requiredScope: GBP_OAUTH_SCOPE,
        connectedAccounts: accounts.length,
        note: "Google sign-in for Postflyr does not grant Google Business Profile access. Explicit business.manage OAuth consent is required."
      },
      googleAds: {
        requiredScope: "https://www.googleapis.com/auth/adwords",
        connected: Boolean(googleAdsConn),
        note: "Google Ads uses a separate adwords scope and developer token."
      },
      youtube: {
        requiredScope: "https://www.googleapis.com/auth/youtube.upload",
        connectedChannels: youtubeCount,
        note: "YouTube channels use separate YouTube Data API scopes."
      }
    },
    links: {
      officialSetupUrl: GBP_OFFICIAL_SETUP_URL,
      officialManageUrl: GBP_OFFICIAL_MANAGE_URL
    }
  });
}

export async function DELETE(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!isValidOrigin(req)) return json({ error: "Invalid request origin." }, 403);

  const body = await req.json().catch(() => ({}));
  const dbId = String(body?.dbId || "").trim();
  const revokeAtGoogle = body?.revokeAtGoogle !== false;
  if (!dbId) return json({ error: "dbId is required." }, 400);

  const db = (await clientPromise).db("postfly");
  const organizationId = resolveTenantOrgId(auth);
  const gmbAccounts = await getTenantGmbAccounts(db, auth, { includeDisconnected: true });
  const target = gmbAccounts.find((a) => String(a._id) === dbId);
  if (!target) return json({ error: "Google Business account not found in this workspace." }, 404);

  // Check if any sibling Google/YouTube account shares the same refresh token before upstream revocation
  const siblings = await db.collection("accounts").find({
    platform: { $in: ["gmb", "youtube", "google"] },
    $or: [{ organizationId }, { userId: auth.userId, organizationId: { $exists: false } }]
  }).toArray();
  let targetRefresh = "";
  try {
    targetRefresh = target.refreshToken
      ? (isEncryptedValue(target.refreshToken) ? decryptSecret(target.refreshToken) : String(target.refreshToken))
      : "";
  } catch {
    targetRefresh = "";
  }
  const hasSharedToken = Boolean(targetRefresh) && siblings.some((s) => {
    if (String(s._id) === String(target._id) || !s.refreshToken) return false;
    try {
      const sibRefresh = decryptSecret(s.refreshToken);
      return Boolean(sibRefresh) && sibRefresh === targetRefresh;
    } catch {
      return false;
    }
  });

  let revokeResult = { revokedAtProvider: false, reason: "Skipped by request" };
  if (revokeAtGoogle) {
    revokeResult = await revokeProviderToken(target, { hasSharedToken });
  }

  // Preserve ownership & location/review/audit history while clearing OAuth tokens
  const nowIso = new Date().toISOString();
  await db.collection("accounts").updateOne(
    { _id: target._id },
    {
      $set: {
        connectionStatus: "disconnected",
        disconnectedAt: nowIso,
        disconnectedBy: auth.userId,
        syncError: "Account disconnected by workspace administrator. Reconnect to resume syncing.",
        updatedAt: nowIso
      },
      $unset: {
        accessToken: "",
        refreshToken: "",
        tokenExpiresAt: ""
      }
    }
  );

  await auditSocialConnection({
    action: "disconnect",
    userId: auth.userId,
    organizationId,
    platform: "gmb",
    accountName: target.googleProfile?.email || target.providerAccountId,
    providerAccountId: target.providerAccountId,
    details: { revokedAtProvider: revokeResult.revokedAtProvider, historyPreserved: true }
  });

  await recordGmbAuditLog(db, {
    organizationId,
    userId: auth.userId,
    action: "google_account_disconnected",
    status: "success",
    metadata: {
      email: target.googleProfile?.email || target.providerAccountId,
      revokedAtProvider: revokeResult.revokedAtProvider,
      historyPreserved: true
    }
  });

  try {
    serverCache.revalidateTag("accounts");
    serverCache.revalidateTag(`user:${auth.userId}`);
  } catch {}

  return json({
    success: true,
    historyPreserved: true,
    revokedAtProvider: Boolean(revokeResult.revokedAtProvider),
    revokeNote: revokeResult.reason || null
  });
}
