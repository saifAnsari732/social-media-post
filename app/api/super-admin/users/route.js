import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth, revokeAllUserSessions } from "@/lib/security/session";
import { assertCanAssignRole, PERMISSIONS, recordPermissionChange } from "@/lib/security/rbac";
import { logSecurityEvent } from "@/lib/security/rateLimit";
import { sanitizeUser } from "@/lib/security/userSanitizer.mjs";
import { clientDeletionPreview, deleteClient } from "@/lib/security/clientDeletion.mjs";
import { firebaseAuth } from "@/lib/firebaseIdentity";
import { deleteOrganizationData } from "@/lib/security/tenant";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function GET(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;

  const db = await getDb();
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").toLowerCase().trim();
  const statusFilter = (searchParams.get("status") || "").trim();
  const detailUserId = (searchParams.get("userId") || "").trim();

  if (searchParams.get("deletionPreview") === "true") {
    if (auth.role !== "super_admin") return NextResponse.json({ error: "Super Admin access required." }, { status: 403 });
    try {
      const { user, organizations } = await clientDeletionPreview(db, detailUserId, auth.userId);
      return NextResponse.json({ user: { userId: user.userId, email: user.email, name: user.name },
        firebaseLinked: Boolean(user.firebaseUid), organizations: organizations.map(o => ({ organizationId: o.organizationId, name: o.name })) });
    } catch (error) { return NextResponse.json({ error: error.status ? error.message : "Unable to inspect deletion impact." }, { status: error.status || 503 }); }
  }

  // Single-user detailed inspection (account details, active sessions, login history, activity)
  if (detailUserId) {
    const [user, sessions, loginHistory, activity] = await Promise.all([
      db.collection("users").findOne({ userId: detailUserId }),
      db.collection("sessions").find({ userId: detailUserId }).sort({ lastSeenAt: -1 }).limit(20).toArray(),
      db
        .collection("security_events")
        .find({ userId: detailUserId })
        .sort({ timestamp: -1 })
        .limit(30)
        .toArray(),
      db
        .collection("system_logs")
        .find({})
        .sort({ timestamp: -1 })
        .limit(50)
        .toArray()
    ]);

    if (!user) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    const userActivity = activity.filter(
      (l) => l.details?.userId === detailUserId || l.details?.email === user.email
    );

    return NextResponse.json({
      success: true,
      user: sanitizeUser(user),
      sessions: sessions.map(({ tokenHash, csrfToken, ...s }) => s),
      loginHistory,
      activity: userActivity.slice(0, 25)
    });
  }

  let users = await db.collection("users").find({}).sort({ createdAt: -1 }).toArray();
  const nowIso = new Date().toISOString();
  const sessions = await db.collection("sessions").find({ revokedAt: null }).toArray();
  const activeSessionCounts = {};
  for (const s of sessions) {
    if (s.expiresAt > nowIso) {
      activeSessionCounts[s.userId] = (activeSessionCounts[s.userId] || 0) + 1;
    }
  }

  let sanitized = users.map((u) => ({
    ...sanitizeUser(u),
    activeSessionsCount: activeSessionCounts[u.userId] || 0
  }));

  if (query) {
    sanitized = sanitized.filter(
      (u) =>
        String(u.name || "").toLowerCase().includes(query) ||
        String(u.email || "").toLowerCase().includes(query) ||
        String(u.userId || "").toLowerCase().includes(query)
    );
  }

  if (statusFilter && statusFilter !== "ALL") {
    sanitized = sanitized.filter((u) => (u.status || "Active").toLowerCase() === statusFilter.toLowerCase());
  }

  return NextResponse.json({ success: true, users: sanitized, total: sanitized.length });
}

export async function PATCH(req) {
  const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
  if (auth.error) return auth.error;

  const { targetUserId, action, role, restrictions } = await req.json();
  if (!targetUserId || !action) {
    return NextResponse.json({ error: "targetUserId and action are required." }, { status: 400 });
  }

  const db = await getDb();
  const target = await db.collection("users").findOne({ userId: targetUserId });
  if (!target) {
    return NextResponse.json({ error: "Target user not found." }, { status: 404 });
  }
  if (target.deletionPending) return NextResponse.json({ error: "Deletion is pending. Retry deletion before changing this account." }, { status: 409 });

  const nowIso = new Date().toISOString();

  if (action === "activate" || action === "suspend" || action === "block") {
    if (targetUserId === auth.userId && action !== "activate") {
      return NextResponse.json({ error: "You cannot suspend or block your own admin account." }, { status: 400 });
    }
    const newStatus = action === "activate" ? "Active" : action === "suspend" ? "Suspended" : "Blocked";
    const changed = await db.collection("users").updateOne(
      { userId: targetUserId, deletionPending: { $ne: true } },
      { $set: { status: newStatus, updatedAt: nowIso } }
    );
    if (!changed.matchedCount) return NextResponse.json({ error: "Account deletion is in progress." }, { status: 409 });
    let revokedSessions = 0;
    if (newStatus !== "Active") {
      revokedSessions = await revokeAllUserSessions(targetUserId);
    }

    await logSecurityEvent({
      type: `USER_${newStatus.toUpperCase()}`,
      severity: newStatus === "Active" ? "INFO" : "HIGH",
      userId: targetUserId,
      email: target.email,
      organizationId: target.organizationId || null,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Super Admin (${auth.user.email}) changed user ${target.email} status to ${newStatus} (${revokedSessions} sessions revoked)`
    });

    return NextResponse.json({ success: true, status: newStatus, revokedSessions });
  }

  if (action === "revoke_sessions" || action === "reset_sessions") {
    const revokedCount = await revokeAllUserSessions(targetUserId);
    await logSecurityEvent({
      type: "ADMIN_SESSIONS_REVOKED",
      severity: "MEDIUM",
      userId: targetUserId,
      email: target.email,
      organizationId: target.organizationId || null,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Admin (${auth.user.email}) revoked ${revokedCount} active sessions for ${target.email}`
    });
    return NextResponse.json({ success: true, revokedCount });
  }

  if (action === "update_role") {
    try {
      assertCanAssignRole({ userId: auth.userId, role: auth.role }, targetUserId, role);
    } catch (err) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }

    const changed = await db.collection("users").updateOne(
      { userId: targetUserId, deletionPending: { $ne: true } },
      { $set: { role, updatedAt: nowIso } }
    );
    if (!changed.matchedCount) return NextResponse.json({ error: "Account deletion is in progress." }, { status: 409 });
    await recordPermissionChange({
      actorUserId: auth.userId,
      actorEmail: auth.user.email,
      targetUserId,
      organizationId: target.organizationId || null,
      previousRole: target.role,
      newRole: role,
      action: "SUPER_ADMIN_ROLE_CHANGE"
    });
    return NextResponse.json({ success: true, role });
  }

  if (action === "update_restrictions") {
    const changed = await db.collection("users").updateOne(
      { userId: targetUserId, deletionPending: { $ne: true } },
      { $set: { restrictions: restrictions || {}, updatedAt: nowIso } }
    );
    if (!changed.matchedCount) return NextResponse.json({ error: "Account deletion is in progress." }, { status: 409 });
    await logSecurityEvent({
      type: "USER_RESTRICTIONS_UPDATED",
      severity: "INFO",
      userId: targetUserId,
      email: target.email,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Account restrictions updated for ${target.email} by ${auth.user.email}`,
      details: { restrictions }
    });
    return NextResponse.json({ success: true, restrictions });
  }

  return NextResponse.json({ error: "Unsupported user management action." }, { status: 400 });
}

export async function DELETE(req) {
  const auth = await requireAuth(req, { requireSuperAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
  if (auth.error) return auth.error;
  if (auth.role !== "super_admin") return NextResponse.json({ error: "Super Admin access required." }, { status: 403 });
  const input = await req.json().catch(() => null);
  if (typeof input?.targetUserId !== "string") return NextResponse.json({ error: "Client ID is required." }, { status: 400 });
  try {
    const result = await deleteClient({ db: await getDb(), userId: input.targetUserId, actorId: auth.userId,
      confirmation: input.confirmationPhrase, deleteFirebaseUser: uid => firebaseAuth().deleteUser(uid), deleteOrganization: deleteOrganizationData });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return NextResponse.json({ error: error.status ? error.message : "Deletion could not be completed. Retry shortly." }, { status: error.status || 503 });
  }
}
