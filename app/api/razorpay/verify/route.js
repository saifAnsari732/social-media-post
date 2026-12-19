import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { logSecurityEvent } from "@/lib/security/rateLimit";
import {
  getRazorpayCredentials,
  getRazorpayOrderRecord,
  settleRazorpayPayment,
  verifyRazorpayPaymentSignature
} from "@/lib/billing/razorpay";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_BILLING });
    if (auth.error) return auth.error;

    const { keySecret } = getRazorpayCredentials();
    if (!keySecret) {
      return NextResponse.json(
        { success: false, error: "Payment gateway secret is not configured on the server." },
        { status: 503 }
      );
    }

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      planName,
      couponCode,
      originalAmount,
      discountAmount,
      amountPaid,
      billingCycle
    } = await req.json();

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { success: false, message: "Missing required payment verification fields." },
        { status: 400 }
      );
    }

    const isAuthentic = verifyRazorpayPaymentSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      secret: keySecret
    });

    if (!isAuthentic) {
      await logSecurityEvent({
        type: "RAZORPAY_INVALID_SIGNATURE",
        severity: "HIGH",
        userId: auth.userId,
        email: auth.user?.email,
        organizationId: auth.organizationId,
        ip: auth.ip,
        userAgent: auth.userAgent,
        message: `Invalid Razorpay payment signature rejected for order ${razorpay_order_id}.`
      });
      return NextResponse.json(
        { success: false, message: "Invalid payment signature" },
        { status: 400 }
      );
    }

    // Prevent cross-tenant order replay if order record exists
    const orderDoc = await getRazorpayOrderRecord(razorpay_order_id);
    if (orderDoc && orderDoc.userId && orderDoc.userId !== auth.userId) {
      await logSecurityEvent({
        type: "RAZORPAY_ORDER_IDOR_ATTEMPT",
        severity: "CRITICAL",
        userId: auth.userId,
        email: auth.user?.email,
        organizationId: auth.organizationId,
        ip: auth.ip,
        userAgent: auth.userAgent,
        message: `User ${auth.userId} attempted to verify Razorpay order ${razorpay_order_id} belonging to another tenant.`
      });
      return NextResponse.json(
        { success: false, message: "Order does not belong to authenticated account." },
        { status: 403 }
      );
    }

    const result = await settleRazorpayPayment({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      userId: auth.userId,
      organizationId: auth.organizationId,
      planName: orderDoc?.planName || planName,
      billingCycle: orderDoc?.billingCycle || billingCycle || "monthly",
      originalAmount: orderDoc?.originalAmount ?? originalAmount,
      discountAmount: orderDoc?.discountAmount ?? discountAmount,
      amountPaid: orderDoc?.finalAmount ?? amountPaid,
      couponCode: orderDoc?.couponCode || couponCode || null,
      paymentMethod: "Razorpay (Online Payment)",
      source: "verify"
    });

    return NextResponse.json({
      success: true,
      message: "Payment verified successfully",
      plan: result.planName,
      invoice: result.invoice || null,
      alreadySettled: Boolean(result.alreadySettled)
    });
  } catch (error) {
    console.error("Razorpay verification error:", error?.message || error);
    return NextResponse.json(
      { error: "Payment verification failed." },
      { status: 500 }
    );
  }
}
