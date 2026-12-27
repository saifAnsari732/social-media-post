import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { graph, discoverMetaPages } from "@/lib/social/meta.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";
export const dynamic="force-dynamic";
const json=(body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req)) return json({error:"Invalid origin."},403);
  const input=await req.json().catch(()=>null);
  let url;
  try { url=new URL(input?.website); } catch {}
  if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.requestId) ||
      !/^act_\d+$/.test(input.accountId) || !/^\d+$/.test(input.campaignId) ||
      !/^\d+$/.test(input.pageId) || !/^\d+$/.test(input.formId) || !/^[a-f0-9]{32}$/i.test(input.imageHash) ||
      !Number.isSafeInteger(input.dailyBudgetMinor) || input.dailyBudgetMinor<1 ||
      !Array.isArray(input.countries) || !input.countries.length || input.countries.length>20 ||
      !input.countries.every(c=>typeof c==="string" && /^[A-Z]{2}$/.test(c)) ||
      typeof input.name!=="string" || !input.name.trim() || input.name.length>100 ||
      typeof input.message!=="string" || !input.message.trim() || input.message.length>1000 ||
      typeof input.headline!=="string" || !input.headline.trim() || input.headline.length>100 ||
      url?.protocol!=="https:" || url.username || url.password)
    return json({error:"Enter a campaign, Page, form, image hash, HTTPS website, text, countries and budget."},400);
  const accounts=await getAdAccounts(auth.userId,auth.organizationId);
  const account=accounts.find(a=>a.accountId===input.accountId && a.accessToken);
  if (!account) return json({error:"Ad account is not connected."},403);
  try {
    const [campaign,pages]=await Promise.all([
      graph(input.campaignId,account.accessToken,{params:{fields:"id,account_id,objective,status"}}),
      discoverMetaPages(account.accessToken,{fields:"id,access_token"})
    ]);
    if (String(campaign.account_id)!==input.accountId.slice(4) || campaign.objective!=="OUTCOME_LEADS" || campaign.status!=="PAUSED")
      return json({error:"Select a paused Leads campaign in this account."},400);
    const page=(pages.pages || []).find(p=>String(p.id)===input.pageId && p.access_token);
    if (!page) return json({error:"Page is not accessible."},403);
    const form=await graph(input.formId,page.access_token,{params:{fields:"id,page"}});
    if (String(form.page?.id)!==input.pageId) return json({error:"Lead form does not belong to this Page."},403);
    const db=(await clientPromise).db("postfly"), id=auth.organizationId+":"+input.requestId;
    const jobs=db.collection("meta_lead_ad_creations");
    try {
      await jobs.insertOne({_id:id,organizationId:auth.organizationId,userId:auth.userId,status:"running",createdAt:new Date(),ids:{}});
    } catch(error) {
      if (error.code!==11000) throw error;
      const previous=await jobs.findOne({_id:id,organizationId:auth.organizationId});
      return json({error:"This request was already recorded. Review its status before starting a new attempt.",id,ids:previous?.ids},409);
    }
    const ids={};
    try {
      const adset=await graph(input.accountId+"/adsets",account.accessToken,{method:"POST",params:{
        name:input.name+" ad set",campaign_id:input.campaignId,daily_budget:String(input.dailyBudgetMinor),
        billing_event:"IMPRESSIONS",optimization_goal:"LEAD_GENERATION",status:"PAUSED",
        promoted_object:JSON.stringify({page_id:input.pageId}),targeting:JSON.stringify({geo_locations:{countries:input.countries}})
      }});
      if (!adset.id) throw new Error();
      ids.adset=adset.id; await jobs.updateOne({_id:id},{$set:{ids:{...ids}}});
      const creative=await graph(input.accountId+"/adcreatives",account.accessToken,{method:"POST",params:{
        name:input.name+" creative",object_story_spec:JSON.stringify({page_id:input.pageId,link_data:{
          link:url.href,image_hash:input.imageHash,message:input.message,name:input.headline,
          call_to_action:{type:"SIGN_UP",value:{lead_gen_form_id:input.formId}}
        }})
      }});
      if (!creative.id) throw new Error();
      ids.creative=creative.id; await jobs.updateOne({_id:id},{$set:{ids:{...ids}}});
      const ad=await graph(input.accountId+"/ads",account.accessToken,{method:"POST",params:{
        name:input.name+" ad",adset_id:ids.adset,creative:JSON.stringify({creative_id:ids.creative}),status:"PAUSED"
      }});
      if (!ad.id) throw new Error();
      ids.ad=ad.id;
      await jobs.updateOne({_id:id},{$set:{status:"completed",ids,finishedAt:new Date()}});
      return json({id,ids,status:"completed"},201);
    } catch {
      await jobs.updateOne({_id:id},{$set:{status:"failed",ids,finishedAt:new Date()}});
      return json({error:"Meta creation failed. Review the recorded resource IDs before retrying.",id,ids},502);
    }
  } catch { return json({error:"Could not verify Meta campaign, Page or form permissions."},502); }
}
export async function GET(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  const db=(await clientPromise).db("postfly");
  const items=await db.collection("meta_lead_ad_creations").find({organizationId:auth.organizationId})
    .sort({createdAt:-1}).limit(30).toArray();
  return json({items});
}
