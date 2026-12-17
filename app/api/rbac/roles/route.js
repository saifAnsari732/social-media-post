import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  assertCanAssignRole,
  normalizeRole,
  recordPermissionChange
} from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;

  const db = await getDb();
  const [customRoles, history] = await Promise.all([
    db.collection("custom_roles").find({ organizationId: auth.organizationId }).toArray(),
    db
      .collection("permission_audit_logs")
      .find({ organizationId: auth.organizationId })
      .sort({ timestamp: -1 })
      .limit(50)
      .toArray()
  ]);

  return NextResponse.json({
    success: true,
    defaultRoles: ROLE_PERMISSIONS,
    allPermissions: ALL_PERMISSIONS,
    customRoles,
    permissionHistory: history
  });
}

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_SECURITY });
  if (auth.error) return auth.error;

  const { name, permissions } = await req.json();
  const cleanName = String(name || "").trim();
  if (!cleanName || cleanName.length < 2) {
    return NextResponse.json({ error: "Role name must be at least 2 characters." }, { status: 400 });
  }

  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (ROLE_PERMISSIONS[slug]) {
    return NextResponse.json({ error: "Cannot overwrite a built-in system role." }, { status: 400 });
  }

  const validPerms = Array.isArray(permissions)
    ? [...new Set(permissions.filter((p) => ALL_PERMISSIONS.includes(p)))]
    : [];

  const db = await getDb();
  const roleDoc = {
    roleId: `role_${Date.now().toString(36)}`,
    organizationId: auth.organizationId,
    name: cleanName,
    slug,
    permissions: validPerms,
    createdBy: auth.userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await db.collection("custom_roles").updateOne(
    { organizationId: auth.organizationId, slug },
    { $set: roleDoc },
    { upsert: true }
  );

  await recordPermissionChange({
    actorUserId: auth.userId,
    actorEmail: auth.user.email,
    targetUserId: null,
    organizationId: auth.organizationId,
    previousRole: null,
    newRole: slug,
    action: "CUSTOM_ROLE_CREATED",
    details: { name: cleanName, permissions: validPerms }
  });

  return NextResponse.json({ success: true, role: roleDoc }, { status: 201 });
}

export async function PATCH(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_USERS });
  if (auth.error) return auth.error;

  const { targetUserId, newRole } = await req.json();
  if (!targetUserId || !newRole) {
    return NextResponse.json({ error: "targetUserId and newRole are required." }, { status: 400 });
  }

  try {
    assertCanAssignRole({ userId: auth.userId, role: auth.orgRole }, targetUserId, newRole);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 403 });
  }

  const db = await getDb();
  const membership = await db.collection("organization_memberships").findOne({
    organizationId: auth.organizationId,
    userId: targetUserId
  });
  if (!membership) {
    return NextResponse.json({ error: "Target user is not a member of your organization." }, { status: 404 });
  }

  const normalized = normalizeRole(newRole);
  await db.collection("organization_memberships").updateOne(
    { organizationId: auth.organizationId, userId: targetUserId },
    { $set: { role: normalized, updatedAt: new Date().toISOString() } }
  );

  await recordPermissionChange({
    actorUserId: auth.userId,
    actorEmail: auth.user.email,
    targetUserId,
    organizationId: auth.organizationId,
    previousRole: membership.role,
    newRole: normalized,
    action: "MEMBER_ROLE_UPDATED"
  });

  return NextResponse.json({ success: true, targetUserId, previousRole: membership.role, newRole: normalized });
}
