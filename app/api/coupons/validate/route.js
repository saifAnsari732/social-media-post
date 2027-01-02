import { NextResponse } from "next/server";
import { validateCoupon } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { CYCLE_MONTHS, findPlanByName, getMonthlyRateForCycle, normalizeBillingCycle } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`coupon:${ip}`, { maxRequests: 20, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many coupon attempts. Please try again shortly." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const { code, planName, billingCycle } = await req.json();

    if (!code) {
      return NextResponse.json({ success: false, error: "Please provide a coupon code" }, { status: 400 });
    }

    const plan = findPlanByName(planName);
    if (!plan) return NextResponse.json({ success: false, error: "Select a valid plan." }, { status: 400 });
    const cycle = normalizeBillingCycle(billingCycle || "monthly");
    const effectivePrice = getMonthlyRateForCycle(plan, cycle) * (CYCLE_MONTHS[cycle] || 1);

    const result = await validateCoupon(code, effectivePrice, plan.id, cycle);

    if (!result.valid) {
      return NextResponse.json({ success: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      valid: true,
      coupon: {
        code: result.code,
        type: result.type,
        value: result.value,
        minAmount: Number(result.minAmount || 0),
        discountAmount: result.discountAmount,
        finalPrice: result.finalPrice,
        discountLabel: result.discountLabel,
        description: result.description
      }
    });
  } catch (error) {
    console.error("Coupon validation error:", error);
    return NextResponse.json({ success: false, error: "Failed to validate coupon" }, { status: 500 });
  }
}
