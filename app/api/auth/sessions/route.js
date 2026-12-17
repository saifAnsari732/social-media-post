import { NextResponse } from "next/server";
import {
  listUserSessions,
  requireAuth,
  revokeAllUserSessions,
  revokeSession
} from "@/lib/security/session";
import { logSecurityEvent } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const sessions = await listUserSessions(auth.userId);
  return NextResponse.json({
    success: true,
    currentSessionId: auth.session.sessionId,
    sessions: sessions.map((s) => ({
      ...s,
      isCurrent: s.sessionId === auth.session.sessionId
    }))
  });
}

export async function DELETE(req) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  let body = {};
  try {
    body = await req.json();
  } catch {}

  const { sessionId, allOthers = false, allDevices = false } = body;

  if (allDevices) {
    const count = await revokeAllUserSessions(auth.userId);
    await logSecurityEvent({
      type: "SESSIONS_REVOKED_ALL",
      severity: "INFO",
      userId: auth.userId,
      email: auth.user.email,
      organizationId: auth.organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `User revoked all ${count} active sessions`
    });
    return NextResponse.json({ success: true, revokedCount: count });
  }

  if (allOthers) {
    const count = await revokeAllUserSessions(auth.userId, auth.session.sessionId);
    await logSecurityEvent({
      type: "SESSIONS_REVOKED_OTHERS",
      severity: "INFO",
      userId: auth.userId,
      email: auth.user.email,
      organizationId: auth.organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `User revoked ${count} other active device sessions`
    });
    return NextResponse.json({ success: true, revokedCount: count });
  }

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId, allOthers, or allDevices is required." }, { status: 400 });
  }

  const revoked = await revokeSession(sessionId, auth.userId);
  if (!revoked) {
    return NextResponse.json({ error: "Session not found or already revoked." }, { status: 404 });
  }

  await logSecurityEvent({
    type: "SESSION_REVOKED",
    severity: "INFO",
    userId: auth.userId,
    email: auth.user.email,
    organizationId: auth.organizationId,
    ip: auth.ip,
    userAgent: auth.userAgent,
    message: `User revoked session ${sessionId}`
  });

  return NextResponse.json({ success: true, revokedSessionId: sessionId });
}
