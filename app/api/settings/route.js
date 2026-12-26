import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { encryptSecret } from "@/lib/security/crypto";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;
    const db = (await clientPromise).db("postfly");

    const settings = await db.collection("settings").findOne({ userId: auth.userId });
    if (!settings) return NextResponse.json({ settings: {} });
    // Never return raw API keys or secrets to browser JS.
    const { geminiApiKey, _id, ...safeSettings } = settings;
    return NextResponse.json({
      settings: {
        ...safeSettings,
        hasGeminiApiKey: Boolean(geminiApiKey)
      }
    });
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch settings" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE });
    if (auth.error) return auth.error;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid settings payload." }, { status: 400 });
    }

    const db = (await clientPromise).db("postfly");
    const allowed = {};
    if (typeof body.timezone === "string") allowed.timezone = body.timezone.slice(0, 64);
    if (typeof body.defaultTone === "string") allowed.defaultTone = body.defaultTone.slice(0, 64);
    if (typeof body.defaultHashtagCount === "number" && Number.isFinite(body.defaultHashtagCount)) {
      allowed.defaultHashtagCount = Math.max(0, Math.min(30, Math.floor(body.defaultHashtagCount)));
    }
    if (typeof body.notificationsEnabled === "boolean") allowed.notificationsEnabled = body.notificationsEnabled;
    if (body.brandName !== undefined && typeof body.brandName === "string") allowed.brandName = body.brandName.slice(0, 120);
    if (body.geminiApiKey !== undefined) {
      if (body.geminiApiKey === "" || body.geminiApiKey === null) {
        allowed.geminiApiKey = "";
      } else if (typeof body.geminiApiKey === "string") {
        allowed.geminiApiKey = encryptSecret(body.geminiApiKey.trim());
      }
    }

    await db.collection("settings").updateOne(
      { userId: auth.userId },
      { $set: { ...allowed, userId: auth.userId, organizationId: auth.organizationId, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
