import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { validateCoupon } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_BILLING });
    if (auth.error) return auth.error;

    const key_id = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
      return NextResponse.json(
        { error: "Payment gateway credentials are not configured on the server." },
        { status: 503 }
      );
    }

    const { amount, planName, currency = "INR", couponCode } = await req.json();

    let finalAmount = Number(amount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      return NextResponse.json({ error: "Valid payment amount is required." }, { status: 400 });
    }

    // If coupon is supplied, verify and apply discount
    let appliedDiscount = 0;
    if (couponCode) {
      const couponValidation = await validateCoupon(couponCode, finalAmount);
      if (couponValidation.valid) {
        finalAmount = couponValidation.finalPrice;
        appliedDiscount = couponValidation.discountAmount;
      }
    }

    if (finalAmount <= 0) {
      finalAmount = 1;
    }

    const instance = new Razorpay({ key_id, key_secret });

    const options = {
      amount: Math.round(finalAmount * 100), // amount in smallest currency unit (paisa)
      currency,
      receipt: `rcpt_${Date.now().toString(36)}`,
      notes: {
        userId: auth.userId,
        organizationId: auth.organizationId || "",
        planName: String(planName || ""),
        couponCode: couponCode || "NONE",
        appliedDiscount: String(appliedDiscount)
      }
    };

    const order = await instance.orders.create(options);

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: key_id
    });
  } catch (error) {
    console.error("Razorpay order creation error:", error?.message);
    return NextResponse.json(
      { error: "Failed to create payment order." },
      { status: 500 }
    );
  }
}
