import { NextResponse } from "next/server";
import {
  attachSessionCookies,
  clearSessionCookies,
  getCookieFromRequest,
  REFRESH_TOKEN_COOKIE_NAME,
  rotateRefreshToken
} from "@/lib/security/session";
import { checkRateLimit, getClientIp, isIpBlocked } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/refresh
 * - Validates HttpOnly rotating refresh token (`postfly_refresh_token`)
 * - Rotates refresh token (single-use per generation) and issues fresh short-lived HttpOnly access token (`postfly_access_token`)
 * - Automatic Reuse Detection: if a previously rotated refresh token is replayed, revokes the ENTIRE family + parent session!
 */
export async function POST(req) {
  const ip = getClientIp(req);
  if (await isIpBlocked(ip)) {
    return NextResponse.json({ error: "Access denied from this IP address." }, { status: 403 });
  }

  const rl = checkRateLimit(`refresh:${ip}`, { maxRequests: 30, windowMs: 15 * 60 * 1000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many token refresh requests." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const rawRefreshCookie = getCookieFromRequest(req, REFRESH_TOKEN_COOKIE_NAME);
  if (!rawRefreshCookie) {
    return NextResponse.json({ error: "Missing refresh token cookie." }, { status: 401 });
  }

  const result = await rotateRefreshToken(rawRefreshCookie, req);
  if (result.error) {
    const res = NextResponse.json(
      { error: result.error, ...(result.reuseDetected ? { reuseDetected: true } : {}) },
      { status: result.status || 401 }
    );
    if (result.reuseDetected) {
      clearSessionCookies(res);
    }
    return res;
  }

  const res = NextResponse.json({
    success: true,
    refreshed: true,
    expiresInSec: result.accessTokenMaxAgeSec
  });

  attachSessionCookies(res, {
    accessToken: result.accessToken,
    accessTokenMaxAgeSec: result.accessTokenMaxAgeSec,
    refreshCookieValue: result.refreshCookieValue,
    refreshMaxAgeSec: result.refreshMaxAgeSec,
    isSuperAdmin: result.isSuperAdmin
  });

  return res;
}
