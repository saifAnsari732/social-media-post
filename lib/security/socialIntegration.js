import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { encryptSecret, decryptSecret, generateSecureToken, isEncryptedValue } from "./crypto";
import { logSecurityEvent } from "./rateLimit";
import { serverCache } from "@/lib/cache";

/**
 * Postflyr Centralized Social Integration Service (Module 3)
 * - Server-side OAuth state + PKCE (S256) generation and single-use validation
 * - AES-256-GCM encryption at rest for all OAuth access & refresh tokens
 * - Strict client sanitization (NEVER returns tokens to frontend JavaScript)
 * - Provider token revocation on disconnect (Meta, Google/YouTube, Twitter/X)
 * - Full audit logging for connect, disconnect, and token expiry events
 */

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

/**
 * Generates cryptographic OAuth state + PKCE (S256) verifier/challenge and persists server-side.
 */
export async function createOAuthState({ userId, organizationId, provider, returnTo = null }) {
  const db = await getDb();
  const stateToken = generateSecureToken(32);
  const codeVerifier = generateSecureToken(48); // 64 chars base64url (RFC 7636 compliant)
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const now = Date.now();
  await db.collection("oauth_states").insertOne({
    stateToken,
    userId,
    organizationId: organizationId || null,
    provider,
    returnTo,
    codeVerifierEncrypted: encryptSecret(codeVerifier),
    used: false,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + OAUTH_STATE_TTL_MS).toISOString()
  });

  return {
    stateToken,
    codeChallenge,
    codeChallengeMethod: "S256"
  };
}

/**
 * Validates and consumes a single-use server-side OAuth state token.
 * Prevents OAuth CSRF and cross-account hijacking.
 */
export async function consumeOAuthState(stateToken, expectedProvider = null) {
  if (!stateToken || typeof stateToken !== "string") {
    throw new Error("Missing OAuth state parameter.");
  }

  const db = await getDb();
  const record = await db.collection("oauth_states").findOne({ stateToken });
  if (!record) {
    throw new Error("Invalid or unknown OAuth state token.");
  }
  if (record.used) {
    throw new Error("OAuth state token has already been used (replay blocked).");
  }
  if (new Date(record.expiresAt) < new Date()) {
    throw new Error("OAuth state token has expired. Please restart connection.");
  }

  // Allow facebook/instagram & google/youtube/gmb shared callbacks
  if (expectedProvider && record.provider !== expectedProvider) {
    const metaGroup = new Set(["facebook", "instagram", "meta_ads", "facebook_ads"]);
    const googleGroup = new Set(["google", "gmb", "youtube"]);
    const sameGroup =
      (metaGroup.has(record.provider) && metaGroup.has(expectedProvider)) ||
      (googleGroup.has(record.provider) && googleGroup.has(expectedProvider));
    if (!sameGroup) {
      throw new Error("OAuth provider mismatch in state token.");
    }
  }

  const consumeRes = await db.collection("oauth_states").updateOne(
    { stateToken, used: false },
    { $set: { used: true, usedAt: new Date().toISOString() } }
  );
  if (!consumeRes || consumeRes.modifiedCount === 0) {
    throw new Error("OAuth state token has already been used (replay blocked).");
  }

  return {
    userId: record.userId,
    organizationId: record.organizationId,
    provider: record.provider,
    returnTo: record.returnTo,
    codeVerifier: record.codeVerifierEncrypted ? decryptSecret(record.codeVerifierEncrypted) : null
  };
}

/**
 * Encrypts all sensitive OAuth tokens on an account document before DB write.
 */
export function encryptAccountTokens(accountDoc) {
  const out = { ...accountDoc };
  if (out.accessToken && !isEncryptedValue(out.accessToken)) {
    out.accessToken = encryptSecret(out.accessToken);
  }
  if (out.refreshToken && !isEncryptedValue(out.refreshToken)) {
    out.refreshToken = encryptSecret(out.refreshToken);
  }
  if (out.pageAccessToken && !isEncryptedValue(out.pageAccessToken)) {
    out.pageAccessToken = encryptSecret(out.pageAccessToken);
  }
  if (out.shortToken && !isEncryptedValue(out.shortToken)) {
    out.shortToken = encryptSecret(out.shortToken);
  }
  out.tokensEncrypted = true;
  return out;
}

/**
 * Decrypts OAuth tokens for server-side platform API calls ONLY.
 */
export function decryptAccountTokens(accountDoc) {
  if (!accountDoc) return accountDoc;
  const out = { ...accountDoc };
  try {
    if (out.accessToken) out.accessToken = decryptSecret(out.accessToken);
    if (out.refreshToken) out.refreshToken = decryptSecret(out.refreshToken);
    if (out.pageAccessToken) out.pageAccessToken = decryptSecret(out.pageAccessToken);
    if (out.shortToken) out.shortToken = decryptSecret(out.shortToken);
  } catch (err) {
    console.error("[SocialIntegration] Token decryption error for account:", out._id || out.providerAccountId);
    out.accessToken = "";
    out.refreshToken = "";
    out.pageAccessToken = "";
    out.shortToken = "";
    out.decryptionFailed = true;
  }
  return out;
}

/**
 * Strips ALL OAuth tokens & raw credential payloads before sending to frontend JS.
 */
export function sanitizeAccountForClient(accountDoc) {
  if (!accountDoc) return null;
  const {
    accessToken,
    refreshToken,
    pageAccessToken,
    shortToken,
    raw,
    ...safe
  } = accountDoc;

  const expiresAt = safe.tokenExpiresAt || safe.expiresAt || null;
  const isExpired = expiresAt ? new Date(expiresAt) < new Date() : false;

  return {
    ...safe,
    tokenStatus: safe.decryptionFailed || !accessToken ? "reconnect" : isExpired ? "expired" : "valid",
    tokenEncryptedAtRest: Boolean(accountDoc.tokensEncrypted || isEncryptedValue(accessToken))
  };
}

/**
 * Revokes provider OAuth credentials where supported by the upstream platform.
 */
export async function revokeProviderToken(accountDoc, { hasSharedToken = false } = {}) {
  if (hasSharedToken) {
    return {
      revokedAtProvider: false,
      reason: "Skipped upstream revocation because another connected channel shares this authorization."
    };
  }
  const decrypted = decryptAccountTokens(accountDoc);
  const token = decrypted?.accessToken || decrypted?.refreshToken;
  if (!token || token === "demo-token") {
    return { revokedAtProvider: false, reason: "No live token to revoke" };
  }

  try {
    const platform = String(decrypted.platform || "").toLowerCase();
    if (platform === "facebook" || platform === "instagram") {
      return {
        revokedAtProvider: false,
        reason: "Meta Page tokens cannot be individually revoked without revoking the entire user app grant. Remove the app in Meta Business Integrations to revoke all Pages."
      };
    }
    if (platform === "youtube" || platform === "google" || platform === "gmb") {
      const res = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      });
      return { revokedAtProvider: res.ok, status: res.status };
    }
    if (platform === "twitter" || platform === "x") {
      const clientId = process.env.TWITTER_CLIENT_ID || "";
      const clientSecret = process.env.TWITTER_CLIENT_SECRET || "";
      if (clientId && clientSecret) {
        const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
        const res = await fetch("https://api.twitter.com/2/oauth2/revoke", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${basic}`
          },
          body: new URLSearchParams({ token, client_id: clientId })
        });
        return { revokedAtProvider: res.ok, status: res.status };
      }
    }
    return { revokedAtProvider: false, reason: `Provider ${platform} does not expose a standard revoke endpoint` };
  } catch (err) {
    return { revokedAtProvider: false, reason: err?.message || "Provider revoke request failed" };
  }
}

export async function auditSocialConnection({ action, userId, organizationId, platform, accountName, providerAccountId, details = {} }) {
  await logSecurityEvent({
    type: action === "disconnect" ? "SOCIAL_ACCOUNT_DISCONNECTED" : "SOCIAL_ACCOUNT_CONNECTED",
    severity: "INFO",
    userId,
    organizationId,
    message: `Social account ${action === "disconnect" ? "disconnected" : "connected"}: ${platform} (${accountName || providerAccountId})`,
    details: { platform, accountName, providerAccountId, ...details }
  });
}

export async function getIntegrationHealthSummary(organizationId = null) {
  const db = await getDb();
  const filter = organizationId ? { organizationId } : {};
  const accounts = await db.collection("accounts").find(filter).toArray();
  const now = new Date();

  let total = accounts.length;
  let encryptedCount = 0;
  let expiredCount = 0;
  const byPlatform = {};

  for (const acc of accounts) {
    const plat = acc.platform || "unknown";
    byPlatform[plat] = (byPlatform[plat] || 0) + 1;
    if (acc.tokensEncrypted || isEncryptedValue(acc.accessToken)) {
      encryptedCount++;
    }
    const exp = acc.tokenExpiresAt || acc.expiresAt;
    if (exp && new Date(exp) < now) {
      expiredCount++;
    }
  }

  return {
    total,
    encryptedCount,
    expiredCount,
    healthyCount: Math.max(0, total - expiredCount),
    byPlatform
  };
}

/**
 * Secure Server-Side OAuth Access Token Refresh using encrypted Refresh Token.
 * - Decrypts stored refresh token strictly in memory on the server
 * - Exchanges with the official provider OAuth token endpoint
 * - Re-encrypts new accessToken & refreshToken (if rotated by provider) at rest with AES-256-GCM
 * - Audits success/failure in `security_events` without ever logging raw tokens
 */
export async function refreshSocialAccessToken(accountDoc, { includeToken = false } = {}) {
  if (!accountDoc) throw new Error("Account not found.");
  const decrypted = decryptAccountTokens(accountDoc);
  const platform = String(decrypted.platform || "").toLowerCase();
  const refreshToken = decrypted.refreshToken;
  const accessToken = decrypted.accessToken;

  let tokenResponse = null;

  if (platform === "youtube" || platform === "google" || platform === "gmb") {
    if (!refreshToken) throw new Error("No refresh token stored for Google/YouTube account.");
    const useYouTube = platform === "youtube" ? Boolean(process.env.YOUTUBE_CLIENT_ID) : !process.env.GOOGLE_CLIENT_ID;
    const clientId = useYouTube ? process.env.YOUTUBE_CLIENT_ID : process.env.GOOGLE_CLIENT_ID;
    const clientSecret = useYouTube ? process.env.YOUTUBE_CLIENT_SECRET : process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Google OAuth client credentials are not configured.");
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token"
      })
    });
    tokenResponse = await res.json();
  } else if (platform === "twitter" || platform === "x") {
    if (!refreshToken) throw new Error("No refresh token stored for X/Twitter account.");
    const clientId = process.env.TWITTER_CLIENT_ID;
    const clientSecret = process.env.TWITTER_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Twitter OAuth client credentials are not configured.");
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const res = await fetch("https://api.twitter.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basic}`
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId
      })
    });
    tokenResponse = await res.json();
  } else if (platform === "linkedin") {
    if (!refreshToken) throw new Error("No refresh token stored for LinkedIn account.");
    const clientId = process.env.LINKEDIN_CLIENT_ID;
    const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("LinkedIn OAuth client credentials are not configured.");
    const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret
      })
    });
    tokenResponse = await res.json();
  } else if (platform === "pinterest") {
    if (!refreshToken) throw new Error("No refresh token stored for Pinterest account.");
    const clientId = process.env.PINTEREST_CLIENT_ID;
    const clientSecret = process.env.PINTEREST_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Pinterest OAuth client credentials are not configured.");
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const res = await fetch("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basic}`
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken
      })
    });
    tokenResponse = await res.json();
  } else if (platform === "threads") {
    if (!accessToken) throw new Error("No access token stored for Threads account.");
    const res = await fetch(
      `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(accessToken)}`,
      { method: "GET", redirect: "error", signal: AbortSignal.timeout(15000) }
    );
    tokenResponse = await res.json().catch(() => ({}));
  } else if (platform === "facebook" || platform === "instagram") {
    const err = new Error("Meta Page tokens cannot be refreshed with fb_exchange_token. Reconnect your Meta account to issue a new token.");
    err.statusCode = 409;
    throw err;
  } else {
    throw new Error(`Token refresh is not supported for platform "${platform}".`);
  }

  if (!tokenResponse || tokenResponse.error || !tokenResponse.access_token) {
    await logSecurityEvent({
      type: "OAUTH_TOKEN_REFRESH_FAILED",
      severity: "MEDIUM",
      userId: accountDoc.userId || null,
      organizationId: accountDoc.organizationId || null,
      message: `OAuth token refresh failed for ${platform} (${accountDoc.name || accountDoc.providerAccountId})`,
      details: { platform, providerError: tokenResponse?.error_description || tokenResponse?.error?.message || "unknown" }
    });
    throw new Error(tokenResponse?.error_description || tokenResponse?.error?.message || "Provider rejected token refresh.");
  }

  const expiresInSec = Number(tokenResponse.expires_in) || 3600;
  const tokenExpiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

  const nowIso = new Date().toISOString();
  const updatedFields = encryptAccountTokens({
    accessToken: tokenResponse.access_token,
    ...(tokenResponse.refresh_token ? { refreshToken: tokenResponse.refresh_token } : {}),
    tokenExpiresAt,
    tokenRefreshedAt: nowIso,
    updatedAt: nowIso
  });

  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const targetId = typeof accountDoc._id === "string" && ObjectId.isValid(accountDoc._id)
    ? new ObjectId(accountDoc._id)
    : accountDoc._id;
  await db.collection("accounts").updateOne(
    { _id: targetId },
    { $set: updatedFields }
  );

  // Keep sibling channels/boards/pages sharing the same refresh grant in sync so rotated tokens stay valid.
  if (refreshToken && (accountDoc.organizationId || accountDoc.userId)) {
    const sibScope = accountDoc.organizationId
      ? { organizationId: accountDoc.organizationId, platform: accountDoc.platform, _id: { $ne: targetId } }
      : { userId: accountDoc.userId, organizationId: { $exists: false }, platform: accountDoc.platform, _id: { $ne: targetId } };
    const siblings = await db.collection("accounts").find(sibScope).toArray();
    const sharedIds = siblings
      .filter((s) => {
        const dec = decryptAccountTokens(s);
        return dec.refreshToken && dec.refreshToken === refreshToken;
      })
      .map((s) => s._id);
    if (sharedIds.length > 0) {
      await db.collection("accounts").updateMany({ _id: { $in: sharedIds } }, { $set: updatedFields });
    }
  }

  if (accountDoc.userId) serverCache.revalidateTag(`user:${accountDoc.userId}`);
  if (accountDoc.organizationId) serverCache.revalidateTag(`org:${accountDoc.organizationId}`);
  serverCache.revalidateTag("accounts");

  await logSecurityEvent({
    type: "OAUTH_TOKEN_REFRESHED",
    severity: "INFO",
    userId: accountDoc.userId || null,
    organizationId: accountDoc.organizationId || null,
    message: `OAuth access token securely refreshed & re-encrypted for ${platform}`,
    details: { platform, providerAccountId: accountDoc.providerAccountId, tokenExpiresAt }
  });

  return {
    refreshed: true,
    ...(includeToken ? { accessToken: tokenResponse.access_token } : {}),
    platform,
    tokenStatus: "valid",
    tokenExpiresAt,
    tokenEncryptedAtRest: true
  };
}
