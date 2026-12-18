import { timingSafeEqual } from "node:crypto";
import { scheduleSocial, runSocialJob } from "@/lib/social/jobs.mjs";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(req) {
  const expected=process.env.CRON_SECRET ? Buffer.from("Bearer "+process.env.CRON_SECRET) : null;
  const provided=Buffer.from(req.headers.get("authorization") || "");
  if (!expected || expected.length!==provided.length || !timingSafeEqual(expected,provided))
    return Response.json({error:"Unauthorized."},{status:401});
  await scheduleSocial();
  let processed=0;
  const deadline=Date.now()+220000;
  while (Date.now()<deadline && await runSocialJob()) processed++;
  return Response.json({processed});
}
