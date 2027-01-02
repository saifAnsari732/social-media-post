import { NextResponse } from "next/server";
import { getAllCoupons, createCoupon, updateCoupon, deleteCoupon } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

async function requireAdmin(req) {
  return requireAuth(req, { requirePlatformAdmin: true, permission: PERMISSIONS.MANAGE_BILLING });
}

export async function GET(req) {
  try {
    const auth = await requireAdmin(req);
    if (auth.error) return auth.error;

    const coupons = await getAllCoupons();
    return NextResponse.json({ success: true, coupons });
  } catch (error) {
    console.error("Admin coupons GET error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAdmin(req);
    if (auth.error) return auth.error;

    const body = await req.json();
    if (!body.code) {
      return NextResponse.json({ error: "Coupon code is required" }, { status: 400 });
    }
    if (!body.value || Number(body.value) <= 0) {
      return NextResponse.json({ error: "Valid discount value is required" }, { status: 400 });
    }

    const newCoupon = await createCoupon(body);
    return NextResponse.json({ success: true, coupon: newCoupon });
  } catch (error) {
    console.error("Admin coupon creation error:", error);
    return NextResponse.json({ error: error.message || "Failed to create coupon" }, { status: 400 });
  }
}

export async function PATCH(req) {
  try {
    const auth = await requireAdmin(req);
    if (auth.error) return auth.error;

    const body = await req.json();
    const { couponId, updates } = body;
    if (!couponId || !updates) {
      return NextResponse.json({ error: "couponId and updates are required" }, { status: 400 });
    }

    if (!updates || !["active", "inactive"].includes(updates.status)) {
      return NextResponse.json({ error: "Valid coupon status is required" }, { status: 400 });
    }
    const updatedCoupon = await updateCoupon(couponId, { status: updates.status });
    if (!updatedCoupon) return NextResponse.json({ error: "Coupon not found" }, { status: 404 });
    return NextResponse.json({ success: true, coupon: updatedCoupon });
  } catch (error) {
    console.error("Admin coupon update error:", error);
    return NextResponse.json({ error: "Failed to update coupon" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAdmin(req);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(req.url);
    const couponId = searchParams.get("couponId");
    if (!couponId) {
      return NextResponse.json({ error: "couponId is required" }, { status: 400 });
    }

    await deleteCoupon(couponId);
    return NextResponse.json({ success: true, message: "Coupon deleted successfully" });
  } catch (error) {
    console.error("Admin coupon delete error:", error);
    return NextResponse.json({ error: "Failed to delete coupon" }, { status: 500 });
  }
}
