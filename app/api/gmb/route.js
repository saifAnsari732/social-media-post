import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAccounts } from "@/lib/db";
import { authorizedBusinessLocations, businessRequest } from "@/lib/googleBusiness.mjs";
import { refreshSocialAccessToken } from "@/lib/security/socialIntegration";
import { runWorkspaceAgent } from "@/lib/marketingRuns";
export { GET } from "./accounts/route";
export const dynamic="force-dynamic";
const json=(data,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req) {
  try {
    const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS});
    if (auth.error) return auth.error;
    const origin=new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin;
    if (req.headers.get("origin")!==origin) return json({success:false,error:"Invalid request origin."},403);
    const input=await req.json().catch(()=>null);
    if (!input) return json({success:false,error:"Invalid request."},400);
    const db=(await clientPromise).db("postfly");
    if (input.action==="get_audit_logs") {
      const auditLogs=await db.collection("gmb_audit_logs").find({organizationId:auth.organizationId}).sort({createdAt:-1}).limit(100).toArray();
      return json({success:true,auditLogs});
    }
    const accounts=(await getAccounts(auth.userId,auth.organizationId)).filter(a=>a.platform==="gmb");
    if (!accounts.length) return json({success:false,error:"Connect a Google Business account first."},409);
    let selected,token;
    const discovered=[];
    let providerError;
    for (const account of accounts) {
      let listed;
      try {
        listed=await authorizedBusinessLocations(account,async entry=>(await refreshSocialAccessToken(entry,{includeToken:true})).accessToken);
      } catch (error) {
        providerError ??= error;
        continue;
      }
      discovered.push(listed);
      const location=listed.locations.find(l=>l.locationId===input.locationId);
      if (location && !["get_google_accounts","get_locations"].includes(input.action)) { selected=location; token=listed.token; break; }
    }
    if (["get_google_accounts","get_locations"].includes(input.action) && discovered.length) {
      const field=input.action==="get_google_accounts"?"accounts":"locations";
      const distinct=new Map(discovered.flatMap(result=>result[field]).map(item=>[item.name || item.locationId,item]));
      return json({success:true,data:[...distinct.values()],partial:Boolean(providerError)});
    }
    if (!selected && providerError) throw providerError;
    if (!selected) return json({success:false,error:"Select an accessible Google Business location."},403);
    const location=selected.locationId;
    const resource="/"+selected.accountId+"/"+location;
    const action=input.action;
    let data;
    if (["get_location","get_business_profile"].includes(action)) data=selected.raw;
    else if (action==="get_business_hours") data=selected.raw.regularHours || null;
    else if (action==="get_special_hours") data=selected.raw.specialHours || null;
    else if (action==="get_primary_category") data=selected.raw.categories?.primaryCategory || null;
    else if (action==="get_reviews" || action==="get_unanswered_reviews" || action==="get_reviews_by_rating") {
      const all=[]; let page;
      do {
        const result=await businessRequest("business",resource+"/reviews"+(page?"?pageToken="+encodeURIComponent(page):""),token);
        all.push(...(result.reviews || [])); page=result.nextPageToken;
      } while(page);
      const stars={ONE:1,TWO:2,THREE:3,FOUR:4,FIVE:5};
      data=all.filter(r=>action==="get_unanswered_reviews" ? !r.reviewReply : action==="get_reviews_by_rating" ?
        (stars[r.starRating] || 0)>=Number(input.minRating || 1) && (stars[r.starRating] || 0)<=Number(input.maxRating || 5) : true);
    } else if (action==="get_posts") {
      const all=[]; let page;
      do {
        const result=await businessRequest("business",resource+"/localPosts"+(page?"?pageToken="+encodeURIComponent(page):""),token);
        all.push(...(result.localPosts || [])); page=result.nextPageToken;
      } while(page);
      data=all;
    } else if (action==="publish_review_reply") {
      const id=String(input.reviewId || "").split("/").pop();
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || typeof input.replyComment!=="string" || !input.replyComment.trim() || input.replyComment.length>4096)
        return json({success:false,error:"Valid review ID and reply required."},400);
      data=await businessRequest("business",resource+"/reviews/"+id+"/reply",token,{method:"PUT",body:{comment:input.replyComment}});
    } else if (action==="create_post") {
      if (typeof input.summary!=="string" || !input.summary.trim() || input.summary.length>1500)
        return json({success:false,error:"Enter a post summary up to 1500 characters."},400);
      data=await businessRequest("business",resource+"/localPosts",token,{method:"POST",body:{languageCode:"en-US",summary:input.summary,topicType:"STANDARD"}});
    } else if (action==="agent_chat" || action==="chat") {
      const result=await runWorkspaceAgent(db,auth.organizationId,auth.userId,"assistant",
        "Analyze this authorized Google Business profile. Provide recommendations only. Profile: "+JSON.stringify(selected.raw)+" Question: "+String(input.query || "").slice(0,2000));
      data={agentResult:{status:"COMPLETED",responseText:result.result.summary,steps:[]}};
      return json({success:true,...data});
    } else return json({success:false,error:"This Google Business action is not supported yet."},501);
    if (["publish_review_reply","create_post"].includes(action)) {
      await db.collection("gmb_audit_logs").insertOne({organizationId:auth.organizationId,userId:auth.userId,locationId:location,action,createdAt:new Date()});
    }
    return json({success:true,data});
  } catch(error) {
    const message=error.message?.startsWith("Google Business API") || error.message==="Save and approve the business profile first." ?
      error.message : "Google Business request failed. Check connection and API access.";
    return json({success:false,error:message},502);
  }
}
