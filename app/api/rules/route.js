import { NextResponse } from "next/server";
import { createRule } from "@/lib/db";
import { workspaceRules } from "@/lib/security/workspaceRules";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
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

    const { rules, scope } = await workspaceRules(auth);
    const scopedRules = await rules.find(scope).toArray();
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
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;

    const body = await req.json();
    const allowedStatuses = new Set(["active", "paused", "draft"]);
    const ruleData = {
      name: typeof body.name === "string" ? body.name.trim().slice(0, 160) : "Untitled Rule",
      platform: typeof body.platform === "string" ? body.platform.slice(0, 32) : "instagram",
      account: typeof body.account === "string" ? body.account.slice(0, 128) : "all",
      type: typeof body.type === "string" ? body.type.slice(0, 32) : "comment",
      trigger: body.trigger && typeof body.trigger === "object" ? body.trigger : {},
      dmReply: body.dmReply && typeof body.dmReply === "object" ? body.dmReply : {},
      commentReply: body.commentReply && typeof body.commentReply === "object" ? body.commentReply : undefined,
      user: auth.userId,
      userId: auth.userId,
      organizationId: auth.organizationId,
      workspaceId: auth.workspaceId,
      status: allowedStatuses.has(body.status) ? body.status : "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stats: { totalTriggered: 0, totalRepliesSent: 0, totalFailed: 0 }
    };
    if (ruleData.commentReply === undefined) delete ruleData.commentReply;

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
