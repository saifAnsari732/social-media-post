import { NextResponse } from "next/server";
import { getAccounts } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { refreshSocialAccessToken } from "@/lib/security/socialIntegration";
import { checkSocialConnection, inspectSocialConnection } from "@/lib/socialConnectionCheck.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const { accountId } = (await req.json().catch(() => null)) || {};
  if (typeof accountId !== "string" || !accountId) return NextResponse.json({ error: "Choose an account." }, { status: 400 });
  const accounts = await getAccounts(auth.userId, auth.organizationId);
  const account = accounts.find(entry => String(entry._id) === accountId);
  if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  let result = await inspectSocialConnection(account);
  const canAutoRefresh =
    result.status === "reconnect" &&
    ((["youtube", "gmb", "twitter", "linkedin", "pinterest"].includes(account.platform) && account.refreshToken) ||
      (account.platform === "threads" && account.accessToken));
  if (canAutoRefresh && await hasPermission(auth, PERMISSIONS.MANAGE_INTEGRATIONS)) {
    try {
      const { accessToken } = await refreshSocialAccessToken(account, { includeToken: true });
      result = await inspectSocialConnection({ ...account, accessToken });
    } catch {
      // Leave the reconnect status visible if the provider rejects the refresh.
    }
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
