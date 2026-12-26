import { NextResponse } from "next/server";
import { workspaceRuleFilter } from "@/lib/security/workspaceRules";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { assertTenantOwnership } from "@/lib/security/tenant";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req, { params }) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;

    const { id } = params;
    const scoped = await workspaceRuleFilter(auth, id);
    const rule = scoped && await scoped.rules.findOne(scoped.filter);
    if (!rule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, rule, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });
    return NextResponse.json({ rule });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}

export async function PUT(req, { params }) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;

    const { id } = params;
    const scoped = await workspaceRuleFilter(auth, id);
    const existing = scoped && await scoped.rules.findOne(scoped.filter);
    if (!existing) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, existing, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });

    const rawUpdates = await req.json();
    const updates = {};
    const allowedStatuses = new Set(["active", "paused", "draft"]);
    if (typeof rawUpdates.name === "string") updates.name = rawUpdates.name.trim().slice(0, 160);
    if (typeof rawUpdates.platform === "string") updates.platform = rawUpdates.platform.slice(0, 32);
    if (typeof rawUpdates.account === "string") updates.account = rawUpdates.account.slice(0, 128);
    if (typeof rawUpdates.type === "string") updates.type = rawUpdates.type.slice(0, 32);
    if (rawUpdates.trigger && typeof rawUpdates.trigger === "object") updates.trigger = rawUpdates.trigger;
    if (rawUpdates.dmReply && typeof rawUpdates.dmReply === "object") updates.dmReply = rawUpdates.dmReply;
    if (rawUpdates.commentReply && typeof rawUpdates.commentReply === "object") updates.commentReply = rawUpdates.commentReply;
    if (allowedStatuses.has(rawUpdates.status)) updates.status = rawUpdates.status;

    updates.updatedAt = new Date().toISOString();
    await scoped.rules.updateOne({ _id: existing._id }, { $set: updates });
    const updatedRule = await scoped.rules.findOne({ _id: existing._id });
    if (!updatedRule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    serverCache.revalidateTag(`user:${auth.userId}`);
    serverCache.revalidateTag(`org:${auth.organizationId}`);
    serverCache.revalidateTag("rules");

    return NextResponse.json({ rule: updatedRule });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.DELETE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;

    const { id } = params;
    const scoped = await workspaceRuleFilter(auth, id);
    const existing = scoped && await scoped.rules.findOne(scoped.filter);
    if (!existing) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, existing, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });

    const res = await scoped.rules.deleteOne({ _id: existing._id });
    if (res?.deletedCount === 0) {
      return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    }

    serverCache.revalidateTag(`user:${auth.userId}`);
    serverCache.revalidateTag(`org:${auth.organizationId}`);
    serverCache.revalidateTag("rules");

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}
