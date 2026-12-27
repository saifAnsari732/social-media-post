import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_SECURITY });
    if (auth.error) return auth.error;

    const client = await clientPromise;
    const db = client.db("postfly");

    // Fetch the 50 most recent webhook logs
    const logs = await db.collection("webhook_logs")
      .find({}, { projection: { platform: 1, eventType: 1, account: 1, receivedAt: 1, organizationId: 1 } })
      .sort({ receivedAt: -1 })
      .limit(50)
      .toArray();

    return NextResponse.json({ logs }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Webhook Logs Error:", error);
    return NextResponse.json({ error: "Failed to fetch logs" }, { status: 500 });
  }
}
