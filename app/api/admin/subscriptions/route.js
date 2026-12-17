import { NextResponse } from "next/server";
import { getAllInvoices } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_BILLING });
    if (auth.error) return auth.error;

    const invoices = await getAllInvoices();
    return NextResponse.json({
      success: true,
      invoices,
      count: invoices.length
    });
  } catch (error) {
    console.error("Admin invoices fetch error:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch invoices" }, { status: 500 });
  }
}
