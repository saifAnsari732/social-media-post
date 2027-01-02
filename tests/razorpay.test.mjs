import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { MongoClient } from "mongodb";
import { computeServerOrderPricing } from "../lib/billing/plans.js";
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature
} from "../lib/billing/signatures.js";

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3001";
const liveTest = process.env.RUN_LIVE_SECURITY_TESTS === "1" ? test : test.skip;
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || crypto.randomBytes(24).toString("hex");

test("Server-side plan pricing calculation rejects tampering and applies cycle/coupon discounts", async () => {
  const starterMonthly = await computeServerOrderPricing({ planName: "Starter", billingCycle: "monthly" });
  assert.equal(starterMonthly.valid, true);
  assert.equal(starterMonthly.finalAmount, 2999);
  assert.equal(starterMonthly.amountPaisa, 299900);

  const growthYearly = await computeServerOrderPricing({
    planName: "Growth",
    billingCycle: "yearly",
    couponCode: "HALF50",
    validateCouponFn: async (_code, total) => ({
      valid: true,
      code: "HALF50",
      finalPrice: Math.round(total * 0.5)
    })
  });
  assert.equal(growthYearly.valid, true);
  assert.equal(growthYearly.originalAmount, 4499 * 12);
  assert.equal(growthYearly.finalAmount, Math.round(4499 * 12 * 0.5));
  assert.equal(growthYearly.couponCode, "HALF50");

  const planScoped = await computeServerOrderPricing({
    planName: "Starter",
    billingCycle: "monthly",
    couponCode: "GROWTHONLY",
    validateCouponFn: async (_code, _total, planId, cycle) => ({
      valid: planId === "growth" && cycle === "yearly",
      error: "Coupon is not available for this plan and cycle."
    })
  });
  assert.equal(planScoped.valid, false);
  assert.match(planScoped.error, /not available/);

  const unknown = await computeServerOrderPricing({ planName: "FakeFreePlan" });
  assert.equal(unknown.valid, false);
});

test("Razorpay payment and webhook HMAC-SHA256 signature verification", () => {
  const secret = "test_rzp_secret_24chars_ok";
  const orderId = "order_P9xTest001";
  const paymentId = "pay_P9xTest001";
  const validSig = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(
    verifyRazorpayPaymentSignature({ orderId, paymentId, signature: validSig, secret }),
    true
  );
  assert.equal(
    verifyRazorpayPaymentSignature({ orderId, paymentId: "pay_tampered", signature: validSig, secret }),
    false
  );

  const rawBody = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId } } } });
  const webhookSig = crypto
    .createHmac("sha256", WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  assert.equal(
    verifyRazorpayWebhookSignature({ rawBody, signature: webhookSig, webhookSecret: WEBHOOK_SECRET }),
    true
  );
  assert.equal(
    verifyRazorpayWebhookSignature({ rawBody: rawBody + " ", signature: webhookSig, webhookSecret: WEBHOOK_SECRET }),
    false
  );
});

liveTest("Plan scoped coupons reject other plans and cycles at client validation", async () => {
  assert.match(BASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(process.env.TEST_MONGO_URL || "", /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  const client = await MongoClient.connect(process.env.TEST_MONGO_URL);
  const db = client.db("postfly");
  const code = `PLANONLY${Date.now()}`;
  try {
    await db.collection("coupons").insertOne({
      couponId: `cpn_${Date.now()}`, code, type: "percentage", value: 25,
      allowedPlans: ["growth"], allowedCycles: ["yearly"], minAmount: 0,
      maxUses: 2, usedCount: 0, status: "active", expiryDate: null
    });
    const validate = async (planName, billingCycle) => {
      const response = await fetch(`${BASE_URL}/api/coupons/validate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, planName, billingCycle, planPrice: 1 })
      });
      return { status: response.status, body: await response.json() };
    };
    assert.equal((await validate("Starter", "yearly")).status, 400);
    assert.equal((await validate("Growth", "monthly")).status, 400);
    const accepted = await validate("Growth", "yearly");
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.coupon.finalPrice, Math.round(4499 * 12 * .75));
    await db.collection("coupons").updateOne({ code }, { $set: { status: "inactive" } });
    assert.equal((await validate("Growth", "yearly")).status, 400);
  } finally {
    await db.collection("coupons").deleteOne({ code });
    await client.close();
  }
});

liveTest("Live Razorpay webhook rejects invalid signatures, processes payment.captured idempotently, and handles refunds", async () => {
  assert.match(BASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(process.env.TEST_MONGO_URL || "", /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  const statusRes = await fetch(`${BASE_URL}/api/webhook/razorpay`);
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.configured, true);

  // 1. Unauthenticated /api/razorpay/order rejected
  const unauthOrder = await fetch(`${BASE_URL}/api/razorpay/order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planName: "Growth", billingCycle: "monthly" })
  });
  assert.equal(unauthOrder.status, 401);

  // 2. Unsigned or invalid webhook rejected with 401
  const badWebhook = await fetch(`${BASE_URL}/api/webhook/razorpay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": "0000000000000000000000000000000000000000000000000000000000000000"
    },
    body: JSON.stringify({ event: "payment.captured", payload: {} })
  });
  assert.equal(badWebhook.status, 401);

  // 3. Valid signed payment.captured settles paid plan on QA user & deduplicates repeated eventId
  const ts = Date.now();
  const ip = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
  const signup = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({
      name: "Razorpay Test Tenant",
      email: `rzp_webhook_${ts}@example.com`,
      password: "StrongRzp!2026"
    })
  });
  assert.equal(signup.status, 201);
  const signupData = await signup.json();
  const userId = signupData.user.userId;
  const setCookies = signup.headers.getSetCookie ? signup.headers.getSetCookie() : [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

  const eventId = `evt_${ts}`;
  const orderId = `order_${ts}`;
  const paymentId = `pay_${ts}`;
  // A signed event alone is insufficient. A local server-created order must exist.
  const client = await MongoClient.connect(process.env.TEST_MONGO_URL);
  try {
    await client.db("postfly").collection("razorpay_orders").insertOne({
      orderId, userId, organizationId: signupData.user.organizationId, planName: "Growth", billingCycle: "monthly",
      currency: "INR", originalAmount: 4999, discountAmount: 0, finalAmount: 4999, amountPaisa: 499900, status: "created"
    });
  } finally { await client.close(); }

  const capturePayload = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount: 499900,
          currency: "INR",
          method: "upi",
          notes: {
            userId,
            planName: "Growth",
            billingCycle: "monthly",
            couponCode: "NONE"
          }
        }
      }
    }
  });
  const captureSig = crypto.createHmac("sha256", WEBHOOK_SECRET).update(capturePayload).digest("hex");

  const wh1 = await fetch(`${BASE_URL}/api/webhook/razorpay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": captureSig,
      "x-razorpay-event-id": eventId
    },
    body: capturePayload
  });
  assert.equal(wh1.status, 200);
  const wh1Json = await wh1.json();
  assert.equal(wh1Json.received, true);
  assert.equal(wh1Json.duplicate, false);

  // Duplicate webhook with same eventId must deduplicate
  const wh2 = await fetch(`${BASE_URL}/api/webhook/razorpay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": captureSig,
      "x-razorpay-event-id": eventId
    },
    body: capturePayload
  });
  assert.equal(wh2.status, 200);
  const wh2Json = await wh2.json();
  assert.equal(wh2Json.duplicate, true);

  // Billing status reflects activated Growth plan & single invoice
  const billingRes = await fetch(`${BASE_URL}/api/billing/status`, {
    headers: { Cookie: cookieHeader }
  });
  assert.equal(billingRes.status, 200);
  const billingJson = await billingRes.json();
  assert.equal(billingJson.isPaid, true);
  assert.equal(billingJson.currentPlan, "Growth");
  assert.equal(billingJson.history.length, 1);
  assert.equal(billingJson.history[0].paymentId, paymentId);

  // Refund webhook marks invoice REFUNDED cleanly
  const refundPayload = JSON.stringify({
    event: "refund.processed",
    payload: {
      refund: { entity: { id: `rfnd_${ts}`, payment_id: paymentId, amount: 499900 } },
      payment: { entity: { id: paymentId, order_id: orderId, amount: 499900 } }
    }
  });
  const refundSig = crypto.createHmac("sha256", WEBHOOK_SECRET).update(refundPayload).digest("hex");
  const whRefund = await fetch(`${BASE_URL}/api/razorpay/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": refundSig,
      "x-razorpay-event-id": `evt_rfnd_${ts}`
    },
    body: refundPayload
  });
  assert.equal(whRefund.status, 200);

  const afterRefund = await fetch(`${BASE_URL}/api/billing/status`, {
    headers: { Cookie: cookieHeader }
  });
  const afterRefundJson = await afterRefund.json();
  assert.equal(afterRefundJson.history[0].status, "REFUNDED");
});
