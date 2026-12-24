import { cookies, headers } from "next/headers";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
import { isPlatformAdminRole } from "@/lib/security/rbac";
import { redirect } from "next/navigation";
import DashboardShell from "@/components/layout/DashboardShell";
import {
  ACCESS_TOKEN_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SUPER_ADMIN_COOKIE_NAME,
  validateSessionFromCookie,
  verifyAccessToken
} from "@/lib/security/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }) {
  let initialUser = null;

  try {
    const cookieStore = cookies();
    const stdCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const saCookie = cookieStore.get(SUPER_ADMIN_COOKIE_NAME)?.value;
    const accessCookie = cookieStore.get(ACCESS_TOKEN_COOKIE_NAME)?.value;
    const sessionCookie = stdCookie || saCookie;

    let accessValid = true;
    let accessClaims = null;
    if (accessCookie) {
      accessClaims = verifyAccessToken(accessCookie);
      if (!accessClaims) accessValid = false;
    }

    if (sessionCookie && accessValid) {
      const auth = await validateSessionFromCookie(sessionCookie);
      if (auth) {
        if (auth.mfaEnabled && !auth.mfaVerified) {
          redirect("/login?mfa=1");
        }
        if (auth.user.status === "Suspended" || auth.user.status === "Blocked") {
          redirect("/login");
        }
        const matchesAccess =
          !accessClaims ||
          (accessClaims.sid === auth.session.sessionId && accessClaims.sub === auth.userId);
        if (matchesAccess && auth.user?.userId) {
          const path = headers().get("x-postfly-pathname") || "";
          const accountPage = ["/billing", "/profile", "/settings"].some(p => path === p || path.startsWith(p + "/"));
          if (!accountPage && !workspaceAccess(auth.user, Date.now(), isPlatformAdminRole(auth.role)).allowed) {
            redirect("/billing?reason=expired");
          }
          initialUser = {
            userId: auth.user.userId,
            name: auth.user.name,
            email: auth.user.email,
            role: auth.role,
            plan: auth.user.plan,
            isPaid: Boolean(auth.user.isPaid),
            planExpiresAt: auth.user.planExpiresAt || null,
            organizationId: auth.organization?.organizationId || null,
            createdAt: auth.user.createdAt,
            trialStartDate: auth.user.trialStartDate
          };
        }
      }
    }
  } catch (err) {
    // Allow NEXT_REDIRECT to propagate; otherwise fall back to client verification
    if (err?.digest?.startsWith?.("NEXT_REDIRECT")) {
      throw err;
    }
  }

  return <DashboardShell initialUser={initialUser}>{children}</DashboardShell>;
}
