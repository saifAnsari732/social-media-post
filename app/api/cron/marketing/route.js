import { timingSafeEqual } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { localDayAndHour } from "@/lib/marketingIntelligence.mjs";
import { runWorkspaceAgent } from "@/lib/marketingRuns";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { getWorkspaceBillingUser } from "@/lib/security/session";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(req) {
  const expected = process.env.CRON_SECRET ? Buffer.from("Bearer " + process.env.CRON_SECRET) : null;
  const supplied = Buffer.from(req.headers.get("authorization") || "");
  if (!expected || expected.length !== supplied.length || !timingSafeEqual(expected,supplied))
    return Response.json({error:"Unauthorized."},{status:401});
  const db = (await clientPromise).db("postfly");
  const jobs = db.collection("marketing_daily_jobs");
  let completed=0, failed=0;
  const deadline=Date.now()+220000;
  const controls=await db.collection("marketing_controls").find({dailyEnabled:true}).toArray();
  let index=0;
  async function worker() {
    while (index<controls.length && Date.now()<deadline) {
      const control=controls[index++];
      if (!control.enabled?.includes("market")) continue;
      const profile=await db.collection("business_profiles").findOne({organizationId:control.organizationId,approved:true});
      if (!profile) continue;
      let local;
      try { local=localDayAndHour(profile.timezone); } catch { continue; }
      // A daily scheduler can arrive before local 10 AM. Pick up the last eligible day.
      if (local.hour<10) local.day=new Date(Date.parse(local.day+"T00:00:00Z")-86400000).toISOString().slice(0,10);
      const id=control.organizationId+":"+local.day;
      const now=new Date();
      await jobs.updateOne({_id:id},{$setOnInsert:{organizationId:control.organizationId,day:local.day,attempts:0,status:"pending"}},{upsert:true});
      const job=await jobs.findOneAndUpdate({_id:id,status:{$in:["pending","failed","running"]},attempts:{$lt:3},
        $or:[{leaseUntil:{$exists:false}},{leaseUntil:{$lte:now}}]},
        {$set:{status:"running",leaseUntil:new Date(Date.now()+300000)},$inc:{attempts:1}},{returnDocument:"after"});
      if (!job) continue;
      try {
        const [member,user,org]=await Promise.all([
          db.collection("organization_memberships").findOne({organizationId:control.organizationId,userId:control.updatedBy,status:/^active$/i}),
          db.collection("users").findOne({userId:control.updatedBy}),
          db.collection("organizations").findOne({organizationId:control.organizationId,status:/^active$/i})
        ]);
        const authCtx={userId:control.updatedBy,user,orgRole:member?.role,organizationId:control.organizationId,organization:org};
        if (!member || !user || !org || /^(suspended|blocked|disabled|deleted)$/i.test(user.status || "") ||
            !await hasPermission(authCtx,PERMISSIONS.MANAGE_INTEGRATIONS))
          throw new Error("Schedule owner no longer has access.");
        const billingUser=await getWorkspaceBillingUser(authCtx);
        if (!workspaceAccess(billingUser).allowed)
          throw new Error("Workspace subscription expired.");
        const result=await runWorkspaceAgent(db,control.organizationId,control.updatedBy,"market","Daily market research for the business. Include current sources and actionable opportunities.");
        await jobs.updateOne({_id:id},{$set:{status:"completed",runId:result.runId,finishedAt:new Date()},$unset:{leaseUntil:""}});
        completed++;
      } catch {
        await jobs.updateOne({_id:id},{$set:{status:"failed",error:"Check access, credits and AI configuration."},$unset:{leaseUntil:""}});
        failed++;
      }
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return Response.json({completed,failed});
}
