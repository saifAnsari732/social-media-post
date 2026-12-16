import { NextResponse } from "next/server";
import { getAllInvoices, getUserById, isAdminUser } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const userIdHeader = req.headers.get("x-user-id");
    if (!userIdHeader || userIdHeader === "undefined" || userIdHeader === "null") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const requestingUser = await getUserById(userIdHeader);
    if (!isAdminUser(requestingUser, userIdHeader)) {
      return NextResponse.json({ error: "Forbidden. Admin access required." }, { status: 403 });
    }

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
