import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;
    const userId = auth.userId;
    const client = await clientPromise;
    const db = client.db();

    const settings = await db.collection("settings").findOne({ userId });
    return NextResponse.json({ settings: settings || {} });
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch settings" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE });
    if (auth.error) return auth.error;
    const userId = auth.userId;
    const updates = await req.json();
    delete updates.userId;
    delete updates.organizationId;
    delete updates._id;
    const client = await clientPromise;
    const db = client.db();

    await db.collection("settings").updateOne(
      { userId },
      { $set: { ...updates, userId, organizationId: auth.organizationId, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );
    
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
