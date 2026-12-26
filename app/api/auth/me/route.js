import { NextResponse } from "next/server";
import { requireAuth, getWorkspaceBillingUser } from "@/lib/security/session";
import { getDashboardPathForRole, getEffectivePermissions, isPlatformAdminRole } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const auth = await requireAuth(req, { allowMfaPending: true, allowSecondaryWorkspace:true });
  if (auth.error) return auth.error;

  const permissions = await getEffectivePermissions(auth.orgRole, auth.organizationId);
  const billingUser = await getWorkspaceBillingUser(auth);

  return NextResponse.json({
    authenticated: true,
    mfaRequired: auth.mfaEnabled && !auth.mfaVerified,
    isPlatformAdmin: isPlatformAdminRole(auth.role),
    redirectTo: getDashboardPathForRole(auth.role),
    user: auth.user,
    workspaceBilling: billingUser ? { plan: billingUser.plan, isPaid: Boolean(billingUser.isPaid),
      planExpiresAt: billingUser.planExpiresAt || null, trialStartDate: billingUser.trialStartDate,
      createdAt: billingUser.createdAt } : { plan: "Blocked" },
    role: auth.role,
    orgRole: auth.orgRole,
    permissions,
    organization: auth.organization
      ? {
          organizationId: auth.organization.organizationId,
          name: auth.organization.name,
          plan: auth.organization.plan,
          status: auth.organization.status,
          limits: auth.organization.limits
        }
      : null,
    workspace: auth.workspace
      ? {
          workspaceId: auth.workspace.workspaceId,
          name: auth.workspace.name
        }
      : null,
    session: {
      sessionId: auth.session.sessionId,
      deviceLabel: auth.session.deviceLabel,
      ip: auth.session.ip,
      mfaVerified: auth.mfaVerified,
      createdAt: auth.session.createdAt,
      expiresAt: auth.session.expiresAt
    }
  });
}
