import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { leadRule } from "@/lib/leadAutomation.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";
export const dynamic="force-dynamic";
const json=(data,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.READ,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  const db=(await clientPromise).db("postfly");
  const scope={organizationId:auth.organizationId};
  const [rules,notifications]=await Promise.all([
    db.collection("lead_automation_rules").find(scope).sort({createdAt:-1}).limit(100).toArray(),
    db.collection("workspace_notifications").find({...scope,userId:auth.userId}).sort({createdAt:-1}).limit(50).toArray()
  ]);
  return json({rules,notifications});
}
export async function POST(req) {
  if (!isTrustedAppOrigin(req)) return json({error:"Invalid origin."},403);
  const input=await req.json().catch(()=>null);
  if (input?.readId) {
    const auth=await requireAuth(req,{permission:PERMISSIONS.READ,allowSecondaryWorkspace:true});
    if (auth.error) return auth.error;
    const db=(await clientPromise).db("postfly");
    const result=await db.collection("workspace_notifications").updateOne({_id:input.readId,organizationId:auth.organizationId,userId:auth.userId},{$set:{readAt:new Date()}});
    return result.matchedCount ? json({success:true}) : json({error:"Notification not found."},404);
  }
  const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  const db=(await clientPromise).db("postfly");
  const scope={organizationId:auth.organizationId};
  if (input?.toggleId) {
    const result=await db.collection("lead_automation_rules").updateOne({...scope,_id:input.toggleId},
      {$set:{enabled:input.enabled===true,updatedAt:new Date(),enabledAt:new Date(),ownerId:auth.userId}});
    return result.matchedCount ? json({success:true}) : json({error:"Rule not found."},404);
  }
  let rule;
  try { rule=leadRule(input); } catch(e) { return json({error:e.message},400); }
  if (rule.action==="assign" && !await db.collection("organization_memberships").findOne({...scope,userId:rule.assignee,status:/^active$/i}))
    return json({error:"Assignee must be an active workspace member."},400);
  if (await db.collection("lead_automation_rules").countDocuments(scope)>=100) return json({error:"Workspace rule limit reached."},409);
  const now=new Date();
  await db.collection("lead_automation_rules").insertOne({_id:randomUUID(),...scope,...rule,createdBy:auth.userId,ownerId:auth.userId,createdAt:now,enabledAt:now});
  return json({success:true},201);
}
