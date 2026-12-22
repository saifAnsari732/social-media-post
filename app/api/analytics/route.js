import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAccounts, getPosts, getRules } from "@/lib/db";
import { analyticsSummary } from "@/lib/analyticsSummary.mjs";
export const dynamic = "force-dynamic";
export async function GET(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.READ});
  if (auth.error) return auth.error;
  try {
    const [accounts,posts,rules]=await Promise.all([getAccounts(auth.userId,auth.organizationId),getPosts(auth.userId),getRules(auth.userId)]);
    const days=new URL(req.url).searchParams.get("days") || 30;
    return NextResponse.json(analyticsSummary(accounts,posts,rules,{days}),{headers:{"Cache-Control":"no-store"}});
  } catch { return NextResponse.json({error:"Failed to fetch analytics."},{status:500}); }
}
