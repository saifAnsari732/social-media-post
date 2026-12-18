import { randomUUID } from "node:crypto";
import { collection, socialCache, enqueue } from "./store.mjs";
import { SocialSyncService, processEvent } from "./sync.mjs";

export async function scheduleSocial() {
  const cache=await socialCache();
  if (!await cache.set("social:reconcile","1",{NX:true,EX:900})) return;
  const accounts=await (await collection("social_accounts")).find({status:"connected"}).toArray();
  for (const a of accounts) await enqueue(a.tenant,"sync",{platform:a.platform,account:a.id});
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
  } catch {
    await jobs.updateOne(filter,{$set:{status:job.attempts>=5?"dead":"pending",
      error:"Processing failed; check permissions and configuration.",
      available_at:new Date(Date.now()+Math.min(3600,30*2**job.attempts)*1000),updated_at:new Date()},$unset:{lease:"",leaseUntil:""}});
    if (job.kind==="sync") await (await collection("social_accounts")).updateOne({
      tenant:job.tenant,platform:job.payload.platform,id:job.payload.account
    },{$set:{"metadata.syncError":"Sync failed; check permissions or reconnect"}});
  }
  return true;
}
