"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Folder,
  Globe,
  Layers,
  MapPin,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  Users,
  Zap
} from "lucide-react";

const CATEGORIES = [
  "All Capabilities",
  "Publishing & Studio",
  "Automation & Inbox",
  "Safety & Compliance",
  "Team & Analytics"
];

const FEATURES = [
  {
    num: "01",
    category: "Publishing & Studio",
    title: "1-Click Multi-Channel Publishing",
    badge: "CORE ENGINE",
    summary:
      "Compose once and publish simultaneously across Instagram, Facebook Pages, YouTube Shorts, LinkedIn, Threads, X / Twitter, and Pinterest with per-network preview rendering.",
    specs: [
      "Reels, Shorts, Carousels & high-res image formatting",
      "Real-time feed & mobile mockup preview before publishing",
      "Per-channel caption & hashtag customization"
    ],
    ctaHref: "/publisher",
    ctaLabel: "Open Post Composer",
    icon: Send
  },
  {
    num: "02",
    category: "Publishing & Studio",
    title: "Gemini Content & Caption Studio",
    badge: "CONTENT ENGINE",
    summary:
      "Turn raw keywords or product notes into scroll-stopping hooks, tailored captions, and targeted hashtags tuned to brand tone and character length.",
    specs: [
      "4 tone presets: Professional, Engaging, Casual, Promotional",
      "Length modes: Punchy (50w), Standard (100w), Detailed (300w)",
      "One-click prompt enhancer and hashtag count selector (5–30)"
    ],
    ctaHref: "/publisher",
    ctaLabel: "Try Studio Generator",
    icon: Zap
  },
  {
    num: "03",
    category: "Safety & Compliance",
    title: "Pre-Flight Copyright & Policy Shield",
    badge: "RISK SCANNER",
    summary:
      "Scan uploaded videos, background music, and captions before publishing to detect copyright matches, strike risks, and monetization blockers.",
    specs: [
      "0–100 safety confidence score with clear risk breakdown",
      "Flags unlicensed audio tracks & commercial policy issues",
      "Safe Harbor & Fair Use verification logging"
    ],
    ctaHref: "/publisher",
    ctaLabel: "Run Safety Scan",
    icon: ShieldCheck
  },
  {
    num: "04",
    category: "Automation & Inbox",
    title: "Keyword Auto-Reply & DM Triggers",
    badge: "24/7 AUTOMATION",
    summary:
      "Convert comments into conversations automatically. Trigger instant public replies and private direct messages whenever users comment target keywords.",
    specs: [
      "Exact, contains & multi-keyword trigger conditions",
      "Works on Instagram Reels/Feed & Facebook Page posts",
      "Built-in webhook delivery tracking & retry logs"
    ],
    ctaHref: "/rules",
    ctaLabel: "Build Automation Rule",
    icon: MessageCircle
  },
  {
    num: "05",
    category: "Publishing & Studio",
    title: "Visual Content Calendar & Queue",
    badge: "SCHEDULING",
    summary:
      "Plan weeks of campaigns at a glance across Month, Week, and Day views with color-coded network badges and status tracking.",
    specs: [
      "Track Scheduled, Published, Draft & Failed statuses",
      "Instant reschedule & draft-to-live publishing actions",
      "Click any calendar date to launch composer pre-filled"
    ],
    ctaHref: "/calendar",
    ctaLabel: "Open Calendar",
    icon: Calendar
  },
  {
    num: "06",
    category: "Automation & Inbox",
    title: "Unified Social Inbox & Comments Hub",
    badge: "ENGAGEMENT",
    summary:
      "Respond to direct messages and post comments across connected Instagram and Facebook accounts from one clean team workspace.",
    specs: [
      "Filter by All, Unread, Instagram, Facebook & Assigned",
      "View customer context alongside conversation history",
      "Moderation controls to reply, resolve, or hide comments"
    ],
    ctaHref: "/inbox",
    ctaLabel: "Open Social Inbox",
    icon: Globe
  },
  {
    num: "07",
    category: "Publishing & Studio",
    title: "ImageKit Cloud Media Library",
    badge: "CDN ASSETS",
    summary:
      "Bypass serverless upload size limits with direct-to-CDN image and video uploads, instant preview playback, and reusable brand folders.",
    specs: [
      "Direct high-speed ImageKit CDN upload pipeline",
      "Filter assets by Images, Videos & upload timestamps",
      "1-click insert from Media Library into any post"
    ],
    ctaHref: "/media",
    ctaLabel: "Browse Media Library",
    icon: Folder
  },
  {
    num: "08",
    category: "Team & Analytics",
    title: "Cross-Network Reach & Growth Analytics",
    badge: "INSIGHTS",
    summary:
      "Measure total reach, impressions, likes, comments, shares, and top-performing posts across 7D, 30D, 90D, and 1Y windows.",
    specs: [
      "Real-time per-platform follower & growth velocity bars",
      "Best-performing post breakdown & engagement trends",
      "Interactive CSV export & executive reporting view"
    ],
    ctaHref: "/analytics",
    ctaLabel: "Explore Analytics",
    icon: BarChart3
  },
  {
    num: "09",
    category: "Team & Analytics",
    title: "Google Business Profile & Team RBAC",
    badge: "MULTI-TENANT",
    summary:
      "Manage verified Google Business locations and customer reviews alongside strict multi-tenant team roles (Owner, Admin, Manager, Editor, Viewer).",
    specs: [
      "Zero cross-tenant data leakage via strict userId isolation",
      "GMB location insights, review replies & local updates",
      "Role-based workspace invitations & usage governance"
    ],
    ctaHref: "/team",
    ctaLabel: "Manage Workspace",
    icon: Users
  }
];

const COMPARISON_ROWS = [
  { capability: "Connected Social Networks", starter: "Up to 3 Channels", growth: "Up to 6 Channels", pro: "Unlimited Channels" },
  { capability: "Multi-Platform Composer & Previews", starter: "Included", growth: "Included", pro: "Included" },
  { capability: "Monthly Scheduled Posts", starter: "50 Posts / mo", growth: "Unlimited", pro: "Unlimited" },
  { capability: "Pre-Flight Copyright Risk Scans", starter: "20 Scans / mo", growth: "200 Scans / mo", pro: "Unlimited Scans" },
  { capability: "Auto-Reply Comment & DM Workflows", starter: "Basic", growth: "Full Rules Engine", pro: "Unlimited + Priority" },
  { capability: "Google Business Profile & Reviews", starter: "—", growth: "1 Location", pro: "Multi-Location" },
  { capability: "Team Members & Client Isolation", starter: "1 Seat", growth: "3 Seats", pro: "Unlimited Workspaces" }
];

export default function FeaturesExplorer() {
  const [activeCategory, setActiveCategory] = useState("All Capabilities");
  const [query, setQuery] = useState("");

  const filtered = FEATURES.filter((f) => {
    const matchesCat = activeCategory === "All Capabilities" || f.category === activeCategory;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      f.title.toLowerCase().includes(q) ||
      f.summary.toLowerCase().includes(q) ||
      f.specs.some((s) => s.toLowerCase().includes(q));
    return matchesCat && matchesQuery;
  });

  return (
    <>
      {/* ── HERO SPLIT WITH 3D STUDIO CHARACTER ── */}
      <section className="bg-gradient-to-br from-white via-emerald-50/25 to-[#EFF6FF]/55 pt-8 pb-14 px-4 sm:px-6 border-b border-[#E9EAF3]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-[#059669] text-xs font-bold uppercase tracking-wider shadow-2xs">
              <Layers className="w-3.5 h-3.5 text-[#10B981]" /> Enterprise SaaS Capabilities
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold text-[#17172E] tracking-tight leading-[1.1]">
              Everything Needed to Create, Automate &amp; Scale Social
            </h1>
            <p className="text-sm sm:text-base text-[#667085] leading-relaxed max-w-xl">
              Postflyr combines cross-platform scheduling, pre-flight copyright safety scanning, 24/7 comment &amp; DM automation, Google Business Profile management, and unified analytics inside one isolated multi-tenant platform.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
              {[
                { label: "7+ Networks", sub: "Official OAuth 2.0" },
                { label: "98.2% SLA", sub: "API Delivery Rate" },
                { label: "0–100 Score", sub: "Pre-Flight Safety" }
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-white border border-[#E9EAF3] px-3.5 py-2.5 shadow-2xs">
                  <div className="text-sm font-extrabold text-[#17172E]">{stat.label}</div>
                  <div className="text-[11px] font-medium text-[#667085]">{stat.sub}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/login"
                className="px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm shadow-md shadow-emerald-600/20 no-underline inline-flex items-center gap-2 transition-all"
              >
                Start 5-Day Free Trial <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/pricing"
                className="px-6 py-3.5 rounded-xl bg-white border border-[#E9EAF3] hover:bg-[#F7F8FC] text-[#17172E] font-semibold text-sm no-underline transition-all"
              >
                Compare Plans
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-white border border-[#E9EAF3] p-3 shadow-xl shadow-indigo-950/5">
              <img
                src="/images/features-studio-3d.jpg"
                alt="Postflyr Creative Director Multi-Channel Studio 3D Illustration"
                className="w-full h-auto max-h-[380px] rounded-2xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── INTERACTIVE FILTER & FEATURE GRID ── */}
      <section className="max-w-7xl mx-auto py-14 px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-[#E9EAF3] shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeCategory === cat
                    ? "bg-[#1D4ED8] text-white shadow-xs"
                    : "bg-[#F7F8FC] text-[#667085] hover:text-[#17172E] hover:bg-[#EFF6FF]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[#98A2B3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search capabilities (e.g. Reels, DM)..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] text-xs text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((f) => (
            <div
              key={f.num}
              className="rounded-2xl bg-white border border-[#E9EAF3] p-6 shadow-2xs hover:border-[#1D4ED8]/40 hover:shadow-md transition-all flex flex-col justify-between space-y-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] border border-[#1D4ED8]/15 flex items-center justify-center">
                    <f.icon className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-50 text-[#059669] border border-emerald-200/70">
                    {f.badge}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-bold text-[#98A2B3] uppercase tracking-wider mb-1">
                    Module {f.num} · {f.category}
                  </div>
                  <h2 className="text-lg font-bold text-[#17172E]">{f.title}</h2>
                  <p className="text-[13px] text-[#667085] leading-relaxed mt-2">{f.summary}</p>
                </div>

                <ul className="space-y-2 pt-2 border-t border-[#E9EAF3]">
                  {f.specs.map((spec) => (
                    <li key={spec} className="flex items-start gap-2 text-xs text-[#17172E]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" />
                      <span>{spec}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Link
                href={f.ctaHref}
                className="inline-flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#F7F8FC] hover:bg-[#EFF6FF] text-[#1D4ED8] font-semibold text-xs no-underline transition-colors border border-[#E9EAF3]"
              >
                <span>{f.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* ── WORKFLOW CAPABILITY MATRIX ── */}
      <section className="max-w-6xl mx-auto pb-16 px-4 sm:px-6">
        <div className="bg-white rounded-3xl border border-[#E9EAF3] p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#17172E]">
                Platform Capability Breakdown by Tier
              </h2>
              <p className="text-xs sm:text-sm text-[#667085] mt-1">
                Built to scale seamlessly from solo creators to high-volume multi-brand agencies.
              </p>
            </div>
            <Link
              href="/pricing"
              className="px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white font-semibold text-xs no-underline inline-flex items-center gap-1.5 self-start"
            >
              View Full Pricing <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-[#E9EAF3] text-[#667085] uppercase text-[11px] font-bold">
                  <th className="py-3 pr-4">Capability</th>
                  <th className="py-3 px-4">Starter</th>
                  <th className="py-3 px-4 text-[#059669]">Growth (Popular)</th>
                  <th className="py-3 pl-4 text-[#1D4ED8]">Pro Unlimited</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EAF3]">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.capability} className="hover:bg-[#F7F8FC]/70">
                    <td className="py-3.5 pr-4 font-semibold text-[#17172E]">{row.capability}</td>
                    <td className="py-3.5 px-4 text-[#667085]">{row.starter}</td>
                    <td className="py-3.5 px-4 font-semibold text-[#059669]">{row.growth}</td>
                    <td className="py-3.5 pl-4 font-semibold text-[#1D4ED8]">{row.pro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}
