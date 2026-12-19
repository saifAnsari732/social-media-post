import clientPromise from "../mongodb.js";

/**
 * Postflyr Centralized RBAC & Permission Engine
 * - Deny-by-default authorization
 * - 9 enterprise default roles (4 Platform roles + 5 Organization roles)
 * - 10 granular permissions
 * - Custom role support (stored in `custom_roles` per organization)
 * - Privilege escalation & self-elevation prevention
 * - Permission change audit history (`permission_audit_logs`)
 */

export const PERMISSIONS = {
  READ: "read",
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  PUBLISH: "publish",
  EXPORT: "export",
  MANAGE_USERS: "manage_users",
  MANAGE_BILLING: "manage_billing",
  MANAGE_INTEGRATIONS: "manage_integrations",
  MANAGE_SECURITY: "manage_security"
};

export const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const ROLES = {
  // Platform-level roles
  SUPER_ADMIN: "super_admin",
  PLATFORM_SECURITY_ADMIN: "platform_security_admin",
  SUPPORT_ADMIN: "support_admin",
  BILLING_ADMIN: "billing_admin",

  // Organization / Tenant-level roles
  ORG_OWNER: "org_owner",
  ORG_ADMIN: "org_admin",
  MANAGER: "manager",
  EDITOR: "editor",
  VIEWER: "viewer"
};

export const PLATFORM_ADMIN_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.PLATFORM_SECURITY_ADMIN,
  ROLES.SUPPORT_ADMIN,
  ROLES.BILLING_ADMIN
]);

// Numeric rank for privilege escalation checks (higher = more privileged)
export const ROLE_RANK = {
  [ROLES.SUPER_ADMIN]: 100,
  [ROLES.PLATFORM_SECURITY_ADMIN]: 90,
  [ROLES.BILLING_ADMIN]: 80,
  [ROLES.SUPPORT_ADMIN]: 75,
  [ROLES.ORG_OWNER]: 50,
  [ROLES.ORG_ADMIN]: 40,
  [ROLES.MANAGER]: 30,
  [ROLES.EDITOR]: 20,
  [ROLES.VIEWER]: 10
};

export const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: [...ALL_PERMISSIONS],
  [ROLES.PLATFORM_SECURITY_ADMIN]: [
    PERMISSIONS.READ,
    PERMISSIONS.UPDATE,
    PERMISSIONS.EXPORT,
    PERMISSIONS.MANAGE_USERS,
    PERMISSIONS.MANAGE_SECURITY
  ],
  [ROLES.SUPPORT_ADMIN]: [
    PERMISSIONS.READ,
    PERMISSIONS.UPDATE,
    PERMISSIONS.MANAGE_USERS
  ],
  [ROLES.BILLING_ADMIN]: [
    PERMISSIONS.READ,
    PERMISSIONS.EXPORT,
    PERMISSIONS.MANAGE_BILLING
  ],
  [ROLES.ORG_OWNER]: [...ALL_PERMISSIONS],
  [ROLES.ORG_ADMIN]: [
    PERMISSIONS.READ,
    PERMISSIONS.CREATE,
    PERMISSIONS.UPDATE,
    PERMISSIONS.DELETE,
    PERMISSIONS.PUBLISH,
    PERMISSIONS.EXPORT,
    PERMISSIONS.MANAGE_USERS,
    PERMISSIONS.MANAGE_INTEGRATIONS,
    PERMISSIONS.MANAGE_SECURITY
  ],
  [ROLES.MANAGER]: [
    PERMISSIONS.READ,
    PERMISSIONS.CREATE,
    PERMISSIONS.UPDATE,
    PERMISSIONS.DELETE,
    PERMISSIONS.PUBLISH,
    PERMISSIONS.EXPORT,
    PERMISSIONS.MANAGE_INTEGRATIONS
  ],
  [ROLES.EDITOR]: [
    PERMISSIONS.READ,
    PERMISSIONS.CREATE,
    PERMISSIONS.UPDATE,
    PERMISSIONS.PUBLISH
  ],
  [ROLES.VIEWER]: [PERMISSIONS.READ]
};

/**
 * Maps legacy role strings ("admin", "user") to canonical RBAC roles.
 */
export function normalizeRole(rawRole) {
  const r = String(rawRole || "").toLowerCase().trim();
  if (r === "admin" || r === "super_admin" || r === "super admin") return ROLES.SUPER_ADMIN;
  if (r === "user" || r === "owner" || r === "org_owner" || r === "organization owner") return ROLES.ORG_OWNER;
  if (r === "org_admin" || r === "organization admin") return ROLES.ORG_ADMIN;
  if (r === "platform_security_admin" || r === "platform security admin") return ROLES.PLATFORM_SECURITY_ADMIN;
  if (r === "support_admin" || r === "support admin") return ROLES.SUPPORT_ADMIN;
  if (r === "billing_admin" || r === "billing admin") return ROLES.BILLING_ADMIN;
  if (ROLE_PERMISSIONS[r]) return r;
  return r || ROLES.VIEWER; // Deny-by-default fallback to lowest role
}

export function isPlatformAdminRole(rawRole) {
  return PLATFORM_ADMIN_ROLES.has(normalizeRole(rawRole));
}

/**
 * Returns the primary authenticated dashboard route matching a user's RBAC role.
 */
export function getDashboardPathForRole(rawRole) {
  const raw = String(rawRole || "").toLowerCase().trim();
  if (raw === "admin") return "/super-admin";
  if (isPlatformAdminRole(raw)) return "/super-admin";
  return "/dashboard";
}

export async function getEffectivePermissions(role, organizationId = null) {
  const canonical = normalizeRole(role);
  if (ROLE_PERMISSIONS[canonical]) {
    return ROLE_PERMISSIONS[canonical];
  }

  // Check custom roles scoped to the organization
  if (organizationId && canonical) {
    try {
      const client = await clientPromise;
      const db = client.db("postfly");
      const customRole = await db.collection("custom_roles").findOne({
        organizationId,
        slug: canonical
      });
      if (customRole && Array.isArray(customRole.permissions)) {
        return customRole.permissions.filter((p) => ALL_PERMISSIONS.includes(p));
      }
    } catch (err) {
      console.error("[RBAC] Failed loading custom role:", err?.message);
    }
  }

  // Deny by default
  return [];
}

export async function hasPermission(authCtx, permission) {
  if (!authCtx || !authCtx.user) return false;
  if (!permission) return true;

  // Platform Super Admin has full platform permissions
  const platformRole = normalizeRole(authCtx.user.role);
  if (platformRole === ROLES.SUPER_ADMIN) return true;

  // Check organization membership role if present, else user role
  const effectiveRole = authCtx.orgRole || platformRole;
  const perms = await getEffectivePermissions(effectiveRole, authCtx.organizationId);
  return perms.includes(permission);
}

/**
 * Prevents privilege escalation and self-privilege modification.
 */
export function assertCanAssignRole(actor, targetUserId, newRole) {
  if (!actor || !actor.userId) {
    throw new Error("Unauthorized actor.");
  }

  // Prevent users from modifying their own privileges
  if (String(actor.userId) === String(targetUserId)) {
    throw new Error("Privilege escalation blocked: users cannot modify their own role or privileges.");
  }

  const actorRole = normalizeRole(actor.role);
  const desiredRole = normalizeRole(newRole);

  const actorRank = ROLE_RANK[actorRole] || 0;
  const desiredRank = ROLE_RANK[desiredRole] || 0;

  // Only Super Admin can assign platform-level admin roles
  if (PLATFORM_ADMIN_ROLES.has(desiredRole) && actorRole !== ROLES.SUPER_ADMIN) {
    throw new Error("Privilege escalation blocked: only Super Admin can assign platform administrator roles.");
  }

  // Cannot assign a role equal to or higher than own rank (unless Super Admin)
  if (actorRole !== ROLES.SUPER_ADMIN && desiredRank >= actorRank) {
    throw new Error(`Privilege escalation blocked: role "${actorRole}" cannot assign "${desiredRole}".`);
  }

  return true;
}

export async function recordPermissionChange({
  actorUserId,
  actorEmail,
  targetUserId,
  organizationId,
  previousRole,
  newRole,
  action = "ROLE_UPDATED",
  details = {}
}) {
  try {
    const client = await clientPromise;
    const db = client.db("postfly");
    await db.collection("permission_audit_logs").insertOne({
      auditId: `perm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      actorUserId,
      actorEmail,
      targetUserId,
      organizationId: organizationId || null,
      previousRole: previousRole || null,
      newRole: newRole || null,
      action,
      details,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error("[RBAC] Failed to record permission audit log:", err?.message);
  }
}
