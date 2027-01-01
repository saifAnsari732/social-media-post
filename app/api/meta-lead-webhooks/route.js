import { randomUUID } from "node:crypto";
import { graphList } from "@/lib/social/meta.mjs";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import { discoverLeadConnections, metaLeadFields, metaConnectedLeadPages, subscribeMetaLeadPage } from "@/lib/metaLeadWebhook.mjs";

export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function authorize(req) {
  return requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
}
export async function GET(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId) return reply({ error: "Workspace required." }, 403);
  try {
    const { pages, failedConnections } = await discoverLeadConnections(await getAdAccounts(auth.userId, auth.organizationId));
    const db = (await clientPromise).db("postfly");
    const links = await db.collection("meta_lead_page_links").find({ organizationId: auth.organizationId }).toArray();
    const configured = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_WEBHOOK_VERIFY_TOKEN);
    const items = [];
    for (const page of pages.values()) {
      const link = links.find(l => l.pageId === page.id);
      const linked = link?.state === "subscribed" && page.sourceAccountIds.some(id => link.sourceAccountIds?.includes(id));
      let subscribed = false;
      if (linked) {
        try { subscribed = (await metaLeadFields(page, process.env.META_APP_ID)).includes("leadgen"); }
        catch { subscribed = null; }
      }
      items.push({ id: page.id, name: page.name, linked: Boolean(link), subscribed });
    }
    for (const link of links) if (!pages.has(link.pageId)) {
      items.push({ id: link.pageId, name: link.pageName, linked: true, unavailable: true, subscribed: null });
    }
    const filter = {organizationId:auth.organizationId};
    const preferences = await db.collection("meta_lead_preferences").find(filter).toArray();
    const jobs = await db.collection("meta_lead_jobs").find({...filter,status:"dead"},{projection:{pageId:1,leadId:1,attempts:1}}).limit(50).toArray();
    const sync = await db.collection("meta_lead_checkpoints").find(filter,{projection:{pageId:1,formId:1,status:1,updatedAt:1}}).sort({updatedAt:-1}).limit(50).toArray();
    return reply({ configured, pages: items, preferences, jobs, sync, failedConnections });
  } catch { return reply({ error: "Could not verify connected Meta Pages." }, 502); }
}
export async function POST(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId || !isTrustedAppOrigin(req)) return reply({ error: "Invalid workspace or origin." }, 403);
  if (!process.env.META_APP_ID || !process.env.META_APP_SECRET || !process.env.META_WEBHOOK_VERIFY_TOKEN)
    return reply({ error: "Configure the Meta app webhook and verification token first." }, 503);
  const input = await req.json().catch(() => null);
  if (!/^\d+$/.test(input?.pageId || "")) return reply({ error: "Select a Page." }, 400);
  try {
    const pages = await metaConnectedLeadPages(await getAdAccounts(auth.userId, auth.organizationId));
    const page = pages.get(input.pageId);
    if (!page) return reply({ error: "Page is not connected to this workspace." }, 403);
    await subscribeMetaLeadPage((await clientPromise).db("postfly"), auth.organizationId, page, process.env.META_APP_ID);
    return reply({ subscribed: true });
  } catch { return reply({ error: "Meta subscription failed. Check Page permissions and existing webhook settings." }, 502); }
}

export async function DELETE(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId || !isTrustedAppOrigin(req)) return reply({ error: "Invalid workspace or origin." }, 403);
  const input = await req.json().catch(() => null);
  if (typeof input?.pageId !== "string" || !/^\d+$/.test(input.pageId)) return reply({ error: "Select a Page." }, 400);
  // Meta's app subscription can be shared by other workspaces and the inbox.
  // Disconnect just this workspace's lead delivery.
  await (await clientPromise).db("postfly").collection("meta_lead_page_links").deleteOne({
    organizationId: auth.organizationId, pageId: input.pageId
  });
  return reply({ disconnected: true });
}

export async function PATCH(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  const {organizationId,userId} = auth;
  if (!organizationId || !isTrustedAppOrigin(req)) return reply({error:"Workspace or origin denied."},403);
  const body = await req.json().catch(()=>null);
  if (typeof body?.pageId!=="string" || !/^\d+$/.test(body.pageId)) return reply({error:"Invalid Page."},400);
  const pageId = body.pageId;
  const db = (await clientPromise).db("postfly");
  try {
    const pages = await metaConnectedLeadPages(await getAdAccounts(userId,organizationId));
    const page = pages.get(pageId);
    if (!page) return reply({error:"Page access required."},403);
    if (body.action==="retry" && typeof body.leadId==="string" && /^\d+$/.test(body.leadId)) {
      const link = await db.collection("meta_lead_page_links").findOne({organizationId,pageId,state:"subscribed"});
      if (!link) return reply({error:"Reconnect this Page first."},409);
      const result = await db.collection("meta_lead_jobs").updateOne({organizationId,pageId,leadId:body.leadId,status:"dead"},
        {$set:{status:"pending",attempts:0,availableAt:new Date(),linkUpdatedAt:link.updatedAt,retriedBy:userId,retriedAt:new Date()},$unset:{error:""}});
      return result.modifiedCount ? reply({queued:true}) : reply({error:"Job already retried or unavailable."},409);
    }
    const {forms,mapping} = body;
    if(body.action!=="save" || !Array.isArray(forms) || forms.length>500 || !mapping || typeof mapping!=="object" || Array.isArray(mapping) ||
      Object.entries(mapping).some(([k,v])=>!["full_name","email","phone_number","company_name","job_title","city","state","country","postal_code"].includes(k)||typeof v!=="string"||!v.trim()||v.length>128))
      return reply({error:"Check form selection and mapping."},400);
    const list = await graphList(pageId+"/leadgen_forms",page.access_token,{fields:"id",limit:100});
    const allowed = new Set(list.items.map(f=>f.id));
    if(list.after || forms.some(id=>!allowed.has(id))) return reply({error:"Could not verify all selected forms."},409);
    await db.collection("meta_lead_preferences").updateOne({_id:organizationId+":"+pageId,organizationId},
      {$set:{pageId,forms:[...new Set(forms)],mapping,revision:randomUUID(),updatedBy:userId,updatedAt:new Date()}},{upsert:true});
    return reply({saved:true});
  } catch {return reply({error:"Could not verify Page access or save changes."},502);}
}
