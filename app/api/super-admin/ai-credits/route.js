import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { AGENTS } from "@/lib/marketingIntelligence.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";
export const dynamic="force-dynamic";
const json=(body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function context(req) {
  const auth=await requireAuth(req,{requireSuperAdmin:true});
  if (auth.error) return {error:auth.error};
  if (!auth.mfaEnabled || !auth.mfaVerified) return {error:json({error:"Administrator MFA is required."},403)};
  return {auth,db:(await clientPromise).db("postfly")};
}
export async function GET(req) {
  const ctx=await context(req); if (ctx.error) return ctx.error;
  const period=new Date().toISOString().slice(0,7);
  const [policy,usage,tokens]=await Promise.all([
    ctx.db.collection("ai_credit_policies").findOne({_id:"default"}),
    ctx.db.collection("marketing_credit_usage").aggregate([{$match:{period}},{$group:{_id:null,used:{$sum:"$used"}}}]).toArray(),
    ctx.db.collection("marketing_runs").aggregate([{$match:{status:"completed",createdAt:{$gte:new Date(period+"-01T00:00:00Z")}}},
      {$group:{_id:"$result.model",input:{$sum:"$result.usage.inputTokens"},output:{$sum:"$result.usage.outputTokens"},runs:{$sum:1}}}]).toArray()
  ]);
  return json({policy:policy || {monthlyLimit:100,costs:{}},period,used:usage[0]?.used || 0,tokens});
}
export async function POST(req) {
  const ctx=await context(req); if (ctx.error) return ctx.error;
  if (!isTrustedAppOrigin(req)) return json({error:"Invalid origin."},403);
  const input=await req.json().catch(()=>null);
  if (!Number.isSafeInteger(input?.monthlyLimit) || input.monthlyLimit<0 || input.monthlyLimit>1000000 ||
      !input.costs || Object.keys(AGENTS).some(k=>!Number.isSafeInteger(input.costs[k]) || input.costs[k]<1 || input.costs[k]>1000))
    return json({error:"Enter valid monthly limits and agent costs."},400);
  const costs=Object.fromEntries(Object.keys(AGENTS).map(k=>[k,input.costs[k]]));
  const policy={monthlyLimit:input.monthlyLimit,costs,updatedAt:new Date(),updatedBy:ctx.auth.userId};
  await ctx.db.collection("ai_credit_policies").updateOne({_id:"default"},{$set:policy},{upsert:true});
  await ctx.db.collection("admin_ai_policy_audit").insertOne({...policy});
  return json({success:true});
}
