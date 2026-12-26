import { randomUUID } from "node:crypto";
import { AGENTS, businessProfile, runMarketingAgent } from "./marketingIntelligence.mjs";
import { resolveWorkspaceAI } from "./ai/workspace";

export async function runWorkspaceAgent(db, organizationId, userId, agent, question) {
  if (!Object.hasOwn(AGENTS,agent)) throw new Error("Unknown agent.");
  const scope = {organizationId};
  const profile = await db.collection("business_profiles").findOne(scope);
  const controls = await db.collection("marketing_controls").findOne(scope);
  if (!profile?.approved) throw new Error("Save and approve the business profile first.");
  if (controls?.enabled && !controls.enabled.includes(agent)) throw new Error("Agent is disabled.");
  const period = new Date().toISOString().slice(0,7);
  const policy = await db.collection("ai_credit_policies").findOne({_id:"default"});
  const limit = Number.isSafeInteger(policy?.monthlyLimit) && policy.monthlyLimit >= 0 ? policy.monthlyLimit : 100;
  const cost = Number.isSafeInteger(policy?.costs?.[agent]) && policy.costs[agent] > 0 ? policy.costs[agent] : 1;
  const id = `${organizationId}:${period}`;
  const usage = db.collection("marketing_credit_usage");
  await usage.updateOne({_id:id},{$setOnInsert:{organizationId,period,used:0}},{upsert:true});
  const reserved = await usage.updateOne({_id:id,used:{$lte:limit-cost}},{$inc:{used:cost}});
  if (!reserved.modifiedCount) throw new Error("Monthly AI credits exhausted.");
  const runId = randomUUID();
  const runs = db.collection("marketing_runs");
  try {
    await runs.insertOne({...scope,runId,agent,status:"running",createdAt:new Date(),createdBy:userId,cost});
    const context = ["performance","assistant","leads"].includes(agent) ? {
      importedLeads:await db.collection("crm_leads").countDocuments(scope),
      importedStatuses:await db.collection("crm_leads").aggregate([{$match:scope},{$group:{_id:"$status",count:{$sum:1}}}]).toArray()
    } : {};
    const configured = await db.collection("workspace_ai_settings").findOne(scope);
    const ai = configured ? await resolveWorkspaceAI(db, organizationId, "marketing") : null;
    const result = await runMarketingAgent({agent,profile:businessProfile(profile),question,context,ai,
      grounded:["market","competitors","audience","festivals","trends"].includes(agent)});
    await runs.updateOne({...scope,runId},{$set:{status:"completed",result,finishedAt:new Date()}});
    return {runId,result};
  } catch (error) {
    await usage.updateOne({_id:id},{$inc:{used:-cost}});
    await runs.updateOne({...scope,runId},{$set:{status:"failed",error:"AI provider request failed.",finishedAt:new Date()}}).catch(()=>{});
    throw error;
  }
}
