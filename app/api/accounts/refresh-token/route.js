import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAccountById } from "@/lib/db";
import { assertTenantOwnership } from "@/lib/security/tenant";
import { refreshSocialAccessToken } from "@/lib/security/socialIntegration";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const { accountId } = await req.json();
    if (!accountId) {
      return NextResponse.json({ error: "accountId is required." }, { status: 400 });
    }

    const account = await getAccountById(accountId, { organizationId: auth.organizationId, userId: auth.userId });
    if (!account) {
      return NextResponse.json({ error: "Social account not found." }, { status: 404 });
    }

    // Strict multi-tenant IDOR check
    await assertTenantOwnership(auth, account, "social_account", { ip: auth.ip, userAgent: auth.userAgent });

    const result = await refreshSocialAccessToken(account);
    // NEVER return raw accessToken or refreshToken to frontend JS
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const status = error.statusCode || 400;
    return NextResponse.json({ error: error.message || "Failed to refresh token." }, { status });
  }
}
