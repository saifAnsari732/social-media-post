import { NextResponse } from "next/server";
import { getUserById, getUserBillingHistory } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS, hasPermission } from "@/lib/security/rbac";
import { billingStatus } from "@/lib/billing/subscriptionStatus.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const userId = auth.organization?.ownerUserId || auth.userId;
    const canManageBilling = await hasPermission(auth, PERMISSIONS.MANAGE_BILLING);

    const [user, billingHistory] = await Promise.all([
      getUserById(userId),
      canManageBilling ? getUserBillingHistory(userId) : Promise.resolve([])
    ]);

    return NextResponse.json({ success: true, ...billingStatus(user, billingHistory || []) });
  } catch (error) {
    console.error("Billing status API error:", error);
    return NextResponse.json({ error: "Failed to fetch billing status" }, { status: 500 });
  }
}
