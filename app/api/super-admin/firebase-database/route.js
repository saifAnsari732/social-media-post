import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import clientPromise from "@/lib/mongodb";
import { readRealtimeOverview, syncRealtimeOverview } from "@/lib/firebaseRealtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };
function unavailable() {
  return NextResponse.json({
    status: "unavailable",
    error: "Realtime Database check failed. Verify the database URL and server service account access."
  }, { status: 503, headers: noStore });
}

export async function GET(req) {
  const auth = await requireAuth(req, { requireSuperAdmin: true });
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ snapshot: await readRealtimeOverview() }, { headers: noStore });
  } catch {
    return unavailable();
  }
}

export async function POST(req) {
  const auth = await requireAuth(req, { requireSuperAdmin: true });
  if (auth.error) return auth.error;
  try {
    const db = (await clientPromise).db("postfly");
    const [totalUsers, totalOrganizations, publishedPosts] = await Promise.all([
      db.collection("users").countDocuments({}),
      db.collection("organizations").countDocuments({}),
      db.collection("posts").countDocuments({ status: /^published$/i })
    ]);
    const result = await syncRealtimeOverview({ totalUsers, totalOrganizations, publishedPosts });
    return NextResponse.json(result, { headers: noStore });
  } catch {
    return unavailable();
  }
}
