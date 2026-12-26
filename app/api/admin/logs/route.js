import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const client = await clientPromise;
    const db = client.db("postfly");

    // Fetch real system_logs from MongoDB (never seed fabricated logs).
    const dbLogs = await db.collection("system_logs").find({}).sort({ timestamp: -1 }).limit(50).toArray();

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    const formattedLogs = dbLogs.map(l => ({
      id: l._id?.toString() || l.logId || `log_${Math.random()}`,
      timestamp: l.timestamp || new Date().toISOString(),
      type: l.type || "SYSTEM",
      level: l.level || "INFO",
      source: l.source || "System",
      message: l.message || "Event recorded",
      details: l.details || {}
    }));

    return NextResponse.json({
      success: true,
      todayDate: todayStr,
      todayStats: {
        totalEventsToday: formattedLogs.length,
        webhooksToday: formattedLogs.filter(l => l.type === "WEBHOOK" || l.type === "PAYMENT").length,
        postsToday: formattedLogs.filter(l => l.type === "POST_PUBLISHED" || l.type === "CRON").length,
        channelsToday: formattedLogs.filter(l => l.type === "CHANNEL_CONNECTED" || l.type === "TENANT").length,
        errorsToday: formattedLogs.filter(l => l.level === "ERROR").length
      },
      logs: formattedLogs
    });
  } catch (error) {
    console.error("Admin logs API error:", error);
    return NextResponse.json({ error: "Failed to fetch today's logs" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.CREATE });
    if (auth.error) return auth.error;

    const body = await req.json();
    const { type, level, source, message, details } = body;

    const client = await clientPromise;
    const db = client.db("postfly");

    const newLog = {
      logId: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: type || "CUSTOM_EVENT",
      level: level || "INFO",
      source: source || "System API",
      message: message || "System action logged",
      details: details || {}
    };

    await db.collection("system_logs").insertOne(newLog);

    return NextResponse.json({ success: true, log: newLog });
  } catch (error) {
    console.error("Post log error:", error);
    return NextResponse.json({ error: "Failed to write log" }, { status: 500 });
  }
}
