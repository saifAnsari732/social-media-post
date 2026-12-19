import { NextResponse } from "next/server";
import { logSecurityEvent, getClientIp, getUserAgent } from "@/lib/security/rateLimit";
import {
  getRazorpayCredentials,
  processRazorpayWebhookEvent,
  verifyRazorpayWebhookSignature
} from "@/lib/billing/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { webhookSecret } = getRazorpayCredentials();
  return NextResponse.json({
    ok: true,
    provider: "razorpay",
    configured: Boolean(webhookSecret)
  });
}

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  try {
    const { webhookSecret } = getRazorpayCredentials();
    if (!webhookSecret) {
      return NextResponse.json(
        { error: "Razorpay webhook secret is not configured on the server." },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature") || "";
    const eventId = req.headers.get("x-razorpay-event-id") || "";

    const validSig = verifyRazorpayWebhookSignature({
      rawBody,
      signature,
      webhookSecret
    });

    if (!validSig) {
      await logSecurityEvent({
        type: "RAZORPAY_WEBHOOK_INVALID_SIGNATURE",
        severity: "HIGH",
        ip,
        userAgent,
        message: "Rejected Razorpay webhook call with missing or invalid X-Razorpay-Signature."
      }).catch(() => {});
      return NextResponse.json({ error: "Invalid Razorpay webhook signature." }, { status: 401 });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const event = parsed?.event;
    const payload = parsed?.payload || {};
    if (!event || typeof event !== "string") {
      return NextResponse.json({ error: "Missing Razorpay webhook event name." }, { status: 400 });
    }

    const result = await processRazorpayWebhookEvent({ eventId, event, payload });
    return NextResponse.json({
      received: true,
      event,
      eventId: result.eventId,
      duplicate: Boolean(result.duplicate)
    });
  } catch (error) {
    console.error("[Razorpay Webhook] Processing error:", error?.message || error);
    return NextResponse.json(
      { error: "Failed to process Razorpay webhook." },
      { status: 500 }
    );
  }
}
