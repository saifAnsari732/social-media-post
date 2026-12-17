import { NextResponse } from "next/server";
import { getRuleById, updateRule, deleteRule } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { assertTenantOwnership } from "@/lib/security/tenant";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req, { params }) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;

    const { id } = params;
    const rule = await getRuleById(id);
    if (!rule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, rule, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });
    return NextResponse.json({ rule });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}

export async function PUT(req, { params }) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE });
    if (auth.error) return auth.error;

    const { id } = params;
    const existing = await getRuleById(id);
    if (!existing) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, existing, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });

    const updates = await req.json();
    delete updates.userId;
    delete updates.user;
    delete updates.organizationId;

    const updatedRule = await updateRule(id, updates, auth.userId);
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
    const auth = await requireAuth(req, { permission: PERMISSIONS.DELETE });
    if (auth.error) return auth.error;

    const { id } = params;
    const existing = await getRuleById(id);
    if (!existing) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    await assertTenantOwnership(auth, existing, "automation_rule", { ip: auth.ip, userAgent: auth.userAgent });

    const res = await deleteRule(id, auth.userId);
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
