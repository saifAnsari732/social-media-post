"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, HelpCircle, MessageSquare, Search } from "lucide-react";

const CATEGORIES = [
  "All Questions",
  "Channels & OAuth",
  "Automation & Safety",
  "Billing & INR Plans",
  "Workspaces & Teams"
];

const FAQS = [
  {
    category: "Channels & OAuth",
    q: "Which social platforms are supported by Postflyr?",
    a: "Postflyr supports Instagram, Facebook Pages, LinkedIn, YouTube & Shorts, X / Twitter, Threads, Pinterest, and Google Business Profile via direct official OAuth 2.0 integrations."
  },
  {
    category: "Channels & OAuth",
    q: "Are Meta permissions officially approved?",
    a: "Yes. Meta App Review has approved pages_manage_posts, instagram_content_publish, instagram_basic, pages_read_engagement, pages_show_list, and Page Public Metadata Access for Postflyr's official Meta integration."
  },
  {
    category: "Channels & OAuth",
    q: "Do I need to share my social media passwords with Postflyr?",
    a: "Never. Every platform uses encrypted OAuth 2.0 authorization tokens granted directly on Meta, Google, LinkedIn, X, Threads, and Pinterest consent screens. You can revoke or reconnect tokens in one click."
  },
  {
    category: "Automation & Safety",
    q: "How does keyword-based Comment & DM automation work?",
    a: "Inside Automation Rules, define any Trigger (Instagram Comment, Facebook Comment, or DM), set matching keywords like 'price', 'link', or 'offer', and choose an automated public reply plus private DM payload."
  },
  {
    category: "Automation & Safety",
    q: "What does the Pre-Flight Copyright & Policy Scanner check?",
    a: "Before publishing videos or Reels, Postflyr runs a pre-flight risk analysis returning a 0–100 safety score to flag copyrighted audio, strike triggers, or policy violations so campaigns stay compliant."
  },
  {
    category: "Automation & Safety",
    q: "Can I schedule Reels, YouTube Shorts, Carousels, and Google Business updates in advance?",
    a: "Yes. Schedule posts for any future date and time from the Post Composer or Content Calendar across Month, Week, and Day views, and save reusable campaign templates."
  },
  {
    category: "Billing & INR Plans",
    q: "What is included in the Starter (₹2,999), Growth (₹4,999) and Pro Unlimited (₹7,999) plans?",
    a: "Starter covers 3 social channels and 50 monthly scheduled posts. Growth unlocks 6 channels, unlimited scheduled posts, 200 copyright scans/mo, unified Social Inbox, and 500 Studio credits. Pro Unlimited offers unlimited accounts, unlimited credits, Google Business Profile automation, and multi-client workspaces."
  },
  {
    category: "Billing & INR Plans",
    q: "How does Razorpay billing work in INR (₹) and USD ($)?",
    a: "All subscriptions are processed securely via Razorpay supporting UPI (GPay, PhonePe, Paytm), Credit/Debit Cards, and Netbanking, with Quarterly (Save 5%) and Yearly (Save 10%) discounts."
  },
  {
    category: "Billing & INR Plans",
    q: "Can I test Postflyr before paying, and can I cancel anytime?",
    a: "Every new account starts with a 5-day free trial with full dashboard access — no credit card required upfront. You can upgrade, switch cycles, or cancel directly from Billing anytime."
  },
  {
    category: "Workspaces & Teams",
    q: "How does multi-tenant isolation protect agency client data?",
    a: "Every workspace is strictly partitioned by tenant identity at the API and database layer so connected channels, drafts, analytics, and automation rules remain completely isolated across accounts."
  },
  {
    category: "Workspaces & Teams",
    q: "Can I invite team members with role-based permissions?",
    a: "Yes. Workspace owners can invite Admins, Managers, Editors, and Viewers under Team Members with granular permissions for publishing, channel management, and billing."
  },
  {
    category: "Automation & Safety",
    q: "How large can uploaded images and videos be?",
    a: "Media uploads stream directly to ImageKit CDN from your browser, bypassing serverless upload limits so high-resolution photos, Reels, and YouTube Shorts upload rapidly without timeouts."
  }
];

export default function FaqExplorer() {
  const [activeCategory, setActiveCategory] = useState("All Questions");
  const [search, setSearch] = useState("");
  const [openFaq, setOpenFaq] = useState(0);

  const visibleFaqs = FAQS.filter((item) => {
    const matchesCat = activeCategory === "All Questions" || item.category === activeCategory;
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <>
      <section className="bg-gradient-to-br from-white via-emerald-50/25 to-[#EFF6FF]/55 pt-10 pb-14 px-4 sm:px-6 border-b border-[#E9EAF3] text-center">
        <div className="max-w-3xl mx-auto space-y-5">
          <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-[#059669] text-xs font-bold uppercase tracking-wider shadow-2xs">
            <HelpCircle className="w-3.5 h-3.5 text-[#10B981]" /> Knowledge Base &amp; Help Center
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-[#17172E] tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-sm sm:text-base text-[#667085] max-w-2xl mx-auto">
            Detailed answers on Postflyr’s multi-tenant architecture, official OAuth 2.0 channel connections, automation workflows, and Razorpay billing.
          </p>

          {/* Search Box */}
          <div className="max-w-lg mx-auto relative pt-2">
            <Search className="w-4 h-4 text-[#98A2B3] absolute left-4 top-[calc(50%+4px)] -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOpenFaq(0);
              }}
              placeholder="Search answers (e.g. OAuth, Razorpay, Reels, DM rules)..."
              className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-[#E9EAF3] text-sm text-[#17172E] placeholder:text-[#98A2B3] shadow-sm focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        </div>
      </section>

      <section className="max-w-4xl mx-auto py-12 px-4 sm:px-6 space-y-6">
        {/* Category Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveCategory(cat);
                setOpenFaq(0);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                activeCategory === cat
                  ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs"
                  : "bg-white text-[#667085] border-[#E9EAF3] hover:text-[#17172E] hover:bg-[#EFF6FF]/50"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Accordion List */}
        <div className="space-y-3">
          {visibleFaqs.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E9EAF3] p-8 text-center text-sm text-[#667085]">
              No matching questions found. Try another keyword or clear your search filter.
            </div>
          ) : (
            visibleFaqs.map((faq, idx) => (
              <div key={faq.q} className="rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full p-5 text-left flex items-center justify-between gap-4 font-bold text-sm text-[#17172E] cursor-pointer hover:bg-[#F7F8FC]/60 transition-colors"
                >
                  <div className="space-y-1">
                    <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                      {faq.category}
                    </span>
                    <div className="pr-4">{faq.q}</div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[#10B981] shrink-0 transition-transform ${
                      openFaq === idx ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openFaq === idx && (
                  <div className="px-5 pb-5 text-xs sm:text-sm text-[#667085] leading-relaxed border-t border-[#E9EAF3] pt-3.5 bg-[#F7F8FC]/40">
                    {faq.a}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Support Callout */}
        <div className="mt-8 rounded-3xl bg-white border border-[#E9EAF3] p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-2xs">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#17172E]">Still have questions about your setup?</h2>
              <p className="text-xs sm:text-sm text-[#667085] mt-1">
                Start your 5-day free trial or reach our onboarding team at +91 95114 50914 for guided channel verification.
              </p>
            </div>
          </div>
          <Link
            href="/login"
            className="px-6 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-xs sm:text-sm shadow-sm no-underline inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            Start 5-Day Free Trial <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    </>
  );
}
