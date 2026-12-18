import { NextResponse } from "next/server";
import { getAccounts } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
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
  return NextResponse.json({ status: await checkSocialConnection(account) }, { headers: { "Cache-Control": "no-store" } });
}
