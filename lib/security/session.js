import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { generateSecureToken, hmacSign, hmacVerify, sha256Hex, timingSafeEqualStr } from "./crypto";
import { getClientIp, getUserAgent, parseDeviceLabel, isIpBlocked, logSecurityEvent } from "./rateLimit";
import { hasPermission, isPlatformAdminRole, normalizeRole, ROLES } from "./rbac";
import { ensureUserOrganization, getOrganizationContext } from "./tenant";
import { firebaseSessionActive } from "../firebaseIdentity";
import { workspaceAccess } from "../billing/accessPolicy.mjs";

/**
 * Postflyr Server-Side Session & Request Authentication Engine
 * - HttpOnly, Secure (in prod), SameSite=Lax signed session cookie (`postfly_session`)
 * - Double-submit CSRF token cookie (`postfly_csrf`)
 * - Separate Super Admin elevated cookie (`postfly_sa_session`)
 * - Full active device tracking, expiration, single-session & logout-all-devices revocation
 * - NEVER trusts client-supplied tenant_id / organizationId
 */

export const SESSION_COOKIE_NAME = "postfly_session";
export const ACCESS_TOKEN_COOKIE_NAME = "postfly_access_token";
export const REFRESH_TOKEN_COOKIE_NAME = "postfly_refresh_token";
export const SUPER_ADMIN_COOKIE_NAME = "postfly_sa_session";
export const CSRF_COOKIE_NAME = "postfly_csrf";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const ACCESS_TOKEN_TTL_MS = 1000 * 60 * 15; // 15 minutes (short-lived)
const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days (rotating)
const SUPER_ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

function signCookieValue(sessionId, rawToken) {
  const payload = `${sessionId}.${rawToken}`;
  const sig = hmacSign(payload);
  return `${payload}.${sig}`;
}

function parseSignedCookie(cookieValue) {
  if (!cookieValue || typeof cookieValue !== "string") return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return null;
  const [sessionId, rawToken, sig] = parts;
  const payload = `${sessionId}.${rawToken}`;
  if (!hmacVerify(payload, sig)) return null;
  return { sessionId, rawToken };
}

export function getCookieFromRequest(req, name) {
  if (!req) return null;
  if (typeof req.cookies?.get === "function") {
    return req.cookies.get(name)?.value || null;
  }
  const cookieHeader = req.headers?.get?.("cookie") || "";
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function issueAccessToken({ sessionId, userId, organizationId, role, mfaVerified = false, familyId = null }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + Math.floor(ACCESS_TOKEN_TTL_MS / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "AT+JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      sid: sessionId,
      org: organizationId || null,
      role: normalizeRole(role),
      mfa: Boolean(mfaVerified),
      fam: familyId || null,
      iat: nowSec,
      exp: expSec
    })
  ).toString("base64url");
  const sig = hmacSign(`${header}.${payload}`);
  return `${header}.${payload}.${sig}`;
}

export function verifyAccessToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!hmacVerify(`${header}.${payload}`, sig)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.sub || !claims.sid || !claims.exp || claims.exp <= nowSec) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export async function createRefreshTokenRecord({ sessionId, userId, organizationId, familyId = null, generation = 1, ip = "unknown", userAgent = "unknown" }) {
  const db = await getDb();
  const fid = familyId || `fam_${Date.now().toString(36)}_${generateSecureToken(10)}`;
  const tokenId = `rt_${Date.now().toString(36)}_${generateSecureToken(10)}`;
  const rawSecret = generateSecureToken(32);
  const tokenHash = sha256Hex(rawSecret);
  const now = Date.now();

  await db.collection("refresh_tokens").insertOne({
    tokenId,
    familyId: fid,
    generation,
    sessionId,
    userId,
    organizationId: organizationId || null,
    tokenHash,
    ip,
    userAgent,
    usedAt: null,
    revokedAt: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString()
  });

  return {
    familyId: fid,
    tokenId,
    cookieValue: signCookieValue(tokenId, rawSecret),
    maxAgeSec: Math.floor(REFRESH_TOKEN_TTL_MS / 1000)
  };
}

/**
 * Rotates a refresh token & issues a fresh short-lived access token.
 * REUSE DETECTION: If a previously-used refresh token is presented again,
 * immediately revokes the ENTIRE token family AND the parent session, and logs a CRITICAL alert.
 */
export async function rotateRefreshToken(rawRefreshCookie, req) {
  const parsed = parseSignedCookie(rawRefreshCookie);
  if (!parsed) {
    return { error: "Invalid refresh token signature.", status: 401 };
  }

  const db = await getDb();
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  const record = await db.collection("refresh_tokens").findOne({ tokenId: parsed.sessionId });
  if (!record) {
    return { error: "Refresh token not found.", status: 401 };
  }

  const candidateHash = sha256Hex(parsed.rawToken);
  if (!timingSafeEqualStr(candidateHash, record.tokenHash)) {
    return { error: "Refresh token mismatch.", status: 401 };
  }

  // CRITICAL: Reuse detection — token was ALREADY rotated!
  if (record.usedAt) {
    const nowIso = new Date().toISOString();
    await Promise.all([
      db.collection("refresh_tokens").updateMany(
        { familyId: record.familyId, revokedAt: null },
        { $set: { revokedAt: nowIso, revokeReason: "REUSE_DETECTED" } }
      ),
      db.collection("sessions").updateOne(
        { sessionId: record.sessionId },
        { $set: { revokedAt: nowIso, revokeReason: "REFRESH_TOKEN_REUSE_DETECTED" } }
      )
    ]);

    await logSecurityEvent({
      type: "REFRESH_TOKEN_REUSE_DETECTED",
      severity: "CRITICAL",
      userId: record.userId,
      organizationId: record.organizationId,
      ip,
      userAgent,
      message: `Refresh token reuse detected for family ${record.familyId} (gen ${record.generation}). Entire token family and parent session revoked.`,
      details: { familyId: record.familyId, sessionId: record.sessionId, tokenId: record.tokenId }
    });

    return { error: "Refresh token reuse detected. Session has been revoked for security.", status: 401, reuseDetected: true };
  }

  if (record.revokedAt) {
    return { error: "Refresh token has been revoked.", status: 401 };
  }

  if (new Date(record.expiresAt) < new Date()) {
    return { error: "Refresh token has expired. Please sign in again.", status: 401 };
  }

  const session = await db.collection("sessions").findOne({ sessionId: record.sessionId });
  if (!session || session.revokedAt || new Date(session.expiresAt) < new Date()) {
    return { error: "Parent session is no longer active.", status: 401 };
  }

  const user = await db.collection("users").findOne({ userId: record.userId });
  if (user && !(await firebaseSessionActive(session,user))) return {error:"Firebase session revoked.",status:401};
  if (!user || user.status === "Suspended" || user.status === "Blocked") {
    return { error: "Account is not active.", status: 403 };
  }

  // Atomically mark current refresh token as used (prevents concurrent double-refresh race)
  const nowIso = new Date().toISOString();
  const markRes = await db.collection("refresh_tokens").updateOne(
    { tokenId: record.tokenId, usedAt: null, revokedAt: null },
    { $set: { usedAt: nowIso } }
  );
  if (!markRes || markRes.modifiedCount === 0) {
    await Promise.all([
      db.collection("refresh_tokens").updateMany(
        { familyId: record.familyId, revokedAt: null },
        { $set: { revokedAt: nowIso, revokeReason: "CONCURRENT_REUSE_DETECTED" } }
      ),
      db.collection("sessions").updateOne(
        { sessionId: record.sessionId },
        { $set: { revokedAt: nowIso, revokeReason: "REFRESH_TOKEN_REUSE_DETECTED" } }
      )
    ]);
    return { error: "Refresh token reuse detected. Session has been revoked for security.", status: 401, reuseDetected: true };
  }

  // Issue next generation refresh token in the same family
  const nextRefresh = await createRefreshTokenRecord({
    sessionId: session.sessionId,
    userId: user.userId,
    organizationId: session.organizationId,
    familyId: record.familyId,
    generation: (record.generation || 1) + 1,
    ip,
    userAgent
  });

  // Issue fresh short-lived access token
  const accessToken = issueAccessToken({
    sessionId: session.sessionId,
    userId: user.userId,
    organizationId: session.organizationId,
    role: user.role,
    mfaVerified: Boolean(session.mfaVerified),
    familyId: record.familyId
  });

  await db.collection("sessions").updateOne(
    { sessionId: session.sessionId },
    { $set: { lastSeenAt: nowIso } }
  );

  return {
    success: true,
    userId: user.userId,
    sessionId: session.sessionId,
    accessToken,
    accessTokenMaxAgeSec: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    refreshCookieValue: nextRefresh.cookieValue,
    refreshMaxAgeSec: nextRefresh.maxAgeSec,
    isSuperAdmin: isPlatformAdminRole(user.role) && Boolean(session.mfaVerified)
  };
}

export async function createSession({ user, req, mfaVerified = false, isSuperAdminSession = false, organizationId:requestedOrganizationId = null, authProvider = "password" }) {
  const db = await getDb();
  const orgContext = requestedOrganizationId
    ? await getOrganizationContext(user.userId,requestedOrganizationId)
    : await ensureUserOrganization(user);
  if (!orgContext) throw new Error("Workspace access denied.");
  const sessionId = `sess_${Date.now().toString(36)}_${generateSecureToken(12)}`;
  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);
  const csrfToken = generateSecureToken(24);

  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);
  const now = Date.now();
  const ttl = isSuperAdminSession ? SUPER_ADMIN_SESSION_TTL_MS : SESSION_TTL_MS;
  const organizationId = orgContext?.organization?.organizationId || user.organizationId || null;

  const sessionDoc = {
    sessionId,
    userId: user.userId,
    authProvider,
    organizationId,
    workspaceId: orgContext?.workspace?.workspaceId || user.workspaceId || null,
    tokenHash,
    csrfToken,
    ip,
    userAgent,
    deviceLabel: parseDeviceLabel(userAgent),
    mfaVerified: Boolean(mfaVerified),
    isSuperAdminSession: Boolean(isSuperAdminSession),
    createdAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttl).toISOString(),
    revokedAt: null
  };

  await db.collection("sessions").insertOne(sessionDoc);

  // Issue rotating refresh token + short-lived access token bound to this session
  const refreshBundle = await createRefreshTokenRecord({
    sessionId,
    userId: user.userId,
    organizationId,
    ip,
    userAgent
  });

  const accessToken = issueAccessToken({
    sessionId,
    userId: user.userId,
    organizationId,
    role: user.role,
    mfaVerified: Boolean(mfaVerified),
    familyId: refreshBundle.familyId
  });

  return {
    session: sessionDoc,
    cookieValue: signCookieValue(sessionId, rawToken),
    accessToken,
    accessTokenMaxAgeSec: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    refreshCookieValue: refreshBundle.cookieValue,
    refreshMaxAgeSec: refreshBundle.maxAgeSec,
    csrfToken,
    maxAgeSec: Math.floor(ttl / 1000)
  };
}

export function attachSessionCookies(
  res,
  { cookieValue, accessToken, accessTokenMaxAgeSec, refreshCookieValue, refreshMaxAgeSec, csrfToken, maxAgeSec, isSuperAdmin = false }
) {
  const isProd = process.env.NODE_ENV === "production";
  if (cookieValue) {
    res.cookies.set(SESSION_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: maxAgeSec
    });
  }

  if (accessToken) {
    res.cookies.set(ACCESS_TOKEN_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: accessTokenMaxAgeSec || Math.floor(ACCESS_TOKEN_TTL_MS / 1000)
    });
  }

  if (refreshCookieValue) {
    res.cookies.set(REFRESH_TOKEN_COOKIE_NAME, refreshCookieValue, {
      httpOnly: true,
      secure: isProd,
      sameSite: "strict",
      path: "/api/auth",
      maxAge: refreshMaxAgeSec || Math.floor(REFRESH_TOKEN_TTL_MS / 1000)
    });
  }

  if (isSuperAdmin && cookieValue) {
    res.cookies.set(SUPER_ADMIN_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      secure: isProd,
      sameSite: "strict",
      path: "/",
      maxAge: Math.min(maxAgeSec, Math.floor(SUPER_ADMIN_SESSION_TTL_MS / 1000))
    });
  }

  if (csrfToken) {
    res.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false, // Readable by frontend JS to send in X-CSRF-Token header
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: maxAgeSec
    });
  }
}

export function clearSessionCookies(res) {
  const isProd = process.env.NODE_ENV === "production";
  const opts = { path: "/", maxAge: 0, secure: isProd, sameSite: "lax" };
  res.cookies.set(SESSION_COOKIE_NAME, "", { ...opts, httpOnly: true });
  res.cookies.set(ACCESS_TOKEN_COOKIE_NAME, "", { ...opts, httpOnly: true });
  res.cookies.set(REFRESH_TOKEN_COOKIE_NAME, "", { path: "/api/auth", maxAge: 0, httpOnly: true, secure: isProd, sameSite: "strict" });
  res.cookies.set(SUPER_ADMIN_COOKIE_NAME, "", { ...opts, httpOnly: true, sameSite: "strict" });
  res.cookies.set(CSRF_COOKIE_NAME, "", { ...opts, httpOnly: false });
  res.cookies.set("postfly_uid", "", { ...opts, httpOnly: false });
}

export async function validateSessionFromCookie(cookieValue) {
  const parsed = parseSignedCookie(cookieValue);
  if (!parsed) return null;

  const db = await getDb();
  const session = await db.collection("sessions").findOne({ sessionId: parsed.sessionId });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (new Date(session.expiresAt) < new Date()) return null;

  const candidateHash = sha256Hex(parsed.rawToken);
  if (!timingSafeEqualStr(candidateHash, session.tokenHash)) return null;

  const user = await db.collection("users").findOne({ userId: session.userId });
  if (!user) return null;
  if (!(await firebaseSessionActive(session,user))) return null;

  const orgContext = session.organizationId ? await getOrganizationContext(user.userId,session.organizationId) : await ensureUserOrganization(user);
  if (!orgContext) return null;

  // Update lastSeenAt asynchronously at most once every 60s to avoid write contention
  const lastSeenMs = session.lastSeenAt ? Date.parse(session.lastSeenAt) : 0;
  if (!Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > 60_000) {
    db.collection("sessions")
      .updateOne({ sessionId: session.sessionId }, { $set: { lastSeenAt: new Date().toISOString() } })
      .catch(() => {});
  }

  const { passwordHash, totpSecretEncrypted, totpBackupCodes, ...safeUser } = user;

  return {
    session,
    user: safeUser,
    userId: user.userId,
    role: normalizeRole(user.role),
    orgRole: normalizeRole(orgContext?.membership?.role || user.role),
    organization: orgContext?.organization || null,
    organizationId: orgContext?.organization?.organizationId || session.organizationId,
    workspace: orgContext?.workspace || null,
    workspaceId: orgContext?.workspace?.workspaceId || session.workspaceId,
    mfaEnabled: Boolean(user.mfaEnabled),
    mfaVerified: Boolean(session.mfaVerified)
  };
}

export async function listUserSessions(userId) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const sessions = await db
    .collection("sessions")
    .find({ userId, revokedAt: null })
    .sort({ lastSeenAt: -1 })
    .toArray();

  return sessions
    .filter((s) => s.expiresAt > nowIso)
    .map(({ tokenHash, csrfToken, ...safe }) => safe);
}

export async function revokeSession(sessionId, userId = null) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const filter = userId ? { sessionId, userId } : { sessionId };
  const res = await db.collection("sessions").updateOne(filter, {
    $set: { revokedAt: nowIso }
  });
  await db.collection("refresh_tokens").updateMany(
    { sessionId, revokedAt: null },
    { $set: { revokedAt: nowIso, revokeReason: "SESSION_REVOKED" } }
  );
  return res.modifiedCount > 0;
}

export async function revokeAllUserSessions(userId, exceptSessionId = null) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const filter = exceptSessionId
    ? { userId, revokedAt: null, sessionId: { $ne: exceptSessionId } }
    : { userId, revokedAt: null };
  const res = await db.collection("sessions").updateMany(filter, {
    $set: { revokedAt: nowIso }
  });
  const rtFilter = exceptSessionId
    ? { userId, revokedAt: null, sessionId: { $ne: exceptSessionId } }
    : { userId, revokedAt: null };
  await db.collection("refresh_tokens").updateMany(rtFilter, {
    $set: { revokedAt: nowIso, revokeReason: "ALL_SESSIONS_REVOKED" }
  });
  return res.modifiedCount || 0;
}

export async function markSessionMfaVerified(sessionId) {
  const db = await getDb();
  await db.collection("sessions").updateOne(
    { sessionId },
    { $set: { mfaVerified: true, lastSeenAt: new Date().toISOString() } }
  );
}

/**
 * Primary backend authentication & authorization guard for all protected API routes.
 * Enforces:
 * - Blocked IP rejection
 * - Verified HttpOnly session cookie (never trusts client-supplied tenant_id)
 * - Account status (Active vs Suspended/Blocked)
 * - Organization status (Active vs Suspended)
 * - MFA verification if enabled on account
 * - Centralized RBAC permission check (deny by default)
 */
export async function getWorkspaceBillingUser(authCtx) {
  const primaryId = authCtx.user.organizationId || `org_${authCtx.userId.replace(/^usr_/, "")}`;
  if (authCtx.organizationId === primaryId) return authCtx.user;
  const ownerId = authCtx.organization?.ownerUserId;
  return ownerId ? (await getDb()).collection("users").findOne({ userId: ownerId }) : null;
}

export async function requireAuth(
  req,
  { permission = null, requirePlatformAdmin = false, requireSuperAdmin = false, allowMfaPending = false, allowSecondaryWorkspace = false } = {}
) {
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  if (await isIpBlocked(ip)) {
    return {
      error: NextResponse.json({ error: "Access denied from this IP address." }, { status: 403 })
    };
  }

  const saCookie = getCookieFromRequest(req, SUPER_ADMIN_COOKIE_NAME);
  const stdCookie = getCookieFromRequest(req, SESSION_COOKIE_NAME);
  const accessCookie = getCookieFromRequest(req, ACCESS_TOKEN_COOKIE_NAME);
  const authHeader = req.headers?.get?.("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const presentedAccessToken = bearerToken || accessCookie || null;

  let accessClaims = null;
  if (presentedAccessToken) {
    accessClaims = verifyAccessToken(presentedAccessToken);
    if (!accessClaims) {
      return {
        error: NextResponse.json(
          { error: "Access token invalid or expired. Please refresh your session.", tokenExpired: true },
          { status: 401 }
        )
      };
    }
  }

  const cookieToCheck = requirePlatformAdmin || requireSuperAdmin ? saCookie || stdCookie : stdCookie;

  if (!cookieToCheck && !accessClaims) {
    return {
      error: NextResponse.json({ error: "Authentication required. Please sign in." }, { status: 401 })
    };
  }

  let authCtx = null;
  if (cookieToCheck) {
    authCtx = await validateSessionFromCookie(cookieToCheck);
    if (!authCtx) {
      return {
        error: NextResponse.json({ error: "Session expired or revoked. Please sign in again." }, { status: 401 })
      };
    }
    // Enforce strict binding between Access Token and Session Cookie when both are present
    if (accessClaims && (accessClaims.sid !== authCtx.session.sessionId || accessClaims.sub !== authCtx.userId)) {
      return {
        error: NextResponse.json({ error: "Access token does not match active session." }, { status: 401 })
      };
    }
  } else if (accessClaims) {
    // Authenticate directly via signed short-lived Access Token backed by active non-revoked DB session
    const db = await getDb();
    const session = await db.collection("sessions").findOne({ sessionId: accessClaims.sid });
    if (!session || session.revokedAt || new Date(session.expiresAt) < new Date() || session.userId !== accessClaims.sub) {
      return {
        error: NextResponse.json({ error: "Session expired or revoked. Please sign in again." }, { status: 401 })
      };
    }
    const user = await db.collection("users").findOne({ userId: session.userId });
    if (!user) {
      return {
        error: NextResponse.json({ error: "User account not found." }, { status: 401 })
      };
    }
    if (!(await firebaseSessionActive(session,user))) return {error:NextResponse.json({error:"Firebase session revoked."},{status:401})};
    const orgContext = session.organizationId ? await getOrganizationContext(user.userId,session.organizationId) : await ensureUserOrganization(user);
    if (!orgContext) return {error:NextResponse.json({error:"Workspace access revoked."},{status:403})};
    const { passwordHash, totpSecretEncrypted, totpBackupCodes, ...safeUser } = user;
    authCtx = {
      session,
      user: safeUser,
      userId: user.userId,
      role: normalizeRole(user.role),
      orgRole: normalizeRole(orgContext?.membership?.role || user.role),
      organization: orgContext?.organization || null,
      organizationId: orgContext?.organization?.organizationId || session.organizationId,
      workspace: orgContext?.workspace || null,
      workspaceId: orgContext?.workspace?.workspaceId || session.workspaceId,
      mfaEnabled: Boolean(user.mfaEnabled),
      mfaVerified: Boolean(session.mfaVerified)
    };
  }

  // Legacy endpoints still use user-scoped collections. Keep them unavailable in
  // secondary workspaces until their queries are migrated to organization scope.
  if (!allowSecondaryWorkspace && authCtx.organizationId !== (authCtx.user.organizationId || `org_${authCtx.userId.replace(/^usr_/, "")}`)) {
    return {error:NextResponse.json({error:"This feature is not available in a secondary workspace yet."},{status:403})};
  }

  // Enforce user status
  if (authCtx.user.status === "Suspended" || authCtx.user.status === "Blocked") {
    return {
      error: NextResponse.json(
        { error: `Account is ${authCtx.user.status}. Please contact platform support.` },
        { status: 403 }
      )
    };
  }

  // Enforce organization status (platform admins can still inspect suspended orgs)
  if (
    !isPlatformAdminRole(authCtx.role) &&
    authCtx.organization?.status === "Suspended"
  ) {
    return {
      error: NextResponse.json(
        { error: "Your organization has been suspended. Please contact your administrator." },
        { status: 403 }
      )
    };
  }

  // Enforce MFA completion when enabled on the user
  if (!allowMfaPending && authCtx.mfaEnabled && !authCtx.mfaVerified) {
    return {
      error: NextResponse.json(
        { error: "Multi-factor authentication verification required.", mfaRequired: true },
        { status: 403 }
      )
    };
  }

  // Enforce Platform Admin / Super Admin boundary
  if (requireSuperAdmin && authCtx.role !== ROLES.SUPER_ADMIN) {
    await logSecurityEvent({
      type: "UNAUTHORIZED_SUPER_ADMIN_ACCESS",
      severity: "HIGH",
      userId: authCtx.userId,
      email: authCtx.user.email,
      organizationId: authCtx.organizationId,
      ip,
      userAgent,
      message: `Non-Super-Admin (${authCtx.role}) attempted to access Super Admin resource.`
    });
    return {
      error: NextResponse.json({ error: "Forbidden: Super Admin privileges required." }, { status: 403 })
    };
  }

  if (requirePlatformAdmin && !isPlatformAdminRole(authCtx.role)) {
    await logSecurityEvent({
      type: "UNAUTHORIZED_ADMIN_ACCESS",
      severity: "HIGH",
      userId: authCtx.userId,
      email: authCtx.user.email,
      organizationId: authCtx.organizationId,
      ip,
      userAgent,
      message: `Unauthorized role (${authCtx.role}) attempted to access Platform Admin Control Panel.`
    });
    return {
      error: NextResponse.json({ error: "Forbidden: Platform Administrator privileges required." }, { status: 403 })
    };
  }

  // Keep account recovery and checkout available after workspace access expires.
  const path = new URL(req.url).pathname;
  const accountRoute = ["/api/auth/", "/api/billing/", "/api/razorpay/", "/api/profile", "/api/super-admin/", "/api/admin/"].some(p => path.startsWith(p));
  if (!accountRoute && !isPlatformAdminRole(authCtx.role)) {
    // A shared workspace is entitled by its owner, independently of the
    // current member's personal trial or subscription.
    const billingUser = await getWorkspaceBillingUser(authCtx);
    if (!workspaceAccess(billingUser).allowed) {
      return { error: NextResponse.json(
        { error: "Your trial or subscription has expired. Upgrade to continue.", isExpired: true, billingUrl: "/billing" },
        { status: 402 }
      ) };
    }
  }

  // Enforce granular RBAC permission
  if (permission) {
    const allowed = await hasPermission(authCtx, permission);
    if (!allowed) {
      await logSecurityEvent({
        type: "RBAC_PERMISSION_DENIED",
        severity: "MEDIUM",
        userId: authCtx.userId,
        email: authCtx.user.email,
        organizationId: authCtx.organizationId,
        ip,
        userAgent,
        message: `Role "${authCtx.orgRole}" denied permission "${permission}".`
      });
      return {
        error: NextResponse.json(
          { error: `Forbidden: Missing required permission "${permission}".` },
          { status: 403 }
        )
      };
    }
  }

  // Track organization API usage count (best-effort)
  if (authCtx.organizationId) {
    getDb()
      .then((db) =>
        db.collection("organizations").updateOne(
          { organizationId: authCtx.organizationId },
          { $inc: { apiUsageCount: 1 } }
        )
      )
      .catch(() => {});
  }

  return {
    ...authCtx,
    ip,
    userAgent
  };
}
