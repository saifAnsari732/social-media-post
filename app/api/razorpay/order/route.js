import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { validateCoupon } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { computeServerOrderPricing } from "@/lib/billing/plans";
import { getRazorpayCredentials, saveRazorpayOrderRecord } from "@/lib/billing/razorpay";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_BILLING, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (auth.organization?.ownerUserId !== auth.userId)
      return NextResponse.json({ error: "Only the workspace owner can manage payments." }, { status: 403 });

    const { keyId, keySecret } = getRazorpayCredentials();
    if (!keyId || !keySecret) {
      return NextResponse.json(
        { error: "Payment gateway credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server." },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { planName, billingCycle = "monthly", currency = "INR", couponCode = null } = body || {};

    const pricing = await computeServerOrderPricing({
      planName,
      billingCycle,
      couponCode,
      validateCouponFn: validateCoupon
    });

    if (!pricing.valid) {
      return NextResponse.json({ error: pricing.error }, { status: 400 });
    }

    const normalizedCurrency = String(currency || "INR").toUpperCase() === "INR" ? "INR" : "INR";
    const instance = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const receipt = `rcpt_${Date.now().toString(36)}_${auth.userId.slice(-4)}`;

    const order = await instance.orders.create({
      amount: pricing.amountPaisa,
      currency: normalizedCurrency,
      receipt,
      notes: {
        userId: auth.userId,
        organizationId: auth.organizationId || "",
        planName: pricing.planName,
        billingCycle: pricing.billingCycle,
        couponCode: pricing.couponCode || "NONE",
        originalAmount: String(pricing.originalAmount),
        discountAmount: String(pricing.discountAmount),
        finalAmount: String(pricing.finalAmount)
      }
    });

    await saveRazorpayOrderRecord({
      orderId: order.id,
      userId: auth.userId,
      organizationId: auth.organizationId,
      planName: pricing.planName,
      billingCycle: pricing.billingCycle,
      currency: order.currency,
      originalAmount: pricing.originalAmount,
      discountAmount: pricing.discountAmount,
      finalAmount: pricing.finalAmount,
      amountPaisa: order.amount,
      couponCode: pricing.couponCode,
      receipt: order.receipt
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      originalAmount: pricing.originalAmount,
      discountAmount: pricing.discountAmount,
      finalAmount: pricing.finalAmount,
      currency: order.currency,
      keyId,
      planName: pricing.planName,
      billingCycle: pricing.billingCycle
    });
  } catch (error) {
    console.error("Razorpay order creation error:", error?.message || error);
    return NextResponse.json(
      { error: error?.error?.description || error?.message || "Failed to create payment order." },
      { status: 500 }
    );
  }
}
