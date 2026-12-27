import { randomUUID } from "node:crypto";
import { LEAD_STATUSES } from "./marketingIntelligence.mjs";
import { hasPermission, PERMISSIONS } from "./security/rbac.js";
import { workspaceAccess } from "./billing/accessPolicy.mjs";
export function leadRule(input) {
  if (!input || typeof input.name!=="string" || !input.name.trim() || input.name.length>100 ||
      !["created","status_changed"].includes(input.trigger) || !["assign","follow_up","notify"].includes(input.action) ||
      (input.status && !LEAD_STATUSES.includes(input.status)) ||
      (input.action==="assign" && (typeof input.assignee!=="string" || !input.assignee)) ||
      (input.action==="follow_up" && (!Number.isSafeInteger(input.hours) || input.hours<1 || input.hours>8760)))
    throw new Error("Invalid lead automation rule.");
  return {name:input.name.trim(),trigger:input.trigger,status:input.status || "",action:input.action,
    assignee:input.action==="assign"?input.assignee:null,hours:input.action==="follow_up"?input.hours:null,enabled:input.enabled===true};
}
export function leadEvent(kind,status,actor) {
  return {id:randomUUID(),kind,status,actor,at:new Date()};
}
export async function processLeadAutomation(db,deadline=Date.now()+60000) {
  const leads=db.collection("crm_leads"), rules=db.collection("lead_automation_rules");
  let processed=0;
  while(Date.now()<deadline) {
    const lease=randomUUID(), now=new Date();
    const lead=await leads.findOneAndUpdate({"pendingAutomation.id":{$exists:true},
      $or:[{automationLeaseUntil:{$exists:false}},{automationLeaseUntil:{$lte:now}}]},
      {$set:{automationLease:lease,automationLeaseUntil:new Date(Date.now()+120000)}},{returnDocument:"after"});
    if (!lead) break;
    const event=lead.pendingAutomation[0];
    try {
      const active=await rules.find({organizationId:lead.organizationId,enabled:true,trigger:event.kind,
        createdAt:{$lte:event.at},enabledAt:{$lte:event.at}}).toArray();
      for (const rule of active) {
        if (rule.status && rule.status!==event.status) continue;
        const [owner,member,org]=await Promise.all([
          db.collection("users").findOne({userId:rule.ownerId}),
          db.collection("organization_memberships").findOne({organizationId:lead.organizationId,userId:rule.ownerId,status:/^active$/i}),
          db.collection("organizations").findOne({organizationId:lead.organizationId})
        ]);
        if (!owner || !member || !org || /^(suspended|blocked|disabled|deleted)$/i.test(owner.status || "") ||
            /^suspended$/i.test(org.status || "") || !await hasPermission({user:owner,orgRole:member.role,organizationId:lead.organizationId},PERMISSIONS.MANAGE_INTEGRATIONS)) continue;
        const primaryId=owner.organizationId || `org_${String(owner.userId).replace(/^usr_/, "")}`;
        const billingUser=primaryId===lead.organizationId ? owner : org.ownerUserId
          ? await db.collection("users").findOne({userId:org.ownerUserId}) : null;
        if (!workspaceAccess(billingUser).allowed) continue;
        const marker=event.id+":"+rule._id;
        const scope={_id:lead._id,organizationId:lead.organizationId,automationLease:lease};
        const changes={};
        if (rule.action==="assign") {
          const member=await db.collection("organization_memberships").findOne({organizationId:lead.organizationId,userId:rule.assignee,status:/^active$/i});
          if (!member) continue;
          changes.assignee=rule.assignee;
        } else if (rule.action==="follow_up") changes.followUpAt=new Date(new Date(event.at).getTime()+rule.hours*3600000);
        else if (rule.action==="notify") {
          const recipient=rule.assignee || (event.actor === "system:webhook" ? rule.ownerId : event.actor);
          const member=await db.collection("organization_memberships").findOne({organizationId:lead.organizationId,userId:recipient,status:/^active$/i});
          if (member) await db.collection("workspace_notifications").updateOne({_id:marker},{$setOnInsert:{
            organizationId:lead.organizationId,userId:recipient,kind:"lead",leadId:lead.id,createdAt:new Date(),readAt:null
          }},{upsert:true});
        }
        await leads.updateOne({...scope,automationApplied:{$ne:marker}},{$set:{...changes,updatedAt:new Date()},
          $addToSet:{automationApplied:marker},$push:{activity:{type:"automation",ruleId:String(rule._id),at:new Date()}}});
      }
      await leads.updateOne({_id:lead._id,organizationId:lead.organizationId,automationLease:lease},
        {$pull:{pendingAutomation:{id:event.id}},$unset:{automationLease:"",automationLeaseUntil:""}});
      processed++;
    } catch {
      await leads.updateOne({_id:lead._id,organizationId:lead.organizationId,automationLease:lease},
        {$set:{automationLeaseUntil:new Date(Date.now()+60000)}});
    }
  }
  return processed;
}
