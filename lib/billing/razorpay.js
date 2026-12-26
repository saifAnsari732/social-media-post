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

  let paymentClaimed = false;
  let resumeFromInvoice = null;
  let prevFlags = {};
  if (paymentId) {
    // Atomic claim prevents duplicate invoices, double coupon increments, and duplicate emails
    // when verify and webhook arrive concurrently, AND allows crash-safe recovery if a step
    // after billing_history insert fails.
    const claimKey = String(paymentId);
    const nowIso = new Date().toISOString();
    try {
      const claim = await db.collection("razorpay_payment_settlements").updateOne(
        { _id: claimKey },
        {
          $setOnInsert: {
            paymentId: claimKey,
            orderId: orderId || null,
            source,
            status: "processing",
            claimedAt: nowIso,
            invoiceWritten: false,
            orgUpdated: false,
            orderUpdated: false,
            couponIncremented: false
          }
        },
        { upsert: true }
      );
      paymentClaimed = claim.upsertedCount > 0;
    } catch (err) {
      if (err?.code !== 11000) throw err;
      paymentClaimed = false;
    }
    if (!paymentClaimed) {
      const existingInvoice = await db.collection("billing_history").findOne({ paymentId: claimKey });
      const existingClaim = await db.collection("razorpay_payment_settlements").findOne({ _id: claimKey });
      if (existingInvoice && existingClaim?.status === "settled") {
        return {
          alreadySettled: true,
          invoice: existingInvoice,
          planName: existingInvoice.planName || planName || null
        };
      }
      const claimAgeMs = existingClaim?.claimedAt ? Date.now() - new Date(existingClaim.claimedAt).getTime() : 0;
      const canReclaim =
        existingClaim?.status === "partial_settled" ||
        (existingInvoice && !existingClaim) ||
        (existingClaim && existingClaim.status !== "settled" && claimAgeMs > 5 * 60 * 1000);
      if (canReclaim) {
        if (existingClaim) {
          const reclaim = await db.collection("razorpay_payment_settlements").updateOne(
            { _id: claimKey, status: { $ne: "settled" }, claimedAt: existingClaim.claimedAt },
            { $set: { status: "processing", source, claimedAt: nowIso } }
          );
          paymentClaimed = reclaim.matchedCount > 0;
          prevFlags = existingClaim;
        } else {
          try {
            const ins = await db.collection("razorpay_payment_settlements").updateOne(
              { _id: claimKey },
              {
                $setOnInsert: {
                  paymentId: claimKey,
                  orderId: orderId || existingInvoice?.orderId || null,
                  source,
                  status: "processing",
                  claimedAt: nowIso,
                  invoiceWritten: true,
                  orgUpdated: false,
                  orderUpdated: false,
                  couponIncremented: false
                }
              },
              { upsert: true }
            );
            paymentClaimed = ins.upsertedCount > 0;
          } catch (err) {
            if (err?.code !== 11000) throw err;
            paymentClaimed = false;
          }
        }
        if (paymentClaimed && existingInvoice) {
          resumeFromInvoice = existingInvoice;
        }
      }
      if (!paymentClaimed) {
        if (existingInvoice) {
          return {
            alreadySettled: false,
            inProgress: true,
            invoice: existingInvoice,
            planName: existingInvoice.planName || planName || null
          };
        }
        return {
          alreadySettled: false,
          inProgress: true,
          invoice: null,
          planName: planName || null
        };
      }
    }
  }

  let updatedUser = null;
  let resolvedUserId;
  let resolvedOrgId;
  let resolvedPlanName;
  let resolvedCycle;
  let resolvedOriginal;
  let resolvedDiscount;
  let resolvedPaid;
  let resolvedCoupon;
  let canonicalPlan;
  let orgIdToUpdate;

  try {
    const orderDoc = orderId ? await getRazorpayOrderRecord(orderId) : null;
    if (!resumeFromInvoice && orderDoc?.amountPaisa && amountPaid !== null && amountPaid !== undefined && Number(amountPaid) > 0) {
      const paidPaisa = Math.round(Number(amountPaid) * 100);
      // Reject clear underpayments when compared against the server-recorded order amount (allow 100 paisa rounding tolerance).
      if (paidPaisa + 100 < Number(orderDoc.amountPaisa)) {
        const err = new Error(`Payment amount (${paidPaisa}) is less than order amount (${orderDoc.amountPaisa}).`);
        err.statusCode = 400;
        throw err;
      }
    }

    if (resumeFromInvoice) {
      resolvedUserId = resumeFromInvoice.userId || userId || orderDoc?.userId || null;
      resolvedOrgId = resumeFromInvoice.organizationId || organizationId || orderDoc?.organizationId || null;
      resolvedPlanName = resumeFromInvoice.planName || findPlanByName(planName || orderDoc?.planName)?.name || "Pro Unlimited";
      resolvedCycle = normalizeBillingCycle(resumeFromInvoice.billingCycle || billingCycle || orderDoc?.billingCycle || "monthly");
      resolvedOriginal = Number(resumeFromInvoice.originalAmount || orderDoc?.originalAmount || 0);
      resolvedDiscount = Number(resumeFromInvoice.discountAmount || orderDoc?.discountAmount || 0);
      resolvedPaid = Number(resumeFromInvoice.amountPaid || orderDoc?.finalAmount || 0);
      resolvedCoupon = resumeFromInvoice.couponCode && resumeFromInvoice.couponCode !== "NONE"
        ? resumeFromInvoice.couponCode
        : (orderDoc?.couponCode || null);
      updatedUser = await db.collection("users").findOne({ userId: resolvedUserId });
    } else {
      resolvedUserId = userId || orderDoc?.userId || null;
      resolvedOrgId = organizationId || orderDoc?.organizationId || null;
      resolvedPlanName = findPlanByName(planName || orderDoc?.planName)?.name || planName || orderDoc?.planName || "Pro Unlimited";
      resolvedCycle = normalizeBillingCycle(billingCycle || orderDoc?.billingCycle || "monthly");
      resolvedOriginal =
        originalAmount !== null && originalAmount !== undefined && Number(originalAmount) > 0
          ? Number(originalAmount)
          : Number(orderDoc?.originalAmount || 0);
      resolvedDiscount =
        discountAmount !== null && discountAmount !== undefined
          ? Number(discountAmount)
          : Number(orderDoc?.discountAmount || 0);
      resolvedPaid =
        amountPaid !== null && amountPaid !== undefined && Number(amountPaid) > 0
          ? Number(amountPaid)
          : Number(orderDoc?.finalAmount || 0);
      resolvedCoupon =
        couponCode !== null && couponCode !== undefined && couponCode !== "NONE"
          ? couponCode
          : orderDoc?.couponCode || null;

      if (!resolvedUserId) {
        if (paymentClaimed && paymentId) {
          await db.collection("razorpay_payment_settlements").deleteOne({ _id: String(paymentId) }).catch(() => {});
        }
        return {
          alreadySettled: false,
          skipped: true,
          reason: "Missing userId for Razorpay order/payment settlement."
        };
      }

      updatedUser = await updateUserPlan(resolvedUserId, resolvedPlanName, {
        orderId: orderId || `order_${Date.now().toString(36)}`,
        paymentId: paymentId || `pay_${Date.now().toString().slice(-8)}`,
        organizationId: resolvedOrgId,
        signature: signature || null,
        couponCode: resolvedCoupon,
        originalAmount: resolvedOriginal,
        discountAmount: resolvedDiscount,
        amountPaid: resolvedPaid,
        billingCycle: resolvedCycle,
        paymentMethod,
        status: "paid"
      });

      if (paymentClaimed && paymentId) {
        await db.collection("razorpay_payment_settlements").updateOne(
          { _id: String(paymentId) },
          { $set: { invoiceWritten: true, userId: resolvedUserId } }
        ).catch(() => {});
      }
    }

    // Sync Organization plan and quotas cleanly for multi-tenant isolation
    canonicalPlan = findPlanByName(resolvedPlanName);
    orgIdToUpdate = resolvedOrgId || updatedUser?.organizationId || null;
    if (orgIdToUpdate && !prevFlags.orgUpdated) {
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
      if (paymentClaimed && paymentId) {
        await db.collection("razorpay_payment_settlements").updateOne(
          { _id: String(paymentId) },
          { $set: { orgUpdated: true, organizationId: orgIdToUpdate } }
        ).catch(() => {});
      }
    }

    const effectiveOrderId = orderId || resumeFromInvoice?.orderId || null;
    if (effectiveOrderId && !prevFlags.orderUpdated) {
      await db.collection("razorpay_orders").updateOne(
        { orderId: effectiveOrderId },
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
      if (paymentClaimed && paymentId) {
        await db.collection("razorpay_payment_settlements").updateOne(
          { _id: String(paymentId) },
          { $set: { orderUpdated: true } }
        ).catch(() => {});
      }
    }

    if (resolvedCoupon && resolvedCoupon !== "NONE" && !prevFlags.couponIncremented) {
      await incrementCouponUsage(resolvedCoupon);
      if (paymentClaimed && paymentId) {
        await db.collection("razorpay_payment_settlements").updateOne(
          { _id: String(paymentId) },
          { $set: { couponIncremented: true } }
        ).catch(() => {});
      }
    }

    if (paymentClaimed && paymentId) {
      await db.collection("razorpay_payment_settlements").updateOne(
        { _id: String(paymentId) },
        {
          $set: {
            status: "settled",
            invoiceWritten: true,
            orgUpdated: true,
            orderUpdated: true,
            couponIncremented: true,
            settledAt: new Date().toISOString(),
            userId: resolvedUserId,
            organizationId: orgIdToUpdate
          }
        }
      );
    }
  } catch (err) {
    if (paymentClaimed && paymentId) {
      const existingInvoice = await db.collection("billing_history").findOne({ paymentId: String(paymentId) }).catch(() => null);
      if (!existingInvoice) {
        await db.collection("razorpay_payment_settlements").deleteOne({ _id: String(paymentId) }).catch(() => {});
      } else {
        await db.collection("razorpay_payment_settlements").updateOne(
          { _id: String(paymentId) },
          {
            $set: {
              status: "partial_settled",
              invoiceWritten: true,
              lastError: err?.message || "Post-invoice settlement step failed",
              failedAt: new Date().toISOString()
            }
          }
        ).catch(() => {});
      }
    }
    throw err;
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
      // Do not expire the user's current plan if they have a newer paid order/invoice.
      const newerPaidInvoice = await db.collection("billing_history").findOne({
        userId: orderDoc.userId,
        paymentId: { $ne: String(paymentId || "") },
        status: "PAID",
        ...(orderDoc.settledAt ? { createdAt: { $gt: orderDoc.settledAt } } : {})
      });
      if (!newerPaidInvoice) {
        await db.collection("users").updateOne(
          { userId: orderDoc.userId },
          {
            $set: {
              plan: "Expired",
              isPaid: false,
              isTrialExpired: true,
              planExpiresAt: nowIso,
              planUpdatedAt: nowIso
            }
          }
        );
        if (orderDoc.organizationId) {
          await db.collection("organizations").updateOne(
            { organizationId: orderDoc.organizationId },
            {
              $set: {
                plan: "Expired",
                isPaid: false,
                updatedAt: nowIso
              }
            }
          );
          serverCache.revalidateTag(`org:${orderDoc.organizationId}`);
        }
        serverCache.revalidateTag(`user:${orderDoc.userId}`);
      }
    }
  }
}

export async function processRazorpayWebhookEvent({ eventId, event, payload }) {
  const db = await getDb();
  const dedupKey = eventId || `${event}:${payload?.refund?.entity?.id || payload?.payment?.entity?.id || payload?.order?.entity?.id || ""}`;
  if (!dedupKey || dedupKey === `${event}:`) {
    throw new Error("Missing Razorpay webhook event identity for deduplication.");
  }

  // Atomic claim prevents concurrent identical webhook deliveries from double-processing.
  let claimed = false;
  try {
    const claim = await db.collection("razorpay_webhook_events").updateOne(
      { eventId: dedupKey },
      { $setOnInsert: { eventId: dedupKey, event, status: "processing", claimedAt: new Date().toISOString() } },
      { upsert: true }
    );
    claimed = claim.upsertedCount > 0;
  } catch (err) {
    if (err?.code !== 11000) throw err;
    claimed = false;
  }
  if (!claimed) {
    // Reclaim failed/incomplete events or stale processing leases (>10m after worker crash).
    const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const reclaim = await db.collection("razorpay_webhook_events").updateOne(
      {
        eventId: dedupKey,
        $or: [
          { status: "failed" },
          { processed: false, status: { $ne: "processing" } },
          { status: "processing", claimedAt: { $lte: staleBefore } }
        ]
      },
      { $set: { status: "processing", reclaimedAt: new Date().toISOString(), claimedAt: new Date().toISOString() } }
    );
    if (reclaim.matchedCount === 0) {
      return { duplicate: true, eventId: dedupKey, event };
    }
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
      if (settlement?.skipped || settlement?.inProgress) {
        throw new Error(settlement.reason || "Payment settlement is pending retry.");
      }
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
      const refundAmount = Number(refundEntity?.amount || 0);
      const orderRecord = orderId
        ? await getRazorpayOrderRecord(orderId)
        : paymentId
          ? await db.collection("razorpay_orders").findOne({ paymentId: String(paymentId) })
          : null;
      const paidAmount = Number(paymentEntity?.amount || orderRecord?.amountPaisa || 0);
      // Only treat as full refund when paid amount is known and covered by refundAmount.
      const fullRefund = paidAmount > 0 ? refundAmount >= paidAmount : false;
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
          status: "processed",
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
    await db.collection("razorpay_webhook_events").updateOne(
      { eventId: dedupKey },
      { $set: { status: "failed", processed: false, failedAt: new Date().toISOString(), error: err?.message || "Webhook processing failed" } }
    ).catch(() => {});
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
