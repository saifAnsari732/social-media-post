export function hasActivePaidPlan(user, now = Date.now()) {
  if (!user) return false;
  const plan = String(user.plan || "").toLowerCase();
  if (["trial", "expired", "blocked", "no active"].some(s => plan.includes(s))) return false;
  const paid = user.isPaid === true || ["starter", "growth", "pro", "agency", "enterprise", "unlimited"].some(s => plan.includes(s));
  if (!paid) return false;
  // Older manually assigned plans may have no expiry.
  if (user.planExpiresAt) {
    const expiry = new Date(user.planExpiresAt).getTime();
    if (!Number.isFinite(expiry) || expiry <= now) return false;
  }
  return true;
}

export function billingStatus(user, history = [], now = Date.now()) {
  const isPaid = hasActivePaidPlan(user, now);
  const rawPlan = String(user?.plan || "").trim();
  const hadPaidPlan = Boolean(user?.isPaid || /starter|growth|pro|agency|enterprise|unlimited|expired/i.test(rawPlan));
  return {
    currentPlan: isPaid ? (rawPlan || "Active Paid Plan") : hadPaidPlan ? (rawPlan || "Expired") : "5-Day Trial",
    isPaid,
    userPlan: rawPlan || "5-Day Trial",
    planPurchasedAt: user?.planPurchasedAt || null,
    planExpiresAt: user?.planExpiresAt || null,
    planUpdatedAt: user?.planUpdatedAt || null,
    trialStartDate: isPaid || hadPaidPlan ? null : (user?.trialStartDate || user?.createdAt || null),
    history
  };
}
