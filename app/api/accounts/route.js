import { NextResponse } from "next/server";
import { getAccounts, getAccountById, removeAccount } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { assertTenantOwnership } from "@/lib/security/tenant";
import { isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";
import {
  auditSocialConnection,
  revokeProviderToken,
  sanitizeAccountForClient
} from "@/lib/security/socialIntegration";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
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
      pageId: a.pageId || a.providerAccountId || null,
      isVerified: a.isVerified !== undefined ? a.isVerified : true,
      location: a.location || "Public Business Location (Verified)",
      operatingHours: a.operatingHours || "Always Open (24/7 Online)",
      followers,
      followersFormatted,
      tokenStatus: a.tokenStatus,
      tokenEncryptedAtRest: a.tokenEncryptedAtRest,
      tokenExpiresAt: a.tokenExpiresAt || null,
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
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS });
  if (auth.error) return auth.error;

  const { id } = await req.json();
  if (!id) {
    return NextResponse.json({ error: "Account id is required." }, { status: 400 });
  }

  const existing = await getAccountById(id);
  if (existing) {
    try {
      await assertTenantOwnership(auth, existing, "social_account", { ip: auth.ip, userAgent: auth.userAgent });
    } catch (err) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode || 403 });
    }

    // Revoke upstream OAuth token where supported by the provider
    const revokeResult = await revokeProviderToken(existing);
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

  await removeAccount(id, auth.userId);

  serverCache.revalidateTag(`user:${auth.userId}`);
  serverCache.revalidateTag(`org:${auth.organizationId}`);
  serverCache.revalidateTag("accounts");

  return NextResponse.json({ success: true });
}
