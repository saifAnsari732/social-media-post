import test from "node:test";
import assert from "node:assert/strict";
import { billingStatus, hasActivePaidPlan } from "../lib/billing/subscriptionStatus.mjs";
import { CYCLE_DAYS, computeServerOrderPricing } from "../lib/billing/plans.js";
import { getUserPlanLimits } from "../lib/user.js";

const now = Date.parse("2026-12-19T12:00:00Z");
test("expired subscriptions and refunds do not reactivate from payment history", () => {
  const history = [{ status: "paid" }];
  const expired = { plan: "Growth", isPaid: true, planExpiresAt: "2026-12-18T00:00:00Z" };
  assert.equal(billingStatus(expired, history, now).isPaid, false);
  assert.equal(hasActivePaidPlan({ plan: "5-Day Trial", isPaid: false }, now), false);
  assert.equal(hasActivePaidPlan({ ...expired, planExpiresAt: "invalid" }, now), false);
  assert.equal(hasActivePaidPlan({ ...expired, planExpiresAt: "2027-01-01T00:00:00Z" }, now), true);
  assert.equal(getUserPlanLimits({ ...expired, planExpiresAt: "2000-01-01T00:00:00Z" }).isPaid, false);
});
test("quarterly pricing uses the full quarterly duration", async () => {
  const order = await computeServerOrderPricing({ planName: "Growth", billingCycle: "quarterly" });
  assert.equal(order.durationDays, CYCLE_DAYS.quarterly);
  assert.equal(order.durationDays, 90);
});
