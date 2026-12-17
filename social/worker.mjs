import { query, redis, enqueue } from "../lib/social/store.mjs";
import { SocialSyncService, processEvent } from "../lib/social/sync.mjs";
import { open, graph } from "../lib/social/meta.mjs";

const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function schedule() {
  const cache = await redis();
  if (!await cache.set("social:reconcile", "1", { NX:true, EX:900 })) return;
  const { rows } = await query("SELECT tenant,platform,id FROM social_accounts WHERE status='connected'");
  for (const a of rows) await enqueue(a.tenant,"sync",{ platform:a.platform,account:a.id });
}
async function runOne() {
  const { rows } = await query(`UPDATE social_jobs SET status='processing',attempts=attempts+1,updated_at=now()
    WHERE id=(SELECT id FROM social_jobs WHERE (status='pending' AND available_at<=now())
      OR (status='processing' AND updated_at<now()-interval '15 minutes')
      ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`);
  const job = rows[0];
  if (!job) return false;
  try {
    if (job.kind === "sync") await SocialSyncService.sync(job.tenant,job.payload.platform,job.payload.account);
    else if (job.kind === "event") await processEvent(job.tenant,job.payload);
    else if (["posts","comments","conversations","messages"].includes(job.kind)) await SocialSyncService.page(job.tenant,job.kind,job.payload);
    else throw new Error("Unknown job kind");
    await query("UPDATE social_jobs SET status='done',error=NULL,updated_at=now() WHERE id=$1",[job.id]);
  } catch {
    // Provider errors can contain credentials. Persist a safe failure category.
    await query(`UPDATE social_jobs SET status=CASE WHEN attempts>=5 THEN 'dead' ELSE 'pending' END,
      error='Processing failed; check account permissions and service configuration',
      available_at=now()+($2 * interval '1 second'),updated_at=now() WHERE id=$1`,[job.id,Math.min(3600,30*2**job.attempts)]);
    if (job.kind === "sync") await query(`UPDATE social_accounts SET metadata=metadata || $4::jsonb
      WHERE tenant=$1 AND platform=$2 AND id=$3`,[job.tenant,job.payload.platform,job.payload.account,{ syncError:"Sync failed; check permissions or reconnect" }]);
  }
  return true;
}
while (true) {
  try {
    await schedule();
    if (!await runOne()) await sleep(1500);
  } catch { console.error("Social worker unavailable"); await sleep(5000); }
}
