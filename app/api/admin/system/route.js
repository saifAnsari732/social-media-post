import { NextResponse } from "next/server";
import { getSystemSettings, updateSystemSettings } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const settings = await getSystemSettings();
    return NextResponse.json({ success: true, settings });
  } catch (error) {
    console.error("System settings GET error:", error?.message);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_SECURITY });
    if (auth.error) return auth.error;

    const body = await req.json();
    const updated = await updateSystemSettings(body);
    return NextResponse.json({ success: true, settings: updated });
  } catch (error) {
    console.error("System settings POST error:", error?.message);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}
