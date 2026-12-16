import { NextResponse } from "next/server";
import { getRuleById, updateRule, deleteRule } from "@/lib/db";
import { serverCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req, { params }) {
  try {
    const userId = req.headers.get("x-user-id");
    if (!userId || userId === "undefined" || userId === "null") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = params;
    const rule = await getRuleById(id, userId);
    if (!rule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    return NextResponse.json({ rule });
  } catch (error) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PUT(req, { params }) {
  try {
    const userId = req.headers.get("x-user-id");
    if (!userId || userId === "undefined" || userId === "null") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = params;
    const updates = await req.json();
    const updatedRule = await updateRule(id, updates, userId);
    if (!updatedRule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

    // Invalidate cache
    serverCache.revalidateTag(`user:${userId}`);
    serverCache.revalidateTag("rules");

    return NextResponse.json({ rule: updatedRule });
  } catch (error) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const userId = req.headers.get("x-user-id");
    if (!userId || userId === "undefined" || userId === "null") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = params;
    const res = await deleteRule(id, userId);
    if (res?.deletedCount === 0) {
      return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    }

    // Invalidate cache
    serverCache.revalidateTag(`user:${userId}`);
    serverCache.revalidateTag("rules");

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
