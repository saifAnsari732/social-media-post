import { NextResponse } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { requireAuth, createSession, attachSessionCookies, revokeSession } from "@/lib/security/session";
import { PERMISSIONS, ROLES, assertCanAssignRole } from "@/lib/security/rbac";
import { getOrganizationContext } from "@/lib/security/tenant";
import { isEmailConfigured, sendWorkspaceInviteEmail } from "@/lib/email";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
export const dynamic = "force-dynamic";
const roles = [ROLES.ORG_ADMIN,ROLES.MANAGER,ROLES.EDITOR,ROLES.VIEWER];
const json = (body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const hash = token=>createHash("sha256").update(token).digest("hex");
export async function GET(req,{params}) {
  const auth=await requireAuth(req,{allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  const db=(await clientPromise).db("postfly");
  if (params.action==="workspaces") {
    const memberships=await db.collection("organization_memberships").find({userId:auth.userId,status:/^active$/i}).toArray();
    const orgs=await db.collection("organizations").find({organizationId:{$in:memberships.map(m=>m.organizationId)},status:{$not:/^suspended$/i}}).toArray();
    return json({items:orgs.map(o=>({organizationId:o.organizationId,name:o.name})),current:auth.organizationId});
  }
  if (params.action!=="members") return json({error:"Not found."},404);
  const allowed=await requireAuth(req,{permission:PERMISSIONS.MANAGE_USERS,allowSecondaryWorkspace:true});
  if (allowed.error) return allowed.error;
  const scope={organizationId:auth.organizationId};
  const members=await db.collection("organization_memberships").find({...scope,status:/^active$/i}).toArray();
  const users=await db.collection("users").find({userId:{$in:members.map(m=>m.userId)}},{projection:{userId:1,name:1,email:1}}).toArray();
  const invites=await db.collection("workspace_invites").find({...scope,status:"pending",expiresAt:{$gt:new Date()}},{projection:{email:1,role:1,expiresAt:1}}).toArray();
  return json({members:members.map(m=>({...m,user:users.find(u=>u.userId===m.userId)})),invites});
}
export async function POST(req,{params}) {
  const auth=await requireAuth(req,{permission:params.action==="invite" ? PERMISSIONS.MANAGE_USERS : null,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  const origin=new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin;
  if (req.headers.get("origin")!==origin) return json({error:"Invalid request origin."},403);
  const input=await req.json().catch(()=>null);
  if (!input) return json({error:"Invalid request."},400);
  const db=(await clientPromise).db("postfly");
  if (params.action==="create-workspace") {
    if (!workspaceAccess(auth.user, Date.now(), auth.role === ROLES.SUPER_ADMIN).allowed)
      return json({error:"Your account needs an active trial or subscription to create a workspace."},402);
    const name=typeof input.name==="string" ? input.name.trim() : "";
    if (!name || name.length>100 || !/^[a-f0-9-]{36}$/i.test(input.requestId || ""))
      return json({error:"Enter a workspace name."},400);
    // Stable per-request IDs make retries safe after a partial provisioning failure.
    const suffix=hash(auth.userId+":"+input.requestId).slice(0,32);
    const organizationId="org_"+suffix, workspaceId="ws_"+suffix;
    const now=new Date().toISOString();
    await db.collection("organizations").updateOne({organizationId,ownerUserId:auth.userId},{$setOnInsert:{
      organizationId,ownerUserId:auth.userId,name,slug:organizationId,status:"Active",
      plan:auth.user.plan || "5-Day Trial",createdAt:now,updatedAt:now,
      limits:{maxUsers:10,maxSocialAccounts:25,maxMonthlyPosts:1000,maxStorageMb:2048}
    }},{upsert:true});
    await db.collection("workspaces").updateOne({organizationId},{$setOnInsert:{
      organizationId,workspaceId,name:"Default Workspace",createdAt:now
    }},{upsert:true});
    await db.collection("organization_memberships").updateOne({organizationId,userId:auth.userId},{$setOnInsert:{
      organizationId,workspaceId,userId:auth.userId,membershipId:"mem_"+suffix,role:ROLES.ORG_OWNER,status:"Active",createdAt:now
    }},{upsert:true});
    return json({success:true,organizationId},201);
  }
  if (params.action==="invite") {
    const email=String(input.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !roles.includes(input.role)) return json({error:"Invalid email or role."},400);
    try { assertCanAssignRole({userId:auth.userId,role:auth.orgRole},"invited-user",input.role); }
    catch { return json({error:"You cannot assign this role."},403); }
    if (!isEmailConfigured()) return json({error:"Email delivery is not configured."},503);
    const existing=await db.collection("users").findOne({email});
    if (existing && await getOrganizationContext(existing.userId,auth.organizationId)) return json({error:"Already a workspace member."},409);
    const token=randomBytes(32).toString("hex");
    const invite={organizationId:auth.organizationId,email,role:input.role,tokenHash:hash(token),status:"pending",
      createdBy:auth.userId,expiresAt:new Date(Date.now()+7*86400000)};
    await db.collection("workspace_invites").insertOne(invite);
    try {
      const sent=await sendWorkspaceInviteEmail({toEmail:email,link:origin+"/join-team#"+token});
      if (!sent.dispatched) throw new Error("Delivery failed");
    } catch {
      await db.collection("workspace_invites").updateOne({_id:invite._id},{$set:{status:"delivery_failed"}});
      return json({error:"Invitation email could not be sent."},502);
    }
    return json({success:true},201);
  }
  if (params.action==="accept" || params.action==="switch") {
    let organizationId=input.organizationId;
    if (params.action==="accept") {
      if (!auth.user.emailVerified || !/^[a-f0-9]{64}$/.test(input.token || "")) return json({error:"Verify your email and use a valid invitation."},400);
      const invite=await db.collection("workspace_invites").findOneAndUpdate({
        tokenHash:hash(input.token),email:auth.user.email.toLowerCase(),status:"pending",expiresAt:{$gt:new Date()}
      },{$set:{status:"accepting"}},{returnDocument:"after"});
      if (!invite) return json({error:"Invitation expired or belongs to another account."},404);
      organizationId=invite.organizationId;
      const org=await db.collection("organizations").findOne({organizationId,status:{$not:/^suspended$/i},deletionPending:{$ne:true}});
      const workspace=await db.collection("workspaces").findOne({organizationId});
      if (!org || !workspace) {
        await db.collection("workspace_invites").updateOne({_id:invite._id},{$set:{status:"invalid"}});
        return json({error:"Workspace unavailable."},403);
      }
      if (await getOrganizationContext(auth.userId,organizationId)) {
        await db.collection("workspace_invites").updateOne({_id:invite._id},{$set:{status:"already_member"}});
        return json({error:"Already a workspace member."},409);
      }
      await db.collection("organization_memberships").updateOne({organizationId,userId:auth.userId},{$set:{
        organizationId,userId:auth.userId,workspaceId:workspace.workspaceId,role:invite.role,status:"Active",updatedAt:new Date().toISOString()
      },$setOnInsert:{membershipId:"mem_"+randomBytes(12).toString("hex"),createdAt:new Date().toISOString()}},{upsert:true});
      const stillAvailable = await db.collection("organizations").findOne({organizationId,status:{$not:/^suspended$/i},deletionPending:{$ne:true}});
      if (!stillAvailable) {
        await db.collection("organization_memberships").deleteOne({organizationId,userId:auth.userId});
        return json({error:"Workspace is being removed. Invitation cannot be accepted."},409);
      }
      await db.collection("workspace_invites").updateOne({_id:invite._id},{$set:{status:"accepted",acceptedBy:auth.userId}});
    }
    const context=await getOrganizationContext(auth.userId,organizationId);
    if (!context || /^suspended$/i.test(context.organization.status || "")) return json({error:"Workspace access denied."},403);
    const bundle=await createSession({user:auth.user,req,mfaVerified:auth.mfaVerified,organizationId,authProvider:auth.session.authProvider});
    await revokeSession(auth.session.sessionId,auth.userId);
    const res=json({success:true});
    attachSessionCookies(res,bundle);
    return res;
  }
  return json({error:"Not found."},404);
}
