import { timingSafeEqual } from "node:crypto";
import { scheduleSocial, runSocialJob } from "@/lib/social/jobs.mjs";
import { scheduleGmbSync, runGmbSyncJob } from "@/lib/gmbSync.mjs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(req) {
  const expected=process.env.CRON_SECRET ? Buffer.from("Bearer "+process.env.CRON_SECRET) : null;
  const provided=Buffer.from(req.headers.get("authorization") || "");
  if (!expected || expected.length!==provided.length || !timingSafeEqual(expected,provided))
    return Response.json({error:"Unauthorized."},{status:401});
  await scheduleSocial();
  await scheduleGmbSync().catch(()=>{});
  let processed=0;
  let gmbProcessed=0;
  const deadline=Date.now()+220000;
  while (Date.now()<deadline) {
    const s = await runSocialJob();
    if (s) processed++;
    const g = await runGmbSyncJob().catch(()=>false);
    if (g) gmbProcessed++;
    if (!s && !g) break;
  }
  return Response.json({processed,gmbProcessed});
}
