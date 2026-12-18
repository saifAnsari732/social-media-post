import { NextResponse } from "next/server";
import { getAccounts } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { refreshSocialAccessToken } from "@/lib/security/socialIntegration";
import { checkSocialConnection } from "@/lib/socialConnectionCheck.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const { accountId } = (await req.json().catch(() => null)) || {};
  if (typeof accountId !== "string" || !accountId) return NextResponse.json({ error: "Choose an account." }, { status: 400 });
  const accounts = await getAccounts(auth.userId, auth.organizationId);
  const account = accounts.find(entry => String(entry._id) === accountId);
  if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  let status = await checkSocialConnection(account);
  if (status === "reconnect" && account.platform === "youtube" && account.refreshToken &&
      await hasPermission(auth, PERMISSIONS.MANAGE_INTEGRATIONS)) {
    try {
      const { accessToken } = await refreshSocialAccessToken(account, { includeToken: true });
      status = await checkSocialConnection({ ...account, accessToken });
    } catch {
      // Leave the reconnect status visible if the provider rejects the refresh.
    }
  }
  return NextResponse.json({ status }, { headers: { "Cache-Control": "no-store" } });
}
