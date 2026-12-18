import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { encryptSecret, decryptSecret } from "@/lib/security/crypto";
import { AGENTS, businessProfile, makeLead, LEAD_STATUSES } from "@/lib/marketingIntelligence.mjs";
import { runWorkspaceAgent } from "@/lib/marketingRuns";
import { leadEvent } from "@/lib/leadAutomation.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 90;
const json = (data,status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
const publicLead = row => ({...JSON.parse(decryptSecret(row.details)), id:row.id,source:row.source,
  status:row.status,assignee:row.assignee,activity:row.activity,createdAt:row.createdAt,updatedAt:row.updatedAt,
  followUpAt:row.followUpAt,notes:row.notes ? decryptSecret(row.notes) : ""});
async function setup(req, permission) {
  const auth = await requireAuth(req,{permission,allowSecondaryWorkspace:true});
  if (auth.error) return {error:auth.error};
  if (!auth.organizationId) return {error:json({error:"Workspace required."},403)};
  if (req.method !== "GET" && req.headers.get("origin") !== new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin)
    return {error:json({error:"Invalid request origin."},403)};
  return {auth, db:(await clientPromise).db("postfly"), scope:{organizationId:auth.organizationId}};
}
export async function GET(req,{params}) {
  try {
    const ctx = await setup(req,params.action==="export" ? PERMISSIONS.EXPORT : PERMISSIONS.READ);
    if (ctx.error) return ctx.error;
    const {db,scope} = ctx;
    if (params.action==="overview") {
      const url=new URL(req.url);
      const days=Number(url.searchParams.get("days") || 30);
      let now=new Date(), start=new Date(now.getTime()-days*86400000);
      if (url.searchParams.has("start") || url.searchParams.has("end")) {
        const a=url.searchParams.get("start") || "", b=url.searchParams.get("end") || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return json({error:"Invalid date range."},400);
        start=new Date(a+"T00:00:00Z"); now=new Date(new Date(b+"T00:00:00Z").getTime()+86400000);
        if (!Number.isFinite(start.getTime()) || !Number.isFinite(now.getTime()) || now<=start || now-start>366*86400000)
          return json({error:"Invalid date range."},400);
      } else if (![7,30,90,365].includes(days)) return json({error:"Invalid date range."},400);
      const previous=new Date(start.getTime()-(now-start));
      const range=(a,b)=>({$or:[{createdAt:{$gte:a,$lt:b}},{createdAt:{$gte:a.toISOString(),$lt:b.toISOString()}}]});
      const leads=db.collection("crm_leads");
      const [current,prior,pending,converted,latest,usage,policy]=await Promise.all([
        leads.countDocuments({...scope,...range(start,now)}),
        leads.countDocuments({...scope,...range(previous,start)}),
        leads.countDocuments({...scope,followUpAt:{$ne:null,$lte:new Date()},status:{$nin:["Converted","Lost","Not interested"]}}),
        leads.countDocuments({...scope,status:"Converted",...range(start,now)}),
        db.collection("marketing_runs").find({...scope,agent:"market",status:"completed"}).sort({createdAt:-1}).limit(1).toArray(),
        db.collection("marketing_credit_usage").findOne({...scope,period:now.toISOString().slice(0,7)}),
        db.collection("ai_credit_policies").findOne({_id:"default"})
      ]);
      return json({days,leads:current,previousLeads:prior,followUpsDue:pending,converted,
        research:latest[0] ? {createdAt:latest[0].createdAt,summary:latest[0].result?.summary || ""} : null,
        credits:{used:usage?.used || 0,limit:Number.isSafeInteger(policy?.monthlyLimit) ? policy.monthlyLimit : 100}});
    }
    if (params.action==="export") {
      const rows=await db.collection("crm_leads").find(scope).sort({updatedAt:-1}).limit(10001).toArray();
      if (rows.length>10000) return json({error:"Export exceeds 10,000 leads."},400);
      const columns=["name","email","phone","source","status","assignee","followUpAt","notes"];
      const escape=value=>{
        let s=String(value ?? "");
        if (/^\s*[=+@-]/.test(s)) s="'"+s;
        return '"'+s.replaceAll('"','""')+'"';
      };
      const csv=[columns.join(","),...rows.map(publicLead).map(row=>columns.map(k=>escape(row[k])).join(","))].join("\r\n");
      return new Response("\uFEFF"+csv,{headers:{"Content-Type":"text/csv; charset=utf-8",
        "Content-Disposition":'attachment; filename="postflyr-leads.csv"',"Cache-Control":"no-store"}});
    }
    if (params.action === "profile") {
      const profile = await db.collection("business_profiles").findOne(scope);
      return json({profile:profile || null});
    }
    if (params.action === "plans") {
      const items=await db.collection("marketing_campaign_plans").find(scope).sort({updatedAt:-1}).limit(100).toArray();
      return json({items});
    }
    if (params.action === "agents") {
      const profile = await db.collection("business_profiles").findOne(scope);
      const history = await db.collection("marketing_runs").find(scope).sort({createdAt:-1}).limit(50).toArray();
      const controls = await db.collection("marketing_controls").findOne(scope);
      const usage = await db.collection("marketing_credit_usage").findOne({...scope,period:new Date().toISOString().slice(0,7)});
      return json({agents:AGENTS,profileReady:Boolean(profile?.approved),history,controls:controls || {},used:usage?.used || 0});
    }
    if (params.action === "leads") {
      const url = new URL(req.url);
      const status = url.searchParams.get("status");
      if (status && !LEAD_STATUSES.includes(status)) return json({error:"Invalid status."},400);
      const filters={...scope};
      const due=url.searchParams.get("due")==="1";
      if(due) Object.assign(filters,{followUpAt:{$ne:null,$lte:new Date()},status:{$nin:["Converted","Lost","Not interested"]}});
      const owner=url.searchParams.get("owner");
      if(owner) filters.assignee=owner==="unassigned"?null:owner;
      const source=url.searchParams.get("source");
      if(source) filters.source=source;
      const q=(url.searchParams.get("q") || "").trim().toLowerCase().slice(0,200);
      const offset=Number(url.searchParams.get("offset") || 0);
      if(!Number.isSafeInteger(offset) || offset<0) return json({error:"Invalid page."},400);
      const items=[], counts=Object.fromEntries(LEAD_STATUSES.map(s=>[s,0]));
      const employees=new Map(), campaigns=new Map();
      let total=0;
      function record(map,key,row) {
        const entry=map.get(key) || {key,total:0,converted:0};
        entry.total++;
        if(row.status==="Converted") entry.converted++;
        map.set(key,entry);
      }
      const cursor=db.collection("crm_leads").find(filters).sort(due?{followUpAt:1,id:1}:{updatedAt:-1,id:1});
      for await (const row of cursor) {
        const lead=publicLead(row);
        if(q && ![lead.name,lead.email,lead.phone,lead.source,lead.location,lead.campaign].some(v=>String(v || "").toLowerCase().includes(q))) continue;
        if(LEAD_STATUSES.includes(row.status)) counts[row.status]++;
        if(status && row.status!==status) continue;
        record(employees,row.assignee || "unassigned",row);
        record(campaigns,lead.source+" · "+(lead.campaign || "No campaign"),row);
        if(total++>=offset && items.length<50) items.push(lead);
      }
      return json({items,total,counts,employees:[...employees.values()],campaigns:[...campaigns.values()],limit:50});
    }
    if (params.action === "members") {
      const members = await db.collection("organization_memberships").find({...scope,status:"Active"}).toArray();
      const users = await db.collection("users").find({userId:{$in:members.map(m=>m.userId)}},{projection:{userId:1,name:1}}).toArray();
      return json({items:users});
    }
    return json({error:"Not found."},404);
  } catch { return json({error:"Could not load workspace data."},500); }
}
export async function POST(req,{params}) {
  try {
    const action = params.action;
    const permission = action === "run" ? PERMISSIONS.CREATE : ["lead","assign","import-leads","import-csv"].includes(action) ? PERMISSIONS.UPDATE : PERMISSIONS.MANAGE_INTEGRATIONS;
    const ctx = await setup(req,permission);
    if (ctx.error) return ctx.error;
    const {db,scope,auth} = ctx;
    const input = await req.json().catch(()=>null);
    if (!input || typeof input !== "object") return json({error:"Invalid request."},400);
    if(action==="assign") {
      const {ids,assignee}=input;
      if(!Array.isArray(ids) || !ids.length || ids.length>50 || ids.some(id=>typeof id!=="string" || !id) || typeof assignee!=="string")
        return json({error:"Select up to 50 leads and an employee."},400);
      if(assignee && !await db.collection("organization_memberships").findOne({...scope,userId:assignee,status:"Active"}))
        return json({error:"Select an active workspace member."},400);
      const now=new Date();
      const result=await db.collection("crm_leads").updateMany({...scope,id:{$in:ids}},
        {$set:{assignee:assignee || null,updatedAt:now},$push:{activity:{type:"assignment",at:now,by:auth.userId,assignee:assignee || null}}});
      return json({updated:result.matchedCount});
    }
    if (action === "plans") {
      const plans=db.collection("marketing_campaign_plans");
      if (input.runId && Number.isInteger(input.itemIndex)) {
        const run=await db.collection("marketing_runs").findOne({...scope,runId:input.runId,agent:"campaign",status:"completed"});
        const item=run?.result?.items?.[input.itemIndex];
        if (!item) return json({error:"Campaign recommendation not found."},404);
        const now=new Date();
        const result=await plans.updateOne({_id:auth.organizationId+":"+run.runId+":"+input.itemIndex,...scope},
          {$setOnInsert:{...scope,sourceRunId:run.runId,sourceItemIndex:input.itemIndex,
            title:item.title,description:item.description,objective:item.objective,audience:item.audience,
            budgetEstimate:item.budgetEstimate,duration:item.duration, recommendation:item.recommendation,
            status:"draft",version:1,createdBy:auth.userId,createdAt:now,updatedAt:now}},
          {upsert:true});
        return json({success:true,created:Boolean(result.upsertedCount)});
      }
      if (typeof input.id!=="string" || !Number.isSafeInteger(input.version) || !["draft","approved"].includes(input.status))
        return json({error:"Invalid campaign plan."},400);
      const fields=["title","description","objective","audience","budgetEstimate","duration","recommendation"];
      if (fields.some(k=>typeof input[k]!=="string" || input[k].length>2000) || !input.title.trim())
        return json({error:"Invalid campaign plan fields."},400);
      const values=Object.fromEntries(fields.map(k=>[k,input[k].trim()]));
      const now=new Date();
      const result=await plans.updateOne({...scope,_id:input.id,version:input.version},
        {$set:{...values,status:input.status,updatedAt:now,updatedBy:auth.userId,
          approvedAt:input.status==="approved"?now:null,approvedBy:input.status==="approved"?auth.userId:null},$inc:{version:1}});
      return result.matchedCount ? json({success:true}) : json({error:"Plan changed or was not found. Reload and try again."},409);
    }
    if (action === "profile") {
      const profile = businessProfile(input);
      await db.collection("business_profiles").updateOne(scope,{$set:{...profile,...scope,approved:input.approved === true,
        updatedAt:new Date(),updatedBy:auth.userId}},{upsert:true});
      return json({success:true});
    }
    if (action === "controls") {
      const enabled = Array.isArray(input.enabled) ? input.enabled.filter(a=>Object.hasOwn(AGENTS,a)) : [];
      await db.collection("marketing_controls").updateOne(scope,{$set:{...scope,enabled,dailyEnabled:input.dailyEnabled === true,
        updatedBy:auth.userId,updatedAt:new Date()}},{upsert:true});
      return json({success:true});
    }
    if (action === "run") {
      if (!Object.hasOwn(AGENTS,input.agent)) return json({error:"Unknown agent."},400);
      try {
        return json(await runWorkspaceAgent(db,auth.organizationId,auth.userId,input.agent,input.question));
      } catch (error) {
        const safe = ["Save and approve the business profile first.","Agent is disabled.","Monthly AI credits exhausted.","Gemini is not configured."];
        return json({error:safe.includes(error.message) ? error.message : "AI request failed."},409);
      }
    }
    if (action === "import-leads") {
      const target = db.collection("crm_leads");
      let imported = 0;
      for (const [collection,source] of [["meta_ads_leads","Meta"],["google_ads_leads","Google Ads"]]) {
        const cursor = db.collection(collection).find(scope).sort({importedAt:-1});
        for await (const row of cursor) {
          const payload = JSON.parse(decryptSecret(row.payload));
          const fields = Object.fromEntries((payload.field_data || []).map(f=>[String(f.name).toLowerCase(),f.values?.[0]]));
          for (const f of payload.leadFormSubmissionFields || []) {
            fields[String(f.fieldType || f.inputType || "").toLowerCase()] = f.fieldValue || f.value;
          }
          const email = String(fields.email || fields.email_address || "").trim().toLowerCase();
          const details = {name:String(fields.full_name || fields.name || [fields.first_name,fields.last_name].filter(Boolean).join(" ") || "Lead"),
            email,phone:String(fields.phone_number || fields.phone || ""),form:row.formName || "",campaign:row.campaign || null};
          const id = `${source}:${row._id}`;
          const now = new Date();
          const result = await target.updateOne({...scope,id},{$setOnInsert:{...scope,id,source,status:"New",assignee:null,
            followUpAt:null,createdAt:row.importedAt ? new Date(row.importedAt) : now,updatedAt:now,details:encryptSecret(JSON.stringify(details)),
            pendingAutomation:[leadEvent("created","New",auth.userId)],
            emailHash:await emailHash(email),activity:[{type:"imported",by:auth.userId,at:now}]}},{upsert:true});
          imported += result.upsertedCount;
        }
      }
      return json({imported});
    }
    if (action==="import-csv") {
      if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length>500) return json({error:"Import 1–500 rows."},400);
      const rows=input.rows.map(r=>makeLead(r,auth.userId));
      if (rows.some(r=>!r.email)) return json({error:"Each imported lead needs an email."},400);
      let imported=0;
      const leads=db.collection("crm_leads");
      for (const lead of rows) {
        const hash=await emailHash(lead.email);
        if (await leads.findOne({...scope,emailHash:hash})) continue;
        const {id,status,source,assignee,followUpAt,createdAt,updatedAt,activity,...details}=lead;
        const result=await leads.updateOne({...scope,id:"csv:"+hash},{$setOnInsert:{...scope,id:"csv:"+hash,
          source:"CSV",status,assignee,followUpAt,createdAt,updatedAt,activity,emailHash:hash,
          pendingAutomation:[leadEvent("created",status,auth.userId)],
          details:encryptSecret(JSON.stringify(details))}},{upsert:true});
        imported+=result.upsertedCount;
      }
      return json({imported,skipped:rows.length-imported});
    }
    if (action === "lead") {
      const leads = db.collection("crm_leads");
      if (input.id!=null && typeof input.id!=="string" || input.assignee!=null && typeof input.assignee!=="string") return json({error:"Invalid lead or assignee."},400);
      if (!input.id) {
        const lead = makeLead(input,auth.userId);
        if (lead.email && await leads.findOne({...scope,emailHash:await emailHash(lead.email)})) return json({error:"A lead with this email already exists."},409);
        const {id,status,source,assignee,followUpAt,createdAt,updatedAt,activity,...details} = lead;
        await leads.insertOne({...scope,id,status,source,assignee,followUpAt,createdAt,updatedAt,activity,
          pendingAutomation:[leadEvent("created",status,auth.userId)],
          emailHash:await emailHash(lead.email),details:encryptSecret(JSON.stringify(details))});
        return json({success:true,id},201);
      }
      if (!LEAD_STATUSES.includes(input.status) || typeof input.notes !== "string" || input.notes.length > 4000) return json({error:"Invalid lead update."},400);
      if (input.assignee) {
        const member = await db.collection("organization_memberships").findOne({...scope,userId:input.assignee,status:"Active"});
        if (!member) return json({error:"Assignee is not an active workspace member."},400);
      }
      let followUpAt = null;
      if (input.followUpAt) {
        followUpAt = new Date(input.followUpAt);
        if (Number.isNaN(followUpAt.getTime())) return json({error:"Invalid follow-up date."},400);
      }
      const now = new Date();
      const previous=await leads.findOne({...scope,id:input.id},{projection:{status:1}});
      if (!previous) return json({error:"Lead not found."},404);
      const result = await leads.updateOne({...scope,id:input.id,status:previous.status},{$set:{status:input.status,notes:encryptSecret(input.notes),
        assignee:input.assignee || null,followUpAt,updatedAt:now},$push:{activity:{type:"updated",by:auth.userId,at:now,status:input.status},
          ...(previous.status!==input.status ? {pendingAutomation:leadEvent("status_changed",input.status,auth.userId)} : {})}});
      if (!result.matchedCount) return json({error:"Lead changed. Reload and try again."},409);
      return result.matchedCount ? json({success:true}) : json({error:"Lead not found."},404);
    }
    return json({error:"Not found."},404);
  } catch (error) {
    const safe = ["Invalid business profile field.","Business name is required.","Enter a valid IANA timezone.","Enter a name and valid email.","Monthly AI credits exhausted.",
      "Enter brand colors as six-digit hex values.","Enter valid HTTPS asset URLs.","Invalid product list.","Product name is required."];
    return json({error:safe.includes(error.message) ? error.message : "Workspace request failed."},400);
  }
}
async function emailHash(email) {
  // Keyed digest keeps email addresses out of searchable plaintext indexes.
  if (!email) return null;
  const {createHmac} = await import("node:crypto");
  const key = process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY;
  if (!key) throw new Error("Encryption key required.");
  return createHmac("sha256",key).update(email).digest("hex");
}
