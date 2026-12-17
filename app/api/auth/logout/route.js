import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  ACCESS_TOKEN_COOKIE_NAME,
  clearSessionCookies,
  getCookieFromRequest,
  revokeAllUserSessions,
  revokeSession,
  SESSION_COOKIE_NAME,
  SUPER_ADMIN_COOKIE_NAME,
  validateSessionFromCookie,
  verifyAccessToken
} from "@/lib/security/session";
import { getClientIp, getUserAgent, logSecurityEvent } from "@/lib/security/rateLimit";

async function resolveLogoutContext(req) {
  const stdCookie = getCookieFromRequest(req, SESSION_COOKIE_NAME);
  if (stdCookie) {
    const ctx = await validateSessionFromCookie(stdCookie);
    if (ctx?.session) return ctx;
  }

  const saCookie = getCookieFromRequest(req, SUPER_ADMIN_COOKIE_NAME);
  if (saCookie) {
    const ctx = await validateSessionFromCookie(saCookie);
    if (ctx?.session) return ctx;
  }

  const authHeader = req.headers?.get?.("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const accessToken = bearerToken || getCookieFromRequest(req, ACCESS_TOKEN_COOKIE_NAME);
  if (accessToken) {
    const claims = verifyAccessToken(accessToken);
    if (claims?.sid && claims?.sub) {
      const client = await clientPromise;
      const db = client.db("postfly");
      const session = await db.collection("sessions").findOne({ sessionId: claims.sid });
      if (session && !session.revokedAt && session.userId === claims.sub) {
        const user = await db.collection("users").findOne({ userId: session.userId });
        return {
          session,
          userId: session.userId,
          organizationId: session.organizationId || null,
          user: user ? { email: user.email } : null
        };
      }
    }
  }

  return null;
}

export async function POST(req) {
  try {
    let body = {};
    try {
      body = await req.json();
    } catch {}

    const allDevices = Boolean(body?.allDevices);
    const authCtx = await resolveLogoutContext(req);

    let revokedCount = 0;
    if (authCtx?.session) {
      if (allDevices) {
        revokedCount = await revokeAllUserSessions(authCtx.userId);
      } else {
        const ok = await revokeSession(authCtx.session.sessionId, authCtx.userId);
        revokedCount = ok ? 1 : 0;
      }

      await logSecurityEvent({
        type: allDevices ? "LOGOUT_ALL_DEVICES" : "LOGOUT",
        severity: "INFO",
        userId: authCtx.userId,
        email: authCtx.user?.email,
        organizationId: authCtx.organizationId,
        ip: getClientIp(req),
        userAgent: getUserAgent(req),
        message: allDevices
          ? `User logged out from all devices (${revokedCount} sessions revoked)`
          : "User logged out of current session"
      });
    }

    const res = NextResponse.json({
      success: true,
      revokedCount,
      message: allDevices ? "Logged out from all devices." : "Logged out successfully."
    });
    clearSessionCookies(res);
    return res;
  } catch (error) {
    console.error("Logout Error:", error?.message);
    return NextResponse.json({ success: false, message: "Could not revoke the session. Please try again." }, { status: 503 });
  }
}
