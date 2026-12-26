import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const body = await req.json().catch(() => ({}));
    const client = await clientPromise;
    const db = client.db("postfly");

    const now = new Date();
    const dateStr = now.toISOString().split("T")[0]; // YYYY-MM-DD

    const clickRecord = {
      userId: auth.userId,
      organizationId: auth.organizationId,
      userName: auth.user?.name || "Creator",
      userEmail: auth.user?.email || "user@platform.local",
      mediaType: body.isVideo ? "video" : (body.mediaType || "media"),
      fileName: body.fileName || "unknown",
      hasCaption: Boolean(body.hasCaption),
      dateStr,
      timestamp: now.toISOString(),
      createdAt: now
    };

    await db.collection("ai_scan_clicks").insertOne(clickRecord);

    return NextResponse.json({ success: true, logged: true });
  } catch (err) {
    console.error("Error logging AI scan click:", err?.message);
    return NextResponse.json({ success: false, error: "Failed to log scan click" }, { status: 500 });
  }
}

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const client = await clientPromise;
    const db = client.db("postfly");

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    const allClicks = await db.collection("ai_scan_clicks")
      .find({})
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray();

    // Calculate totals
    const todayTotal = allClicks.filter(c => c.dateStr === todayStr).length;
    const allTimeTotal = allClicks.length;

    // Group clicks by user
    const userMap = {};
    for (const c of allClicks) {
      const uid = c.userId || c.userEmail || "anonymous";
      if (!userMap[uid]) {
        userMap[uid] = {
          userId: c.userId || "N/A",
          userName: c.userName || "Creator",
          userEmail: c.userEmail || "user@platform.local",
          todayClicks: 0,
          totalClicks: 0,
          lastScanTime: c.timestamp,
          lastMediaType: c.mediaType || "video"
        };
      }
      userMap[uid].totalClicks++;
      if (c.dateStr === todayStr) {
        userMap[uid].todayClicks++;
      }
      if (!userMap[uid].lastScanTime || new Date(c.timestamp) > new Date(userMap[uid].lastScanTime)) {
        userMap[uid].lastScanTime = c.timestamp;
        userMap[uid].lastMediaType = c.mediaType;
      }
    }

    const userStats = Object.values(userMap).sort((a, b) => b.todayClicks - a.todayClicks || b.totalClicks - a.totalClicks);

    return NextResponse.json({
      success: true,
      todayStr,
      todayTotal,
      allTimeTotal,
      userStats,
      recentClicks: allClicks.slice(0, 20)
    });
  } catch (err) {
    console.error("Error fetching AI scan clicks:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
