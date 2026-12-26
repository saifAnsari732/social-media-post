import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAccounts } from "@/lib/db";
import { listWorkspacePosts } from "@/lib/security/workspacePosts";
import { workspaceRules } from "@/lib/security/workspaceRules";
import { analyticsSummary } from "@/lib/analyticsSummary.mjs";
import { postingRecommendations } from "@/lib/postingRecommendations.mjs";
import clientPromise from "@/lib/mongodb";
export const dynamic = "force-dynamic";
export async function GET(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.READ,allowSecondaryWorkspace:true});
  if (auth.error) return auth.error;
  try {
    const [accounts,posts,ruleScope]=await Promise.all([getAccounts(auth.userId,auth.organizationId),listWorkspacePosts(auth),workspaceRules(auth)]);
    const rules = await ruleScope.rules.find(ruleScope.scope).toArray();
    const requested=Number(new URL(req.url).searchParams.get("days") || 30);
    const days=[7,30,90].includes(requested) ? requested : 30;
    const now=Date.now();
    const db=(await clientPromise).db("postfly");
    const observed=await db.collection("social_posts").find({
      tenant:auth.organizationId,platform:{$in:["facebook","instagram"]},
      published_at:{$gte:new Date(now-days*86400000).toISOString(),$lte:new Date(now).toISOString()}
    },{projection:{platform:1,published_at:1,"data.like_count":1,"data.comments_count":1,
      "data.likes.summary.total_count":1,"data.comments.summary.total_count":1}}).sort({published_at:-1}).limit(5001).toArray();
    return NextResponse.json({...analyticsSummary(accounts,posts,rules,{days,now}),
      postingRecommendations:postingRecommendations(observed.slice(0,5000),{now}),
      recommendationSampleCapped:observed.length>5000
    },{headers:{"Cache-Control":"no-store"}});
  } catch { return NextResponse.json({error:"Failed to fetch analytics."},{status:500}); }
}
