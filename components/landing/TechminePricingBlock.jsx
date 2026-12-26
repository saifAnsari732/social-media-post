"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Info, Star } from "lucide-react";
import { USD_INR_RATE } from "@/lib/billing/plans";

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    tagline: "For solo creators & small brands starting out",
    monthlyInr: 2999,
    quarterlyInr: 2849,
    yearlyInr: 2699,
    popular: false,
    ctaLabel: "Start Free Trial",
    quotas: [
      { label: "Social Accounts", value: "3 Channels" },
      { label: "Scheduled Posts", value: "50 / mo" },
      { label: "Copyright Scans", value: "20 / mo" },
      { label: "Cloud Storage", value: "2 GB" }
    ],
    quotaNote: "Zero hidden platform fees on connected accounts",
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
    ctaLabel: "Start for FREE",
    quotas: [
      { label: "Social Accounts", value: "6 Channels" },
      { label: "Scheduled Posts", value: "Unlimited" },
      { label: "Copyright Scans", value: "200 / mo" },
      { label: "Cloud Storage", value: "15 GB" }
    ],
    quotaNote: "Includes 500 Content Studio credits every month",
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
    ctaLabel: "Start for FREE",
    quotas: [
      { label: "Social Accounts", value: "Unlimited" },
      { label: "Scheduled Posts", value: "Unlimited" },
      { label: "Copyright Scans", value: "Unlimited" },
      { label: "Cloud Storage", value: "100 GB" }
    ],
    quotaNote: "Unlimited team members & multi-client workspaces",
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

export default function TechminePricingBlock() {
  const [billingCycle, setBillingCycle] = useState("monthly"); // monthly | quarterly | yearly
  const [currency, setCurrency] = useState("INR"); // INR | USD

  const formatPrice = (plan) => {
    const inr =
      billingCycle === "yearly"
        ? plan.yearlyInr
        : billingCycle === "quarterly"
        ? plan.quarterlyInr
        : plan.monthlyInr;

    if (currency === "USD") {
      const usd = Math.round(inr / USD_INR_RATE);
      return `~$${usd.toLocaleString("en-US")}`;
    }
    return `₹${inr.toLocaleString("en-IN")}`;
  };

  const billingSubtext =
    billingCycle === "yearly"
      ? "Billed annually"
      : billingCycle === "quarterly"
      ? "Billed quarterly"
      : "Billed monthly";

  return (
    <div className="space-y-10">
      {/* Top Techmine-style Toggle Bar + Currency Pill */}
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

      {/* Pricing Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch max-w-6xl mx-auto">
        {PLANS.map((plan) => (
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
              <div className="flex items-center gap-1.5">
                <h3 className="text-[20px] font-bold text-slate-900 tracking-tight">
                  {plan.name}
                </h3>
                <Info className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              </div>
              <p className="text-xs font-medium text-[#059669] leading-snug">
                {plan.tagline}
              </p>
            </div>

            {/* Price */}
            <div className="mt-5 mb-5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[34px] font-extrabold text-slate-950 tracking-tight leading-none">
                  {formatPrice(plan)}
                </span>
                <span className="text-xs font-medium text-slate-500">/ month</span>
              </div>
              <p className="text-xs text-slate-400 mt-1.5 font-normal">
                {billingSubtext}
              </p>
            </div>

            {/* Bright Emerald Primary CTA Button (Top Placement like Techmine) */}
            <Link
              href="/login"
              className="w-full py-3 px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-sm text-center no-underline shadow-sm shadow-emerald-600/15 transition-all"
            >
              {plan.ctaLabel}
            </Link>

            {/* Included Quotas Summary Box (Techmine Rates Card Style) */}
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
        ))}
      </div>
    </div>
  );
}
