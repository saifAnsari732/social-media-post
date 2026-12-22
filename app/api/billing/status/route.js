import { NextResponse } from "next/server";
import { getUserById, getUserBillingHistory } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { billingStatus } from "@/lib/billing/subscriptionStatus.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    const [user, billingHistory] = await Promise.all([
      getUserById(userId),
      getUserBillingHistory(userId)
    ]);

    return NextResponse.json({ success: true, ...billingStatus(user, billingHistory || []) });
  } catch (error) {
    console.error("Billing status API error:", error);
    return NextResponse.json({ error: "Failed to fetch billing status" }, { status: 500 });
  }
}
