export const BILLING_PLANS = [
  {
    id: "starter",
    name: "Starter",
    tagline: "For solo creators & small brands starting out",
    monthlyInr: 2999,
    quarterlyInr: 2849,
    yearlyInr: 2699,
    popular: false,
    ctaLabel: "Upgrade to Starter",
    quotas: [
      { label: "Social Accounts", value: "3 Channels" },
      { label: "Scheduled Posts", value: "50 / mo" },
      { label: "Copyright Scans", value: "20 / mo" },
      { label: "Cloud Storage", value: "2 GB" }
    ],
    quotaNote: "Zero hidden platform fees on connected accounts",
    limits: {
      maxUsers: 3,
      maxSocialAccounts: 3,
      maxMonthlyPosts: 50,
      maxStorageMb: 2048
    },
    features: [
      "3 Connected Social Accounts",
      "Multi-Platform Post Composer",
      "Visual Content Calendar",
      "20 Copyright & Safe Harbor Scans / mo",
      "Basic Reach & Engagement Analytics",
      "2 GB ImageKit Cloud Media Library",
      "Standard Email Support"
    ]
  },
  {
    id: "growth",
    name: "Growth",
    tagline: "Growth Marketer & Multi-Channel Automation",
    monthlyInr: 4999,
    quarterlyInr: 4749,
    yearlyInr: 4499,
    popular: true,
    ctaLabel: "Upgrade to Growth",
    quotas: [
      { label: "Social Accounts", value: "6 Channels" },
      { label: "Scheduled Posts", value: "Unlimited" },
      { label: "Copyright Scans", value: "200 / mo" },
      { label: "Cloud Storage", value: "15 GB" }
    ],
    quotaNote: "Includes 500 Content Studio credits every month",
    limits: {
      maxUsers: 10,
      maxSocialAccounts: 6,
      maxMonthlyPosts: 10000,
      maxStorageMb: 15360
    },
    features: [
      "6 Connected Social Accounts",
      "Unlimited Scheduled Posts & Queues",
      "200 Deep Copyright & Content ID Scans / mo",
      "500 Content Studio & Hashtag Credits / mo",
      "Unified Social Inbox (Comments & DMs)",
      "Advanced Performance Analytics",
      "3 Team Workspaces & Permissions",
      "Priority Live Chat Support"
    ]
  },
  {
    id: "pro",
    name: "Pro Unlimited",
    tagline: "Expert Marketer, Agencies & Unlimited Scale",
    monthlyInr: 7999,
    quarterlyInr: 7599,
    yearlyInr: 7199,
    popular: false,
    ctaLabel: "Upgrade to Pro Unlimited",
    quotas: [
      { label: "Social Accounts", value: "Unlimited" },
      { label: "Scheduled Posts", value: "Unlimited" },
      { label: "Copyright Scans", value: "Unlimited" },
      { label: "Cloud Storage", value: "100 GB" }
    ],
    quotaNote: "Unlimited team members & multi-client workspaces",
    limits: {
      maxUsers: 100,
      maxSocialAccounts: 500,
      maxMonthlyPosts: 100000,
      maxStorageMb: 102400
    },
    features: [
      "Unlimited Connected Social Accounts",
      "Unlimited Copyright & Fair Use Scans",
      "Google Business Profile & Review Automation",
      "Unlimited Content Studio Credits",
      "Smart Auto-Reply Comment & DM Rules",
      "Multi-Client Workspaces & White-Label",
      "Unlimited Team Members & Roles",
      "24/7 Dedicated Account Manager"
    ]
  }
];

export const CYCLE_MONTHS = {
  monthly: 1,
  quarterly: 3,
  yearly: 12
};

export const CYCLE_DAYS = {
  monthly: 30,
  quarterly: 90,
  yearly: 365
};

// Display-only approximate FX rate; Razorpay charges are settled in INR on the server.
export const USD_INR_RATE = Number(process.env.NEXT_PUBLIC_USD_INR_RATE) > 0
  ? Number(process.env.NEXT_PUBLIC_USD_INR_RATE)
  : 84;

export function normalizeBillingCycle(cycle = "monthly") {
  const c = String(cycle || "monthly").toLowerCase().trim();
  if (c === "annual" || c === "yearly") return "yearly";
  if (c === "quarterly") return "quarterly";
  return "monthly";
}

export function findPlanByName(planName = "") {
  const target = String(planName || "").toLowerCase().trim();
  if (!target) return null;
  if (target.includes("pro") || target.includes("unlimited")) {
    return BILLING_PLANS.find((p) => p.id === "pro");
  }
  if (target.includes("growth")) {
    return BILLING_PLANS.find((p) => p.id === "growth");
  }
  if (target.includes("starter")) {
    return BILLING_PLANS.find((p) => p.id === "starter");
  }
  return null;
}

export function getMonthlyRateForCycle(plan, billingCycle = "monthly") {
  const cycle = normalizeBillingCycle(billingCycle);
  if (cycle === "yearly") return plan.yearlyInr;
  if (cycle === "quarterly") return plan.quarterlyInr;
  return plan.monthlyInr;
}

export async function computeServerOrderPricing({
  planName,
  billingCycle = "monthly",
  couponCode = null,
  validateCouponFn = null
}) {
  const plan = findPlanByName(planName);
  if (!plan) {
    return { valid: false, error: `Unknown subscription plan "${planName}".` };
  }

  const cycle = normalizeBillingCycle(billingCycle);
  const months = CYCLE_MONTHS[cycle];
  const durationDays = CYCLE_DAYS[cycle];
  const perMonthBase = getMonthlyRateForCycle(plan, cycle);
  const baseTotal = perMonthBase * months;

  let finalAmount = baseTotal;
  let discountAmount = 0;
  let appliedCouponCode = null;

  if (couponCode && typeof validateCouponFn === "function") {
    const couponValidation = await validateCouponFn(couponCode, baseTotal, plan.id, cycle);
    if (!couponValidation?.valid) {
      return {
        valid: false,
        error: couponValidation?.error || `Coupon "${String(couponCode).trim()}" is invalid or expired.`
      };
    }
    appliedCouponCode = couponValidation.code;
    finalAmount = couponValidation.finalPrice;
    discountAmount = Math.max(0, baseTotal - finalAmount);
  }

  if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
    finalAmount = 1;
  }

  return {
    valid: true,
    plan,
    planName: plan.name,
    billingCycle: cycle,
    months,
    durationDays,
    perMonthBase,
    originalAmount: baseTotal,
    discountAmount,
    finalAmount: Math.round(finalAmount),
    amountPaisa: Math.round(finalAmount) * 100,
    couponCode: appliedCouponCode
  };
}
