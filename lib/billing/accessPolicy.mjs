import { hasActivePaidPlan } from "./subscriptionStatus.mjs";

export const TRIAL_DURATION_MS = 5 * 24 * 60 * 60 * 1000;

export function workspaceAccess(user, now = Date.now(), isAdmin = false) {
  if (isAdmin) return { allowed: true, reason: "admin", expiresAt: null };
  if (hasActivePaidPlan(user, now)) return { allowed: true, reason: "paid", expiresAt: user.planExpiresAt || null };
  const plan = String(user?.plan || "").toLowerCase();
  if (!user || user.isPaid || ["expired", "blocked", "no active", "starter", "growth", "pro", "agency", "enterprise", "unlimited"].some(s => plan.includes(s))) {
    return { allowed: false, reason: "subscription_expired", expiresAt: user?.planExpiresAt || null };
  }
  const start = Date.parse(user.trialStartDate || user.createdAt || "");
  const expires = start + TRIAL_DURATION_MS;
  const allowed = Number.isFinite(expires) && start <= now && now < expires;
  return { allowed, reason: allowed ? "trial" : "trial_expired", expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null };
}
