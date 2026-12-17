import { NextResponse } from "next/server";
import crypto from "crypto";
import { updateUserPlan, incrementCouponUsage } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { timingSafeEqualStr } from "@/lib/security/crypto";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_BILLING });
    if (auth.error) return auth.error;

    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_secret) {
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

    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac("sha256", key_secret)
      .update(body)
      .digest("hex");

    const isAuthentic = timingSafeEqualStr(expectedSignature, String(razorpay_signature));

    if (!isAuthentic) {
      return NextResponse.json(
        { success: false, message: "Invalid payment signature" },
        { status: 400 }
      );
    }

    // ALWAYS bind plan update to authenticated userId (never trust client-supplied userId)
    const targetUserId = auth.userId;
    const updatedUser = await updateUserPlan(targetUserId, planName, {
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      couponCode: couponCode || null,
      originalAmount: Number(originalAmount) || 0,
      discountAmount: Number(discountAmount) || 0,
      amountPaid: Number(amountPaid) || 0,
      billingCycle: billingCycle || "monthly",
      status: "paid"
    });

    if (couponCode) {
      await incrementCouponUsage(couponCode);
    }

    try {
      const userEmail = updatedUser?.email || auth.user?.email;
      const userName = updatedUser?.name || auth.user?.name || "Valued Subscriber";
      if (userEmail) {
        const { sendInvoiceEmail } = await import("@/lib/email");
        sendInvoiceEmail({
          invoiceId: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          userName,
          userEmail,
          userId: targetUserId,
          planName: planName || "Pro Unlimited Subscription",
          originalAmount: Number(originalAmount) || 7999,
          discountAmount: Number(discountAmount) || 0,
          amountPaid: Number(amountPaid) || 1,
          couponCode: couponCode || null,
          paymentId: razorpay_payment_id,
          orderId: razorpay_order_id,
          paymentMethod: "Razorpay (Online Payment)",
          billingCycle: billingCycle || "monthly",
          createdAt: new Date().toISOString()
        }).catch((err) => console.error("[Razorpay Verify] Background email error:", err?.message));
      }
    } catch (emailErr) {
      console.error("[Razorpay Verify] Failed to dispatch welcome email:", emailErr?.message);
    }

    return NextResponse.json({
      success: true,
      message: "Payment verified successfully",
      plan: planName
    });
  } catch (error) {
    console.error("Razorpay verification error:", error?.message);
    return NextResponse.json(
      { error: "Payment verification failed." },
      { status: 500 }
    );
  }
}
