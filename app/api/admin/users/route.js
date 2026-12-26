import { NextResponse } from "next/server";
import { getAllUsers, getAdminStats, adminUpdateUser, adminCreateUser, adminDeleteUser, addSystemLog } from "@/lib/db";
import { requireAuth, revokeAllUserSessions } from "@/lib/security/session";
import { assertCanAssignRole, PERMISSIONS, recordPermissionChange, normalizeRole, ROLES, ROLE_PERMISSIONS } from "@/lib/security/rbac";
import { sanitizeUser, validateAdminUserUpdates } from "@/lib/security/userSanitizer.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const [users, stats] = await Promise.all([
      getAllUsers(),
      getAdminStats()
    ]);

    return NextResponse.json({ success: true, users, stats });
  } catch (error) {
    console.error("Admin API error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
    if (auth.error) return auth.error;

    const body = await req.json();
    const { targetUserId, updates } = body;
    if (typeof targetUserId !== "string" || !targetUserId || !updates) {
      return NextResponse.json({ error: "targetUserId and updates are required" }, { status: 400 });
    }

    // Prevent privilege escalation & self-elevation
    let safeUpdates;
    try { safeUpdates = validateAdminUserUpdates(updates); }
    catch (error) { return NextResponse.json({ error: error.message }, { status: 400 }); }
    if ("role" in safeUpdates) {
      if (!Object.values(ROLES).includes(normalizeRole(safeUpdates.role)))
        return NextResponse.json({ error: "Invalid role." }, { status: 400 });
      try {
        assertCanAssignRole({ userId: auth.userId, role: auth.role }, targetUserId, safeUpdates.role);
      } catch (err) {
        return NextResponse.json({ error: err.message }, { status: 403 });
      }
    }

    if (["plan", "planUpdatedAt", "trialStartDate"].some(key => key in safeUpdates) &&
        !ROLE_PERMISSIONS[normalizeRole(auth.role)]?.includes(PERMISSIONS.MANAGE_BILLING))
      return NextResponse.json({ error: "Billing management permission required." }, { status: 403 });

    const updatedUser = await adminUpdateUser(targetUserId, safeUpdates);

    if (safeUpdates.status === "Suspended" || safeUpdates.status === "Blocked") {
      await revokeAllUserSessions(targetUserId);
    }

    if (safeUpdates.role) {
      await recordPermissionChange({
        actorUserId: auth.userId,
        actorEmail: auth.user.email,
        targetUserId,
        previousRole: null,
        newRole: safeUpdates.role,
        action: "ADMIN_ROLE_UPDATED"
      });
    }

    await addSystemLog({
      type: "TENANT_UPDATED",
      level: "INFO",
      source: "Super Admin Command",
      message: `Tenant updated by ${auth.user.email}: ${updatedUser?.name || targetUserId} (${Object.keys(safeUpdates).join(", ")})`,
      details: { targetUserId, updates: safeUpdates, actorUserId: auth.userId }
    });

    const safeUser = sanitizeUser(updatedUser || {});
    return NextResponse.json({ success: true, user: safeUser });
  } catch (error) {
    console.error("Admin user update error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
    if (auth.error) return auth.error;

    const body = await req.json();
    const { name, email, plan, role } = body;
    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 });
    }
    if (plan && plan !== "5-Day Trial" &&
        !ROLE_PERMISSIONS[normalizeRole(auth.role)]?.includes(PERMISSIONS.MANAGE_BILLING))
      return NextResponse.json({ error: "Billing management permission required." }, { status: 403 });

    if (role) {
      if (!Object.values(ROLES).includes(normalizeRole(role)))
        return NextResponse.json({ error: "Invalid role." }, { status: 400 });
      try {
        assertCanAssignRole({ userId: auth.userId, role: auth.role }, "new_user", role);
      } catch (err) {
        return NextResponse.json({ error: err.message }, { status: 403 });
      }
    }

    const newUser = await adminCreateUser({ name, email, plan, role });

    await addSystemLog({
      type: "TENANT_CREATED",
      level: "SUCCESS",
      source: "Super Admin Command",
      message: `New Tenant registered by Admin (${auth.user.email}): ${name || email} (${email}) - Plan: ${plan || "5-Day Trial"}`,
      details: { userId: newUser.userId, email, plan, role }
    });

    return NextResponse.json({ success: true, user: newUser });
  } catch (error) {
    console.error("Admin user creation error:", error);
    return NextResponse.json({ error: "Failed to create user" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_USERS });
    if (auth.error) return auth.error;

    const body = await req.json();
    const { targetUserId } = body;
    if (!targetUserId) {
      return NextResponse.json({ error: "targetUserId is required" }, { status: 400 });
    }
    if (targetUserId === auth.userId) {
      return NextResponse.json({ error: "You cannot delete your own administrator account." }, { status: 400 });
    }

    await revokeAllUserSessions(targetUserId);
    await adminDeleteUser(targetUserId);

    await addSystemLog({
      type: "TENANT_DELETED",
      level: "WARNING",
      source: "Super Admin Command",
      message: `Tenant account deleted by ${auth.user.email}: ${targetUserId}`,
      details: { targetUserId, actorUserId: auth.userId }
    });

    return NextResponse.json({ success: true, deleted: true });
  } catch (error) {
    console.error("Admin user delete error:", error);
    return NextResponse.json({ error: "Failed to delete user" }, { status: 500 });
  }
}
