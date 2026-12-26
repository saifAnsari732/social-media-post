import clientPromise from "@/lib/mongodb";
import { dispatchAuthorized } from "@/lib/scheduledPublishing.mjs";

export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function GET(req) {
  if (!dispatchAuthorized(req.headers.get("authorization"), process.env.SCHEDULE_DISPATCH_SECRET)) {
    return reply({ error: "Unauthorized." }, 401);
  }
  if (!process.env.DATABASE_URL) return reply({ error: "Storage unavailable." }, 503);
  try {
    const db = (await clientPromise).db("postfly");
    await db.command({ ping: 1 });
    const due = await db.collection("posts").countDocuments({
      status: "Scheduled", scheduledDispatchAt: { $lte: new Date() }, organizationId: { $type: "string" }
    }, { maxTimeMS: 3000 });
    return reply({ storage: "available", dispatchAuthentication: "verified", due });
  } catch {
    return reply({ error: "Storage unavailable." }, 503);
  }
}
