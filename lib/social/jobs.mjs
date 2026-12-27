import { randomUUID } from "node:crypto";
import { collection, socialCache, enqueue } from "./store.mjs";
import { SocialSyncService, processEvent } from "./sync.mjs";

export async function scheduleSocial() {
  const cache=await socialCache();
  if (!await cache.set("social:reconcile","1",{NX:true,EX:900})) return;
  const accounts=await (await collection("social_accounts")).find({status:"connected"}).toArray();
  const jobs=await collection("social_jobs");
  for (const a of accounts) {
    const active = await jobs.findOne(
      {
        tenant: a.tenant,
        kind: "sync",
        "payload.platform": a.platform,
        "payload.account": a.id,
        status: { $in: ["pending", "processing"] }
      },
      { projection: { _id: 1 } }
    );
    if (active) continue;
    await enqueue(a.tenant,"sync",{platform:a.platform,account:a.id});
  }
}
function classifyJobError(err) {
  const code = Number(err?.metaCode || 0);
  const msg = String(err?.message || "");
  if (code === 190 || /reconnect account/i.test(msg)) return "Reconnect account: Meta access token expired or revoked.";
  if ([10, 200, 294].includes(code) || /permission/i.test(msg)) return "Permission denied: verify required Meta scopes and Page tasks.";
  if ([4, 17, 32, 613].includes(code) || /rate limit/i.test(msg)) return "Rate limited by Meta; automatic retry scheduled.";
  if (/credentials missing/i.test(msg)) return "Meta app credentials are not configured.";
  return "Processing failed; check permissions, token status, and configuration.";
}

export async function runSocialJob() {
  const jobs=await collection("social_jobs");
  const lease=randomUUID(), now=new Date();
  const job=await jobs.findOneAndUpdate({
    $or:[{status:"pending",available_at:{$lte:now}},{status:"processing",leaseUntil:{$lte:now}}]
  },{$set:{status:"processing",lease,leaseUntil:new Date(Date.now()+900000),updated_at:now},$inc:{attempts:1}},
    {sort:{available_at:1},returnDocument:"after"});
  if (!job) return false;
  const filter={_id:job._id,lease};
  try {
    if (job.kind==="sync") await SocialSyncService.sync(job.tenant,job.payload.platform,job.payload.account);
    else if (job.kind==="event") await processEvent(job.tenant,job.payload);
    else if (["posts","comments","conversations","messages"].includes(job.kind)) await SocialSyncService.page(job.tenant,job.kind,job.payload);
    else throw new Error("Unknown job kind");
    await jobs.updateOne(filter,{$set:{status:"done",error:null,updated_at:new Date()},$unset:{lease:"",leaseUntil:""}});
    if (["posts","comments","conversations","messages"].includes(job.kind)) {
      await SocialSyncService.finalizeIfComplete(job.tenant,job.payload.platform,job.payload.account,job.id);
    }
  } catch (err) {
    const safeError = classifyJobError(err);
    const nonRetryable = Number(err?.metaCode) === 190 || /reconnect account|account unavailable/i.test(String(err?.message || ""));
    const nextStatus = nonRetryable || job.attempts>=5 ? "dead" : "pending";
    await jobs.updateOne(filter,{$set:{status:nextStatus,
      error:safeError,
      available_at:new Date(Date.now()+Math.min(3600,30*2**job.attempts)*1000),updated_at:new Date()},$unset:{lease:"",leaseUntil:""}});
    if ((job.kind==="sync" || nextStatus==="dead" || Number(err?.metaCode)===190) && job.payload?.platform && job.payload?.account) {
      if (!/account unavailable/i.test(String(err?.message || ""))) {
        const isReconnect = Number(err?.metaCode) === 190 || /reconnect account/i.test(String(err?.message || ""));
        await (await collection("social_accounts")).updateOne({
          tenant:job.tenant,platform:job.payload.platform,id:job.payload.account
        },{$set:{"metadata.syncError":safeError,...(isReconnect ? {status:"reconnect"} : {})}});
      }
    }
  }
  return true;
}
