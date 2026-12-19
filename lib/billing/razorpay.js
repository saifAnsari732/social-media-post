import clientPromise from "@/lib/mongodb";
import { updateUserPlan, incrementCouponUsage } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { findPlanByName, normalizeBillingCycle } from "@/lib/billing/plans";
export {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature
} from "@/lib/billing/signatures";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export function getRazorpayCredentials() {
  return {
    keyId: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || "",
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || ""
  };
}

export async function saveRazorpayOrderRecord(record) {
  const db = await getDb();
  const doc = {
    orderId: record.orderId,
    userId: record.userId,
    organizationId: record.organizationId || null,
    planName: record.planName,
    billingCycle: normalizeBillingCycle(record.billingCycle),
    currency: record.currency || "INR",
    originalAmount: Number(record.originalAmount) || 0,
    discountAmount: Number(record.discountAmount) || 0,
    finalAmount: Number(record.finalAmount) || 0,
    amountPaisa: Number(record.amountPaisa) || 0,
    couponCode: record.couponCode || null,
    receipt: record.receipt || null,
    status: "created",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  await db.collection("razorpay_orders").updateOne(
    { orderId: doc.orderId },
    { $setOnInsert: doc },
    { upsert: true }
  );
  return doc;
}

export async function getRazorpayOrderRecord(orderId) {
  if (!orderId) return null;
  const db = await getDb();
  return db.collection("razorpay_orders").findOne({ orderId: String(orderId).trim() });
}

export async function settleRazorpayPayment({
  orderId,
  paymentId,
  signature = null,
  userId = null,
  organizationId = null,
  planName = null,
  billingCycle = null,
  originalAmount = null,
  discountAmount = null,
  amountPaid = null,
  couponCode = null,
  paymentMethod = "Razorpay (Online Payment)",
  source = "verify"
}) {
  const db = await getDb();

  if (paymentId) {
    const existingInvoice = await db.collection("billing_history").findOne({ paymentId: String(paymentId) });
    if (existingInvoice) {
      return {
        alreadySettled: true,
        invoice: existingInvoice,
        planName: existingInvoice.planName
      };
    }
  }

  const orderDoc = orderId ? await getRazorpayOrderRecord(orderId) : null;
  const resolvedUserId = userId || orderDoc?.userId || null;
  const resolvedOrgId = organizationId || orderDoc?.organizationId || null;
  const resolvedPlanName = findPlanByName(planName || orderDoc?.planName)?.name || planName || orderDoc?.planName || "Pro Unlimited";
  const resolvedCycle = normalizeBillingCycle(billingCycle || orderDoc?.billingCycle || "monthly");
  const resolvedOriginal =
    originalAmount !== null && originalAmount !== undefined && Number(originalAmount) > 0
      ? Number(originalAmount)
      : Number(orderDoc?.originalAmount || 0);
  const resolvedDiscount =
    discountAmount !== null && discountAmount !== undefined
      ? Number(discountAmount)
      : Number(orderDoc?.discountAmount || 0);
  const resolvedPaid =
    amountPaid !== null && amountPaid !== undefined && Number(amountPaid) > 0
      ? Number(amountPaid)
      : Number(orderDoc?.finalAmount || 0);
  const resolvedCoupon =
    couponCode !== null && couponCode !== undefined && couponCode !== "NONE"
      ? couponCode
      : orderDoc?.couponCode || null;

  if (!resolvedUserId) {
    return {
      alreadySettled: false,
      skipped: true,
      reason: "Missing userId for Razorpay order/payment settlement."
    };
  }

  const updatedUser = await updateUserPlan(resolvedUserId, resolvedPlanName, {
    orderId: orderId || `order_${Date.now().toString(36)}`,
    paymentId: paymentId || `pay_${Date.now().toString().slice(-8)}`,
    signature: signature || null,
    couponCode: resolvedCoupon,
    originalAmount: resolvedOriginal,
    discountAmount: resolvedDiscount,
    amountPaid: resolvedPaid,
    billingCycle: resolvedCycle,
    paymentMethod,
    status: "paid"
  });

  // Sync Organization plan and quotas cleanly for multi-tenant isolation
  const canonicalPlan = findPlanByName(resolvedPlanName);
  const orgIdToUpdate = resolvedOrgId || updatedUser?.organizationId || null;
  if (orgIdToUpdate) {
    const orgUpdate = {
      plan: resolvedPlanName,
      isPaid: true,
      updatedAt: new Date().toISOString()
    };
    if (canonicalPlan?.limits) {
      orgUpdate.limits = canonicalPlan.limits;
    }
    await db.collection("organizations").updateOne(
      { organizationId: orgIdToUpdate },
      { $set: orgUpdate }
    );
  }

  if (orderId) {
    await db.collection("razorpay_orders").updateOne(
      { orderId },
      {
        $set: {
          status: "paid",
          paymentId: paymentId || null,
          settledBy: source,
          settledAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      }
    );
  }

  if (resolvedCoupon && resolvedCoupon !== "NONE") {
    await incrementCouponUsage(resolvedCoupon);
  }

  serverCache.revalidateTag(`user:${resolvedUserId}`);
  if (orgIdToUpdate) serverCache.revalidateTag(`org:${orgIdToUpdate}`);

  const createdInvoice = paymentId
    ? await db.collection("billing_history").findOne({ paymentId: String(paymentId) })
    : null;

  try {
    const userEmail = updatedUser?.email;
    const userName = updatedUser?.name || "Valued Subscriber";
    if (userEmail) {
      const { sendInvoiceEmail } = await import("@/lib/email");
      sendInvoiceEmail({
        invoiceId: createdInvoice?.invoiceId || `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        userName,
        userEmail,
        userId: resolvedUserId,
        planName: resolvedPlanName,
        originalAmount: resolvedOriginal || canonicalPlan?.monthlyInr || 7999,
        discountAmount: resolvedDiscount || 0,
        amountPaid: resolvedPaid || 1,
        couponCode: resolvedCoupon,
        paymentId,
        orderId,
        paymentMethod,
        billingCycle: resolvedCycle,
        createdAt: createdInvoice?.createdAt || new Date().toISOString()
      }).catch((err) => console.error("[Razorpay Settlement] Invoice email error:", err?.message));
    }
  } catch (emailErr) {
    console.error("[Razorpay Settlement] Email dispatch error:", emailErr?.message);
  }

  return {
    alreadySettled: false,
    invoice: createdInvoice,
    planName: resolvedPlanName,
    userId: resolvedUserId
  };
}

export async function recordRazorpayFailure({
  orderId,
  paymentId,
  errorCode = null,
  errorDescription = null,
  errorReason = null
}) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  if (orderId) {
    await db.collection("razorpay_orders").updateOne(
      { orderId },
      {
        $set: {
          status: "failed",
          lastPaymentId: paymentId || null,
          failureCode: errorCode,
          failureDescription: errorDescription,
          failureReason: errorReason,
          failedAt: nowIso,
          updatedAt: nowIso
        }
      }
    );
  }
}

export async function recordRazorpayRefund({
  orderId = null,
  paymentId,
  refundId,
  refundAmountPaisa = 0,
  fullRefund = true
}) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const nextStatus = fullRefund ? "REFUNDED" : "PARTIALLY_REFUNDED";

  if (paymentId) {
    await db.collection("billing_history").updateMany(
      { paymentId: String(paymentId) },
      {
        $set: {
          status: nextStatus,
          refundId: refundId || null,
          refundAmount: Math.round(Number(refundAmountPaisa || 0) / 100),
          refundedAt: nowIso
        }
      }
    );
  }

  const orderDoc = orderId
    ? await getRazorpayOrderRecord(orderId)
    : paymentId
      ? await db.collection("razorpay_orders").findOne({ paymentId: String(paymentId) })
      : null;

  if (orderDoc) {
    await db.collection("razorpay_orders").updateOne(
      { orderId: orderDoc.orderId },
      {
        $set: {
          status: fullRefund ? "refunded" : "partially_refunded",
          refundId: refundId || null,
          refundedAt: nowIso,
          updatedAt: nowIso
        }
      }
    );

    if (fullRefund && orderDoc.userId) {
      await db.collection("users").updateOne(
        { userId: orderDoc.userId },
        {
          $set: {
            plan: "5-Day Trial",
            isPaid: false,
            planUpdatedAt: nowIso
          }
        }
      );
      if (orderDoc.organizationId) {
        await db.collection("organizations").updateOne(
          { organizationId: orderDoc.organizationId },
          {
            $set: {
              plan: "5-Day Trial",
              isPaid: false,
              updatedAt: nowIso
            }
          }
        );
      }
    }
  }
}

export async function processRazorpayWebhookEvent({ eventId, event, payload }) {
  const db = await getDb();
  const dedupKey = eventId || `${event}:${payload?.payment?.entity?.id || payload?.order?.entity?.id || payload?.refund?.entity?.id || Date.now()}`;

  const existing = await db.collection("razorpay_webhook_events").findOne({ eventId: dedupKey });
  if (existing?.processed) {
    return { duplicate: true, eventId: dedupKey, event };
  }

  const paymentEntity = payload?.payment?.entity || null;
  const orderEntity = payload?.order?.entity || null;
  const refundEntity = payload?.refund?.entity || null;

  const orderId = paymentEntity?.order_id || orderEntity?.id || null;
  const paymentId = paymentEntity?.id || refundEntity?.payment_id || null;
  const notes = paymentEntity?.notes || orderEntity?.notes || {};

  let outcome = { event, orderId, paymentId };

  try {
    if (event === "payment.authorized") {
      if (orderId) {
        await db.collection("razorpay_orders").updateOne(
          { orderId },
          {
            $set: {
              status: "authorized",
              paymentId,
              updatedAt: new Date().toISOString()
            }
          }
        );
      }
    } else if (event === "payment.captured" || event === "order.paid") {
      const amountPaisa = paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount ?? 0;
      const settlement = await settleRazorpayPayment({
        orderId,
        paymentId,
        userId: notes?.userId || null,
        organizationId: notes?.organizationId || null,
        planName: notes?.planName || null,
        billingCycle: notes?.billingCycle || null,
        amountPaid: amountPaisa > 0 ? Math.round(amountPaisa / 100) : null,
        couponCode: notes?.couponCode && notes.couponCode !== "NONE" ? notes.couponCode : null,
        paymentMethod: paymentEntity?.method ? `Razorpay (${String(paymentEntity.method).toUpperCase()})` : "Razorpay Webhook",
        source: `webhook:${event}`
      });
      outcome = { ...outcome, settlement };
    } else if (event === "payment.failed") {
      await recordRazorpayFailure({
        orderId,
        paymentId,
        errorCode: paymentEntity?.error_code || null,
        errorDescription: paymentEntity?.error_description || null,
        errorReason: paymentEntity?.error_reason || null
      });
    } else if (event === "refund.created" || event === "refund.processed") {
      const refundAmount = refundEntity?.amount || 0;
      const paidAmount = paymentEntity?.amount || 0;
      const fullRefund = paidAmount > 0 ? refundAmount >= paidAmount : event === "refund.processed";
      await recordRazorpayRefund({
        orderId,
        paymentId,
        refundId: refundEntity?.id || null,
        refundAmountPaisa: refundAmount,
        fullRefund
      });
    }

    await db.collection("razorpay_webhook_events").updateOne(
      { eventId: dedupKey },
      {
        $set: {
          eventId: dedupKey,
          event,
          orderId,
          paymentId,
          processed: true,
          processedAt: new Date().toISOString()
        }
      },
      { upsert: true }
    );

    await db.collection("webhook_logs").insertOne({
      provider: "razorpay",
      platform: "razorpay",
      event,
      eventType: event,
      eventId: dedupKey,
      orderId,
      paymentId,
      status: "processed",
      payload: { eventId: dedupKey, orderId, paymentId, status: "processed" },
      receivedAt: new Date().toISOString()
    });

    return { duplicate: false, eventId: dedupKey, ...outcome };
  } catch (err) {
    await db.collection("webhook_logs").insertOne({
      provider: "razorpay",
      platform: "razorpay",
      event,
      eventType: event,
      eventId: dedupKey,
      orderId,
      paymentId,
      status: "error",
      payload: { eventId: dedupKey, orderId, paymentId, status: "error", error: err?.message || "Webhook processing failed" },
      error: err?.message || "Webhook processing failed",
      receivedAt: new Date().toISOString()
    }).catch(() => {});
    throw err;
  }
}
