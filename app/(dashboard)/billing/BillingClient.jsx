"use client";

import { useState, useEffect, useCallback } from "react";
import {
  CheckCircle2,
  Zap,
  CreditCard,
  X,
  Tag,
  Check,
  Info,
  Star,
  RefreshCw,
  ShieldCheck,
  Loader2
} from "lucide-react";
import toast from "react-hot-toast";
import { BILLING_PLANS, CYCLE_MONTHS, USD_INR_RATE, getMonthlyRateForCycle } from "@/lib/billing/plans";
import { getStoredUser, setStoredUser, getUserPlanLimits, getCsrfToken } from "@/lib/user";
import { useWorkspaceUser } from "@/components/layout/DashboardShell";

export default function BillingClient({ initialBilling = null }) {
  const workspaceUser = useWorkspaceUser();
  const [loadingPlanId, setLoadingPlanId] = useState(null);
  const [syncingStatus, setSyncingStatus] = useState(false);
  const [user, setUser] = useState(() => workspaceUser || null);
  const [selectedPlan, setSelectedPlan] = useState(
    initialBilling?.isPaid &&
      initialBilling?.currentPlan &&
      !initialBilling.currentPlan.toLowerCase().includes("trial")
      ? initialBilling.currentPlan
      : null
  );
  const [isPaid, setIsPaid] = useState(Boolean(initialBilling?.isPaid));
  const [billingHistory, setBillingHistory] = useState(initialBilling?.history || []);
  const [billingCycle, setBillingCycle] = useState("monthly"); // monthly | quarterly | yearly
  const [currency, setCurrency] = useState("INR"); // INR | USD

  // Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponPlanId, setCouponPlanId] = useState("growth");

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponInput("");
  }, [billingCycle, couponPlanId]);

  const refreshBillingStatus = useCallback(async (activeUserParam = null) => {
    setSyncingStatus(true);
    try {
      const res = await fetch("/api/billing/status", {
        credentials: "include",
        cache: "no-store"
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success) return;

      const currentUser = activeUserParam || getStoredUser();
      if (data.isPaid && data.currentPlan && !data.currentPlan.toLowerCase().includes("trial")) {
        setSelectedPlan(data.currentPlan);
        setIsPaid(true);
        if (currentUser?.userId) {
          const updated = {
            ...currentUser,
            plan: data.currentPlan,
            isPaid: true,
            planExpiresAt: data.planExpiresAt || null,
            trialStartDate: null
          };
          setStoredUser(updated);
          setUser(updated);
        }
      } else {
        setSelectedPlan(null);
        setIsPaid(false);
      }
      if (Array.isArray(data.history)) {
        setBillingHistory(data.history);
      }
    } catch {
      // Non-blocking sync failure
    } finally {
      setSyncingStatus(false);
    }
  }, []);

  useEffect(() => {
    const currentUser = workspaceUser?.userId ? workspaceUser : getStoredUser();
    setUser(currentUser);
    void refreshBillingStatus(currentUser);

    if (typeof window !== "undefined" && !window.Razorpay) {
      const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
      if (!existing) {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        document.body.appendChild(script);
      }
    }
  }, [workspaceUser, refreshBillingStatus]);

  const ensureRazorpayScript = () =>
    new Promise((resolve, reject) => {
      if (typeof window !== "undefined" && window.Razorpay) {
        resolve(window.Razorpay);
        return;
      }
      const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
      if (existing) {
        existing.addEventListener("load", () => resolve(window.Razorpay), { once: true });
        existing.addEventListener("error", () => reject(new Error("Could not load Razorpay Checkout SDK.")), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve(window.Razorpay);
      script.onerror = () => reject(new Error("Could not load Razorpay Checkout SDK."));
      document.body.appendChild(script);
    });

  const handleApplyCoupon = async (codeToApply) => {
    const code = (codeToApply || couponInput).trim();
    if (!code) {
      toast.error("Please enter a coupon code");
      return;
    }
    setCouponLoading(true);
    try {
      const targetPlan = BILLING_PLANS.find((p) => p.id === couponPlanId) || BILLING_PLANS[0];
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken()
        },
        credentials: "include",
        body: JSON.stringify({ code, planName: targetPlan.name, billingCycle })
      });
      const data = await res.json();
      if (data.success && data.valid) {
        setAppliedCoupon(data.coupon);
        setCouponInput(data.coupon.code);
        toast.success(`Coupon "${data.coupon.code}" applied (${data.coupon.discountLabel})`);
      } else {
        toast.error(data.error || "Invalid coupon code");
      }
    } catch {
      toast.error("Failed to validate coupon");
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput("");
    toast.success("Coupon removed");
  };

  const limits = getUserPlanLimits(user ? { ...user, plan: isPaid ? selectedPlan : "5-Day Trial", isPaid } : null);

  const getPlanPricing = (plan) => {
    const perMonthBaseInr = getMonthlyRateForCycle(plan, billingCycle);
    const months = CYCLE_MONTHS[billingCycle] || 1;
    const totalBaseInr = perMonthBaseInr * months;

    let discountedTotalInr = totalBaseInr;
    const couponEligible = Boolean(
      appliedCoupon && plan.id === couponPlanId && (!appliedCoupon.minAmount || totalBaseInr >= Number(appliedCoupon.minAmount))
    );
    if (couponEligible) {
      if (appliedCoupon.type === "percentage") {
        discountedTotalInr = Math.round(totalBaseInr * (1 - appliedCoupon.value / 100));
      } else {
        discountedTotalInr = totalBaseInr - appliedCoupon.value;
      }
      if (discountedTotalInr <= 0) discountedTotalInr = 1;
    }

    const discountedMonthlyInr = Math.max(1, Math.round(discountedTotalInr / months));
    const displayInr = couponEligible ? discountedMonthlyInr : perMonthBaseInr;

    const formatDisplay = (inrVal) => {
      if (currency === "USD") {
        const usd = Math.max(1, Math.round(inrVal / USD_INR_RATE));
        return `~$${usd.toLocaleString("en-US")}`;
      }
      return `₹${inrVal.toLocaleString("en-IN")}`;
    };

    return {
      originalMonthly: couponEligible ? formatDisplay(perMonthBaseInr) : null,
      couponEligible,
      currentMonthly: formatDisplay(displayInr),
      totalBilledDisplay: formatDisplay(discountedTotalInr),
      totalInr: discountedTotalInr,
      originalTotalInr: totalBaseInr,
      discountTotalInr: Math.max(0, totalBaseInr - discountedTotalInr)
    };
  };

  const billingSubtext =
    billingCycle === "yearly"
      ? "Billed annually"
      : billingCycle === "quarterly"
      ? "Billed quarterly"
      : "Billed monthly";

  const handleRazorpayPayment = async (plan) => {
    setLoadingPlanId(plan.id);
    try {
      const RazorpayCtor = await ensureRazorpayScript();
      if (!RazorpayCtor) {
        throw new Error("Razorpay Checkout failed to initialize.");
      }

      const pricing = getPlanPricing(plan);
      const res = await fetch("/api/razorpay/order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken()
        },
        credentials: "include",
        body: JSON.stringify({
          planName: plan.name,
          billingCycle,
          currency: "INR",
          couponCode: pricing.couponEligible && appliedCoupon ? appliedCoupon.code : undefined
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Order creation failed");

      const options = {
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: "Postflyr",
        description: `${plan.name} (${billingCycle}) Subscription${appliedCoupon ? ` · ${appliedCoupon.code}` : ""}`,
        image: typeof window !== "undefined" ? `${window.location.origin}/postflyLOGO.png` : "/postflyLOGO.png",
        order_id: data.orderId,
        modal: {
          ondismiss: () => {
            setLoadingPlanId(null);
          }
        },
        handler: async function (response) {
          toast.loading("Verifying payment with Razorpay...", { id: "rzp-verify" });
          try {
            const verifyRes = await fetch("/api/razorpay/verify", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": getCsrfToken()
              },
              credentials: "include",
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planName: plan.name,
                couponCode: pricing.couponEligible && appliedCoupon ? appliedCoupon.code : undefined,
                originalAmount: data.originalAmount ?? pricing.originalTotalInr,
                discountAmount: data.discountAmount ?? pricing.discountTotalInr,
                amountPaid: data.finalAmount ?? pricing.totalInr,
                billingCycle
              })
            });

            const verifyData = await verifyRes.json();
            if (verifyRes.ok && verifyData.success) {
              toast.success(`Subscribed to ${plan.name} successfully!`, { id: "rzp-verify" });
              setSelectedPlan(plan.name);
              setIsPaid(true);
              if (user?.userId) {
                const updated = { ...user, plan: plan.name, isPaid: true, trialStartDate: null };
                setStoredUser(updated);
                setUser(updated);
              }
              await refreshBillingStatus(user);
            } else if (verifyRes.status === 202 || verifyData.pending) {
              toast(verifyData.message || "Payment confirmation is still processing. Refresh shortly.", { id: "rzp-verify" });
            } else {
              toast.error(verifyData.message || verifyData.error || "Payment verification failed.", { id: "rzp-verify" });
            }
          } catch {
            toast.error("Verification request failed. Webhook auto-sync will reconcile shortly.", { id: "rzp-verify" });
          } finally {
            setLoadingPlanId(null);
          }
        },
        prefill: {
          name: user?.name || "Postflyr Member",
          email: user?.email || "",
          contact: ""
        },
        notes: {
          userId: user?.userId || "",
          planName: plan.name,
          billingCycle
        },
        theme: {
          color: "#1D4ED8"
        }
      };

      const paymentObject = new RazorpayCtor(options);
      paymentObject.on("payment.failed", (resp) => {
        setLoadingPlanId(null);
        const reason = resp?.error?.description || resp?.error?.reason || "Payment failed or was declined.";
        toast.error(reason);
      });
      paymentObject.open();
    } catch (err) {
      toast.error(err.message || "Failed to initiate payment");
      setLoadingPlanId(null);
    }
  };

  return (
    <div className="space-y-8 font-sans max-w-6xl mx-auto pb-8">
      {/* Header matching Landing Pricing */}
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[#059669] text-[11px] font-bold uppercase tracking-wider">
          <ShieldCheck className="w-3.5 h-3.5" />
          Razorpay Verified · 0% Hidden Markup
        </span>
        <h1 className="text-[28px] sm:text-[32px] font-extrabold text-[#17172E] tracking-tight">
          Simple, Transparent Pricing
        </h1>
        <p className="text-[13px] sm:text-[14px] text-[#667085]">
          Choose the plan that fits your publishing workflow, channels, and team automation scale.
        </p>
      </div>

      {/* Current Plan Status Card */}
      <div>
        {isPaid ? (
          <div className="p-5 sm:p-6 rounded-2xl bg-emerald-50/90 border-2 border-[#10B981]/50 flex flex-col gap-4 text-emerald-950 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-emerald-200/80 pb-4">
              <div className="flex items-center gap-3.5">
                <div className="p-3 rounded-2xl bg-[#10B981] text-white shadow-sm shrink-0">
                  <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] uppercase font-bold text-emerald-700 tracking-wider">
                      Active Subscription
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#10B981] text-white text-[10px] font-bold tracking-wide">
                      PAID PLAN ACTIVE
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-emerald-950 mt-0.5">
                    {selectedPlan || user?.plan || "Paid Subscription"} Plan
                  </h2>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    All account limits, multi-channel publishing, inbox, and automation workflows are active.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => refreshBillingStatus(user)}
                disabled={syncingStatus}
                className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-semibold shadow-2xs hover:bg-emerald-100 transition-all cursor-pointer inline-flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingStatus ? "animate-spin" : ""}`} />
                <span>Sync Subscription</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white/85 border border-emerald-200/80 space-y-0.5">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
                  Plan Status
                </span>
                <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> Live &amp; Verified
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white/85 border border-emerald-200/80 space-y-0.5">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
                  Trial Status
                </span>
                <span className="font-bold text-slate-900 text-[12px]">Converted to Paid</span>
              </div>
              <div className="p-3 rounded-xl bg-white/85 border border-emerald-200/80 space-y-0.5">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
                  Latest Payment
                </span>
                <span className="font-bold text-slate-950 text-sm">
                  {billingHistory.length > 0
                    ? `₹${(billingHistory[0].amountPaid || 0).toLocaleString("en-IN")}`
                    : "Verified"}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white/85 border border-emerald-200/80 space-y-0.5">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
                  Transaction Ref
                </span>
                <span className="font-mono font-bold text-[11px] text-emerald-900 truncate block">
                  {billingHistory.length > 0
                    ? billingHistory[0].invoiceId || billingHistory[0].paymentId || "Verified"
                    : "Razorpay Webhook"}
                </span>
              </div>
            </div>
          </div>
        ) : limits.isExpired ? (
          <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-rose-950 shadow-2xs">
            <div className="flex items-center gap-3.5">
              <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <X className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] uppercase font-bold text-rose-700 tracking-wider">
                    Trial Ended
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                    UPGRADE REQUIRED
                  </span>
                </div>
                <p className="text-sm font-bold text-rose-950 mt-0.5">
                  Your 5-Day Free Trial has ended. Choose a plan below to resume full publishing access.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#EFF6FF] border border-[#DCE4F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#17172E]">
            <div className="flex items-center gap-3.5">
              <div className="p-2.5 rounded-xl bg-[#1D4ED8] text-white shrink-0">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] uppercase font-bold text-[#1D4ED8] tracking-wider">
                    Current Plan
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white text-[#1D4ED8] border border-[#DCE4F0] text-[10px] font-bold">
                    5-DAY TRIAL · {limits.trialDaysLeft}D LEFT
                  </span>
                </div>
                <p className="text-xs sm:text-[13px] text-[#667085] mt-0.5">
                  Upgrade anytime below via Razorpay (UPI, Cards, NetBanking) with instant webhook activation.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Discount Coupon Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[#17172E]">Have a Discount Coupon?</h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#059669] border border-emerald-200 text-[10px] font-bold uppercase">
                  Instant Discount
                </span>
              </div>
              <p className="text-xs text-[#667085] mt-0.5">
                Choose a plan, then apply a code before checkout. Discounts only appear on the selected plan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Coupon plan" value={couponPlanId} onChange={(event) => setCouponPlanId(event.target.value)} className="px-3 py-2 rounded-xl border border-[#DCE4F0] text-xs font-semibold text-[#17172E] bg-white">
              {BILLING_PLANS.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
            </select>
            {appliedCoupon ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>
                  <strong>{appliedCoupon.code}</strong> ({appliedCoupon.discountLabel} on {BILLING_PLANS.find((plan) => plan.id === couponPlanId)?.name})
                </span>
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  className="ml-1 p-1 rounded-md hover:bg-emerald-200 text-emerald-700 cursor-pointer"
                  aria-label="Remove coupon"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleApplyCoupon();
                }}
                className="flex items-center gap-2 w-full sm:w-auto"
              >
                <input
                  type="text"
                  aria-label="Coupon code" placeholder="e.g. WELCOME50"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  className="px-3.5 py-2 rounded-xl border border-[#DCE4F0] text-xs font-bold text-[#17172E] uppercase placeholder:normal-case placeholder:font-normal placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] bg-[#F7F8FC] w-40"
                />
                <button
                  type="submit"
                  disabled={couponLoading || !couponInput.trim()}
                  className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-semibold transition-all cursor-pointer shrink-0"
                >
                  {couponLoading ? "Checking..." : "Apply"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Landing-Matched Billing Cycle + Currency Pill Controls */}
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <div className="inline-flex items-center p-1 rounded-full bg-slate-50 border border-slate-200/90 text-xs font-semibold shadow-2xs">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={`px-4 py-2 rounded-full transition-all cursor-pointer ${
                billingCycle === "monthly"
                  ? "bg-white text-slate-900 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("quarterly")}
              className={`px-4 py-2 rounded-full transition-all flex items-center gap-1.5 cursor-pointer ${
                billingCycle === "quarterly"
                  ? "bg-white text-slate-900 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Quarterly</span>
              <span className="text-[10px] font-bold text-[#059669]">SAVE 5%</span>
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("yearly")}
              className={`px-4 py-2 rounded-full transition-all flex items-center gap-1.5 cursor-pointer ${
                billingCycle === "yearly"
                  ? "bg-white text-slate-900 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Yearly</span>
              <span className="text-[10px] font-bold text-[#059669]">SAVE 10%</span>
            </button>
          </div>

          <div className="inline-flex items-center p-1 rounded-full bg-slate-50 border border-slate-200/90 text-xs font-semibold shadow-2xs">
            <button
              type="button"
              onClick={() => setCurrency("INR")}
              className={`px-3.5 py-2 rounded-full transition-all cursor-pointer ${
                currency === "INR"
                  ? "bg-white text-slate-900 shadow-xs font-bold"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              ₹ INR
            </button>
            <button
              type="button"
              onClick={() => setCurrency("USD")}
              className={`px-3.5 py-2 rounded-full transition-all cursor-pointer ${
                currency === "USD"
                  ? "bg-white text-slate-900 shadow-xs font-bold"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              $ USD
            </button>
          </div>
        </div>

        {/* Landing-Matched 3-Column Pricing Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {BILLING_PLANS.map((plan) => {
            const pricing = getPlanPricing(plan);
            const isCurrentActive = Boolean(
              isPaid &&
                selectedPlan &&
                (selectedPlan.toLowerCase().includes(plan.id) ||
                  (plan.id === "pro" && selectedPlan.toLowerCase().includes("unlimited")))
            );
            const isLaunching = loadingPlanId === plan.id;

            return (
              <div
                key={plan.id}
                className={`relative bg-white rounded-2xl p-6 sm:p-7 flex flex-col transition-all ${
                  plan.popular
                    ? "border-2 border-[#10B981] shadow-xl shadow-emerald-600/10"
                    : "border border-slate-200/90 shadow-xs hover:shadow-md"
                }`}
              >
                {plan.popular && (
                  <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-[#10B981] text-white text-[10px] font-bold uppercase tracking-wider px-4 py-1 rounded-full shadow-xs flex items-center gap-1 whitespace-nowrap">
                    <Star className="w-3 h-3 fill-white shrink-0" /> MOST POPULAR
                  </span>
                )}

                {/* Plan Title & Emerald Subtitle */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-[20px] font-bold text-slate-900 tracking-tight">
                        {plan.name}
                      </h3>
                      <Info className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                    </div>
                    {isCurrentActive && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#059669] border border-emerald-200 text-[10px] font-bold">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-[#059669] leading-snug">
                    {plan.tagline}
                  </p>
                </div>

                {/* Price */}
                <div className="mt-5 mb-5">
                  {pricing.originalMonthly && (
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-bold text-slate-400 line-through">
                        {pricing.originalMonthly}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                        {appliedCoupon.discountLabel}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[34px] font-extrabold text-slate-950 tracking-tight leading-none">
                      {pricing.currentMonthly}
                    </span>
                    <span className="text-xs font-medium text-slate-500">/ month</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5 font-normal">
                    {billingSubtext} · {pricing.totalBilledDisplay} total
                    {currency === "USD" ? ` (approx. · billed ₹${pricing.totalInr.toLocaleString("en-IN")} INR)` : ""}
                  </p>
                </div>

                {/* Bright Emerald Primary CTA Button (Top Placement matching Landing) */}
                <button
                  type="button"
                  onClick={() => handleRazorpayPayment(plan)}
                  disabled={isCurrentActive || Boolean(loadingPlanId)}
                  className={`w-full py-3 px-4 rounded-xl font-semibold text-sm text-center shadow-sm transition-all flex items-center justify-center gap-2 ${
                    isCurrentActive
                      ? "bg-slate-100 text-slate-500 border border-slate-200 cursor-default"
                      : "bg-[#10B981] hover:bg-[#059669] text-white shadow-emerald-600/15 cursor-pointer"
                  }`}
                >
                  {isLaunching && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isLaunching
                    ? "Opening Razorpay..."
                    : isCurrentActive
                    ? "Current Active Plan ✓"
                    : pricing.couponEligible && appliedCoupon
                    ? `Pay ${pricing.totalBilledDisplay} via Razorpay`
                    : plan.ctaLabel}
                </button>

                {/* Included Quotas Summary Box */}
                <div className="mt-5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      INCLUDED QUOTAS (0% MARKUP)
                    </span>
                    <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {plan.quotas.map((q) => (
                      <div key={q.label} className="flex items-center justify-between">
                        <span className="text-slate-600 font-normal">{q.label}</span>
                        <span className="text-slate-900 font-semibold">{q.value}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] font-semibold text-[#059669] pt-1 leading-snug">
                    {plan.quotaNote}
                  </p>
                </div>

                {/* Clean Features Checklist */}
                <div className="mt-6 space-y-3 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    FEATURES
                  </p>
                  <ul className="space-y-2.5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-[13px] text-slate-700 leading-snug">
                        <Check className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5 stroke-[2.5]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment & Invoice Transaction History */}
      <div className="bg-white rounded-2xl border border-[#E9EAF3] shadow-2xs p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#17172E]">Invoices &amp; Payment Records</h3>
            <p className="text-xs text-[#667085]">
              Verified transactions &amp; Razorpay webhook settlements
            </p>
          </div>
          <span className="text-xs font-semibold text-[#667085]">
            {billingHistory.length} Recorded
          </span>
        </div>

        {billingHistory.length === 0 ? (
          <div className="text-center py-8 text-slate-400">
            <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-40 text-slate-400" />
            <p className="text-xs font-medium text-slate-500">No payment transactions recorded yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#F7F8FC] text-[#667085] font-bold uppercase tracking-wider text-[10.5px] border-b border-[#E9EAF3]">
                  <th className="p-3">Invoice ID</th>
                  <th className="p-3">Plan</th>
                  <th className="p-3">Cycle</th>
                  <th className="p-3">Subtotal</th>
                  <th className="p-3">Discount</th>
                  <th className="p-3">Amount Paid</th>
                  <th className="p-3">Payment ID</th>
                  <th className="p-3">Date</th>
                  <th className="p-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F2F8] font-medium">
                {billingHistory.map((item, idx) => {
                  const statusUpper = String(item.status || "PAID").toUpperCase();
                  const statusBadge =
                    statusUpper === "REFUNDED" || statusUpper === "PARTIALLY_REFUNDED"
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : statusUpper === "FAILED"
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200";
                  return (
                    <tr key={item.paymentId || item.invoiceId || idx} className="hover:bg-[#F7F8FC]/60 transition-colors">
                      <td className="p-3 font-mono font-bold text-[#17172E]">
                        {item.invoiceId || `INV-2026-${String(idx + 1).padStart(4, "0")}`}
                      </td>
                      <td className="p-3 font-semibold text-[#17172E]">{item.planName}</td>
                      <td className="p-3 capitalize text-[#667085]">{item.billingCycle || "monthly"}</td>
                      <td className="p-3 text-[#667085]">
                        ₹{(item.originalAmount || 0).toLocaleString("en-IN")}
                      </td>
                      <td className="p-3 text-emerald-700 font-semibold">
                        {item.discountAmount > 0
                          ? `-₹${item.discountAmount.toLocaleString("en-IN")}${
                              item.couponCode && item.couponCode !== "NONE" ? ` (${item.couponCode})` : ""
                            }`
                          : "—"}
                      </td>
                      <td className="p-3 font-bold text-[#17172E]">
                        ₹{(item.amountPaid || 0).toLocaleString("en-IN")}
                      </td>
                      <td className="p-3 font-mono text-[11px] text-[#667085]">
                        {item.paymentId || "N/A"}
                      </td>
                      <td className="p-3 text-[#667085]">
                        {item.createdAt
                          ? new Date(item.createdAt).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric"
                            })
                          : "Today"}
                      </td>
                      <td className="p-3 text-right">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge}`}>
                          {statusUpper === "PAID" ? "Paid ✓" : statusUpper}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
