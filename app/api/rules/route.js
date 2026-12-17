import { NextResponse } from "next/server";
import { getRules, createRule, isUserTrialExpired } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const userId = auth.userId;
    const cacheKey = `rules:${auth.organizationId}:${userId}`;
    const cachedRules = serverCache.get(cacheKey);
    if (cachedRules) {
      return NextResponse.json({ rules: cachedRules, cached: true }, {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
          "X-Cache-Status": "HIT"
        }
      });
    }

    const rules = await getRules(userId);
    const scopedRules = rules.filter((r) => !r.organizationId || r.organizationId === auth.organizationId);
    serverCache.set(cacheKey, scopedRules, 30, [`user:${userId}`, `org:${auth.organizationId}`, "rules"]);

    return NextResponse.json({ rules: scopedRules, cached: false }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        "X-Cache-Status": "MISS"
      }
    });
  } catch (error) {
    console.error("Error fetching rules:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE });
    if (auth.error) return auth.error;

    if (isUserTrialExpired(auth.user)) {
      return NextResponse.json(
        { error: "Your 5-Day Free Trial has expired. Automation rules are blocked until you upgrade to a plan.", isExpired: true },
        { status: 403 }
      );
    }

    const body = await req.json();

    const ruleData = {
      ...body,
      user: auth.userId,
      userId: auth.userId,
      organizationId: auth.organizationId,
      workspaceId: auth.workspaceId,
      status: body.status || "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stats: { totalTriggered: 0, totalRepliesSent: 0, totalFailed: 0 }
    };

    const newRule = await createRule(ruleData);

    serverCache.revalidateTag(`user:${auth.userId}`);
    serverCache.revalidateTag(`org:${auth.organizationId}`);
    serverCache.revalidateTag("rules");

    return NextResponse.json({ rule: newRule }, { status: 201 });
  } catch (error) {
    console.error("Error creating rule:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
