import { timingSafeEqual } from "node:crypto";
import { scheduleSocial, runSocialJob } from "@/lib/social/jobs.mjs";
import { scheduleGmbSync, runGmbSyncJob } from "@/lib/gmbSync.mjs";
import clientPromise from "@/lib/mongodb";
import { runMetaLeadJob } from "@/lib/metaLeadQueue.mjs";
import { runSyncQueues } from "@/lib/runSyncQueues.mjs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(req) {
  const expected=process.env.CRON_SECRET ? Buffer.from("Bearer "+process.env.CRON_SECRET) : null;
  const provided=Buffer.from(req.headers.get("authorization") || "");
  if (!expected || expected.length!==provided.length || !timingSafeEqual(expected,provided))
    return Response.json({error:"Unauthorized."},{status:401});
  const result = await runSyncQueues({
    leadsProcessed: { run: async () => runMetaLeadJob((await clientPromise).db("postfly")) },
    processed: { schedule: scheduleSocial, run: runSocialJob },
    gmbProcessed: { schedule: scheduleGmbSync, run: runGmbSyncJob }
  }, Date.now() + 220000);
  return Response.json(result, { status: result.failed.length ? 503 : 200 });
}
