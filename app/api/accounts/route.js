import { NextResponse } from "next/server";
import { getAccounts, getAccountById, removeAccount } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { assertTenantOwnership } from "@/lib/security/tenant";
import { isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";
import clientPromise from "@/lib/mongodb";
import { disconnectMetaDestination } from "@/lib/social/disconnect.mjs";
import {
  auditSocialConnection,
  revokeProviderToken,
  sanitizeAccountForClient
} from "@/lib/security/socialIntegration";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;

  const userId = auth.userId;
  const organizationId = auth.organizationId;
  const cacheKey = `accounts:${organizationId}:${userId}`;

  const cachedAccounts = serverCache.get(cacheKey);
  if (cachedAccounts) {
    return NextResponse.json({ accounts:cachedAccounts.filter(account=>isActiveSocialPlatform(account.platform)), cached:true }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        "X-Cache-Status": "HIT"
      }
    });
  }

  const dbAccounts = await getAccounts(userId, organizationId);

  const accounts = dbAccounts.filter(account=>isActiveSocialPlatform(account.platform)).map((rawAcc) => {
    // Strip ALL OAuth access/refresh tokens before mapping for client JS
    const a = sanitizeAccountForClient(rawAcc);
    let followers = a.followers || null;
    let followersFormatted = a.followersFormatted || null;

    if (!followersFormatted && a.followersCount !== undefined) {
      followers = a.followersCount;
      followersFormatted = a.followersCount > 1000 ? `${(a.followersCount / 1000).toFixed(1)}K` : `${a.followersCount}`;
    }

    const channelName =
      a.accountName ||
      a.name ||
      a.username ||
      (a.platform ? `${a.platform.charAt(0).toUpperCase() + a.platform.slice(1)} Channel` : "Social Channel");

    const rawHandle =
      a.handle ||
      a.username ||
      (channelName ? channelName.toLowerCase().replace(/\s+/g, "") : a.platform);

    const formattedHandle = rawHandle.startsWith("@") ? rawHandle : `@${rawHandle}`;

    return {
      _id: a._id,
      platform: a.platform,
      name: channelName,
      accountName: channelName,
      username: rawHandle.replace(/^@/, ""),
      handle: formattedHandle,
      category: a.category || (a.platform === "facebook" ? "Business & Brand Page" : a.platform === "instagram" ? "Business / Creator Profile" : "Social Profile"),
      avatar: a.avatar || a.picture || null,
      biography: a.biography || null,
      website: a.website || null,
      pageId: a.pageId || a.linkedPageId || (a.platform === "facebook" ? a.providerAccountId : null) || null,
      igUserId: a.igUserId || null,
      linkedPageId: a.linkedPageId || null,
      linkedPageName: a.linkedPageName || null,
      providerAccountId: a.providerAccountId || null,
      isVerified: a.isVerified === true,
      location: a.location || null,
      operatingHours: a.operatingHours || null,
      followers,
      followersFormatted,
      tokenStatus: a.tokenStatus,
      tokenEncryptedAtRest: a.tokenEncryptedAtRest,
      tokenExpiresAt: a.tokenExpiresAt || null,
      tasks: Array.isArray(a.tasks) ? a.tasks : null,
      grantedScopes: Array.isArray(a.grantedScopes) ? a.grantedScopes : null,
      accountType: a.accountType || null,
      isOrganization: Boolean(a.isOrganization),
      isBoard: Boolean(a.isBoard),
      boardName: a.boardName || null,
      source: a.source || "oauth",
      connectedAt: a.connectedAt
    };
  });

  serverCache.set(cacheKey, accounts, 30, [`user:${userId}`, `org:${organizationId}`, "accounts"]);

  return NextResponse.json({ accounts, cached: false }, {
    headers: {
      "Cache-Control": "private, no-cache, no-store, must-revalidate",
      "X-Cache-Status": "MISS"
    }
  });
}

export async function DELETE(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;

  const { id } = await req.json();
  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "Account id is required." }, { status: 400 });
  }
  const { ObjectId } = await import("mongodb");
  if (!ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  const existing = await getAccountById(id, { organizationId: auth.organizationId, userId: auth.userId });
  if (existing) {
    try {
      await assertTenantOwnership(auth, existing, "social_account", { ip: auth.ip, userAgent: auth.userAgent });
    } catch (err) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode || 403 });
    }

    // Avoid revoking a shared Google/Twitter/etc. token if another connected channel in this workspace still uses it.
    const workspaceAccounts = await getAccounts(auth.userId, auth.organizationId);
    const hasSharedToken = workspaceAccounts.some((other) => {
      if (String(other._id) === String(existing._id)) return false;
      const sameAccess = existing.accessToken && other.accessToken && other.accessToken === existing.accessToken;
      const sameRefresh = existing.refreshToken && other.refreshToken && other.refreshToken === existing.refreshToken;
      return Boolean(sameAccess || sameRefresh);
    });

    // Revoke upstream OAuth token where supported by the provider and unshared
    const revokeResult = await revokeProviderToken(existing, { hasSharedToken });
    await auditSocialConnection({
      action: "disconnect",
      userId: auth.userId,
      organizationId: auth.organizationId,
      platform: existing.platform,
      accountName: existing.name || existing.username,
      providerAccountId: existing.providerAccountId,
      details: revokeResult
    });
  }

  const removed = await removeAccount(id, auth.userId, auth.organizationId);
  if (!removed?.deletedCount) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  if (existing?.source === "social_oauth" && ["facebook", "instagram"].includes(existing.platform) &&
      typeof existing.providerAccountId === "string") {
    await disconnectMetaDestination((await clientPromise).db("postfly"), {
      organizationId: auth.organizationId, platform: existing.platform, providerAccountId: existing.providerAccountId
    });
  }

  serverCache.revalidateTag(`user:${auth.userId}`);
  serverCache.revalidateTag(`org:${auth.organizationId}`);
  serverCache.revalidateTag("accounts");

  return NextResponse.json({ success: true });
}
