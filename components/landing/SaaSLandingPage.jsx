"use client";

import React, { useState, useEffect, useRef, Fragment } from "react";
import Link from "next/link";
import ClientReviewsSlider from "@/components/landing/ClientReviewsSlider";
import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import TechminePricingBlock from "@/components/landing/TechminePricingBlock";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import CustomCursor from "@/components/ui/CustomCursor";
import ScrollProgressBar from "@/components/ui/ScrollProgressBar";
import {
  Zap as Sparkles,
  ArrowRight,
  Check,
  Send,
  Zap,
  BarChart3,
  CreditCard,
  ShieldCheck,
  Layers,
  Globe,
  Cpu as Bot,
  ChevronDown,
  CheckCircle2,
  Calendar,
  Users,
  Folder,
  MessageSquare,
  Clock,
  Minus,
  Play,
  Shield
} from "lucide-react";

// Lightweight reusable spotlight handler (updates CSS vars without React re-renders)
function handleSpotlightMove(e) {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
  el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
}

export default function SaaSLandingPage() {
  const [openFaq, setOpenFaq] = useState(null);
  const heroRef = useRef(null);
  const heroSpotRef = useRef(null);

  const socialPlatforms = [
    { name: "Instagram", desc: "Share photos, reels, and stories with automated scheduling." },
    { name: "Facebook", desc: "Manage pages, post updates, and automate comment replies." },
    { name: "LinkedIn", desc: "Publish professional posts, articles, and corporate updates." },
    { name: "YouTube", desc: "Upload shorts and videos with automated metadata optimization." },
    { name: "X / Twitter", desc: "Post tweets, threads, and schedule updates seamlessly." },
    { name: "Threads", desc: "Engage your community with text and media updates." },
    { name: "Pinterest", desc: "Publish pins and manage visual boards for your brand." }
  ];

  const featuresList = [
    {
      num: "01",
      icon: <Send className="w-5 h-5 text-white" />,
      title: "Multi-Platform Publishing",
      desc: "Publish tailored content across Instagram, Facebook, X, LinkedIn, YouTube, and Threads simultaneously from one unified composer.",
      gradient: "bg-gradient-to-br from-blue-800 to-blue-600 shadow-blue-700/25",
      tag: "1-Click Sync",
      highlight: "Unified Composer & Preview"
    },
    {
      num: "02",
      icon: <Calendar className="w-5 h-5 text-white" />,
      title: "Social Media Calendar",
      desc: "Plan, schedule, and visually organize weeks of content with an intuitive drag-and-drop interactive visual calendar.",
      gradient: "bg-gradient-to-br from-sky-500 to-cyan-600 shadow-sky-500/25",
      tag: "Visual Planner",
      highlight: "Drag & Drop Reschedule"
    },
    {
      num: "03",
      icon: <Sparkles className="w-5 h-5 text-white" />,
      title: "AI Caption Assistant",
      desc: "Generate high-converting captions, hashtags, hooks, and content angles powered by Gemini, OpenAI, Claude, or your own BYOK key.",
      gradient: "bg-gradient-to-br from-blue-700 to-cyan-600 shadow-blue-700/25",
      tag: "BYOK + Managed",
      highlight: "Tone, Hashtags & Hooks"
    },
    {
      num: "04",
      icon: <Clock className="w-5 h-5 text-white" />,
      title: "Smart Post Scheduling",
      desc: "Automate delivery for peak engagement hours across different timezones to maximize reach and organic interactions.",
      gradient: "bg-gradient-to-br from-indigo-600 to-blue-700 shadow-indigo-600/25",
      tag: "Auto-Queue",
      highlight: "Timezone-Aware Queuing"
    },
    {
      num: "05",
      icon: <CheckCircle2 className="w-5 h-5 text-white" />,
      title: "Content Approval Flow",
      desc: "Multi-tier approval workflows to collaborate, review, comment, and sign off on posts before they go live.",
      gradient: "bg-gradient-to-br from-teal-600 to-cyan-600 shadow-teal-600/25",
      tag: "Team Review",
      highlight: "Audit Logs & Client Sign-Off"
    },
    {
      num: "06",
      icon: <BarChart3 className="w-5 h-5 text-white" />,
      title: "Analytics & Reporting",
      desc: "Gain deep insights into reach, engagement rates, follower growth, best-performing posts, and exportable client reports.",
      gradient: "bg-gradient-to-br from-blue-900 to-sky-700 shadow-blue-900/25",
      tag: "Live Stats",
      highlight: "Exportable Brand Reports"
    },
    {
      num: "07",
      icon: <Users className="w-5 h-5 text-white" />,
      title: "Team Collaboration",
      desc: "Invite colleagues, assign workspace permissions, and manage multiple client workspaces with granular RBAC security.",
      gradient: "bg-gradient-to-br from-slate-800 to-blue-800 shadow-slate-800/25",
      tag: "Multi-Member",
      highlight: "Granular Role Permissions"
    },
    {
      num: "08",
      icon: <Folder className="w-5 h-5 text-white" />,
      title: "Cloud Media Library",
      desc: "Store, organize, categorize, and reuse high-resolution photos, reels, and video assets in a secure central asset hub.",
      gradient: "bg-gradient-to-br from-sky-600 to-blue-700 shadow-sky-600/25",
      tag: "Asset Hub",
      highlight: "Fast Cloud Storage & Tags"
    },
    {
      num: "09",
      icon: <MessageSquare className="w-5 h-5 text-white" />,
      title: "Unified Social Inbox",
      desc: "Centralize comments, mentions, and direct messages across Facebook and Instagram in one inbox to reply faster.",
      gradient: "bg-gradient-to-br from-cyan-600 to-blue-700 shadow-cyan-600/25",
      tag: "Zero-Missed",
      highlight: "DMs & Comments Centralized"
    },
    {
      num: "10",
      icon: <Bot className="w-5 h-5 text-white" />,
      title: "Auto Reply Automation",
      desc: "Set intelligent trigger keywords to instantly respond to comments and DMs 24/7 within official platform messaging windows.",
      gradient: "bg-gradient-to-br from-blue-800 to-indigo-700 shadow-blue-800/25",
      tag: "24/7 Triggers",
      highlight: "Comment-to-DM Engine"
    },
    {
      num: "11",
      icon: <Layers className="w-5 h-5 text-white" />,
      title: "Meta Boost & Ads",
      desc: "Launch paused-first Meta boost campaigns, manage Google Ads, and sync lead forms directly inside your workspace.",
      gradient: "bg-gradient-to-br from-blue-700 to-sky-500 shadow-blue-700/25",
      tag: "Ads Ready",
      highlight: "1-Click Boost & Lead Sync"
    },
    {
      num: "12",
      icon: <Globe className="w-5 h-5 text-white" />,
      title: "Google Business Profile",
      desc: "Manage multi-location GBP details, publish local updates, draft AI review replies, and track local discovery performance.",
      gradient: "bg-gradient-to-br from-slate-700 to-slate-900 shadow-slate-900/25",
      tag: "Local SEO",
      highlight: "Reviews & Multi-Location"
    }
  ];

  const aiFeatures = [
    "AI Caption Generator", "Hashtag Generator", "Content Ideas", "Post Rewriter",
    "Tone Changer", "Shorten Content", "Expand Content", "CTA Generator",
    "BYOK API Keys", "Brand Memory"
  ];

  const comparisonCategories = [
    {
      category: "Publishing & Social Accounts",
      rows: [
        { name: "Connected Social Accounts", starter: "3 Accounts", growth: "6 Accounts", pro: "Unlimited Accounts" },
        { name: "Scheduled Posts / Month", starter: "50 / mo", growth: "Unlimited", pro: "Unlimited" },
        { name: "Visual Content Calendar", starter: "✓", growth: "✓", pro: "✓" },
        { name: "Multi-Channel Post Composer", starter: "✓", growth: "✓", pro: "✓" },
        { name: "Bulk Post Scheduling & Queues", starter: "—", growth: "✓", pro: "✓" }
      ]
    },
    {
      category: "AI & Content Safety Scanner",
      rows: [
        { name: "Gemini 2.5 AI Copyright & Strike Scanner", starter: "20 Scans / mo", growth: "200 Scans / mo", pro: "✓ UNLIMITED Scans" },
        { name: "Content ID & Platform Safe Harbor Shield", starter: "—", growth: "✓ Included", pro: "✓ Full Commercial Clearance" },
        { name: "AI Assistant & Content Generation", starter: "— (NO AI)", growth: "✓ Included", pro: "✓ Unlimited AI" },
        { name: "AI Assistant Credits", starter: "0 Credits", growth: "500 / mo", pro: "Unlimited" },
        { name: "AI Caption & Hashtag Generator", starter: "—", growth: "✓", pro: "✓" },
        { name: "Social Inbox (Comments & DMs)", starter: "—", growth: "✓", pro: "✓" },
        { name: "Auto-Reply Comment Bot Rules", starter: "—", growth: "—", pro: "✓" }
      ]
    },
    {
      category: "Analytics & Workspace Features",
      rows: [
        { name: "Performance Analytics & Insights", starter: "Basic", growth: "Advanced", pro: "Advanced + Custom Reports" },
        { name: "Team Workspaces Included", starter: "1 Workspace", growth: "3 Workspaces", pro: "Unlimited Workspaces" },
        { name: "Team Members & Permissions", starter: "1 User", growth: "3 Users", pro: "Unlimited Users" },
        { name: "Media Cloud Storage", starter: "2 GB", growth: "15 GB", pro: "100 GB" },
        { name: "White-Label Branding & API Access", starter: "—", growth: "—", pro: "✓ Full Access" }
      ]
    }
  ];

  const faqs = [
    { q: "Which social platforms are supported by Postflyr?", a: "Postflyr supports Instagram, Facebook, LinkedIn, YouTube, X / Twitter, Threads, and Pinterest with official OAuth integration, plus Google Business Profile and Meta/Google Ads." },
    { q: "Can I use my own OpenAI, Gemini, or Claude API key?", a: "Yes! Every workspace has a dedicated AI Providers (BYOK) page where your API keys are AES-256-GCM encrypted server-side. BYOK requests deduct zero Postflyr AI credits." },
    { q: "Can I schedule posts for future dates and times?", a: "Yes, you can schedule single posts, carousel posts, reels, shorts, and video content for any future date and time across all connected networks." },
    { q: "What is the difference between the ₹2,999, ₹4,999 and ₹7,999 plans?", a: "The Starter plan (₹2,999) includes 3 social accounts. The Growth plan (₹4,999) includes 6 accounts with full AI support and 500 credits. The Pro plan (₹7,999) gives you Unlimited accounts, Unlimited AI credits, and multi-workspace features." },
    { q: "Can multiple team members use one account?", a: "Yes! Growth and Pro Unlimited plans include multi-user collaboration with custom permissions, approval workflows, and granular RBAC role assignments." },
    { q: "How does Razorpay billing work in INR (₹)?", a: "All subscriptions are securely processed via Razorpay in Indian Rupees (INR ₹). We accept UPI (GPay, PhonePe, Paytm), Credit/Debit Cards, and Netbanking." },
    { q: "Can I cancel or change my plan anytime?", a: "Yes, you can upgrade, downgrade, or cancel your subscription at any time from your Account Settings with zero hidden cancellation fees." }
  ];

  // Hero mouse-tracking atmospheric light (zero React re-renders)
  const handleHeroMove = (e) => {
    const hero = heroRef.current;
    const spot = heroSpotRef.current;
    if (!hero || !spot) return;
    const rect = hero.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    spot.style.background = `radial-gradient(560px circle at ${x}px ${y}px, rgba(34, 211, 238, 0.16), rgba(56, 189, 248, 0.05) 38%, transparent 72%)`;
    spot.style.opacity = "1";
  };

  const handleHeroLeave = () => {
    if (heroSpotRef.current) heroSpotRef.current.style.opacity = "0";
  };

  // Scroll-reveal observer — triggers early so sections are always ready as you scroll
  useEffect(() => {
    const elements = document.querySelectorAll(".scroll-reveal");
    if (typeof IntersectionObserver === "undefined") {
      elements.forEach((el) => el.classList.add("pf-scroll-visible"));
      return;
    }
    elements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 120) {
        el.classList.add("pf-scroll-visible");
      } else {
        el.classList.add("pf-scroll-hidden");
      }
    });
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("pf-scroll-visible");
            entry.target.classList.remove("pf-scroll-hidden");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.01, rootMargin: "140px 0px 140px 0px" }
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-slate-900 font-sans antialiased selection:bg-cyan-400/30 selection:text-slate-950">
      <CustomCursor />
      <ScrollProgressBar />

      {/* Integrated Dark Glass Navbar overlaid directly inside the Hero */}
      <PublicNavbar variant="overlay-dark" />

      {/* ── HERO SECTION: Obsidian Glowing Planet-Horizon Arc ── */}
      <section
        id="top"
        ref={heroRef}
        data-surface="dark"
        onMouseMove={handleHeroMove}
        onMouseLeave={handleHeroLeave}
        className="relative overflow-hidden bg-[#05080d] text-white pt-24 pb-12 sm:pt-28 sm:pb-14 min-h-[100svh] max-h-[920px] flex flex-col items-center justify-center px-4 sm:px-6"
      >
        {/* Subtle Architectural Hairline Grid */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 pf-hero-grid opacity-70" />

        {/* Live Cursor-Tracking Atmospheric Cyan Spotlight */}
        <div
          ref={heroSpotRef}
          aria-hidden="true"
          style={{ opacity: 0, transition: "opacity 450ms ease" }}
          className="pointer-events-none absolute inset-0 z-[1]"
        />

        {/* Subtle Starlight Dust */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {[
            { top: "14%", left: "12%", size: 2, delay: "0s" },
            { top: "22%", left: "27%", size: 1.5, delay: "1.2s" },
            { top: "12%", left: "48%", size: 2, delay: "0.4s" },
            { top: "19%", left: "73%", size: 1.5, delay: "1.8s" },
            { top: "15%", left: "87%", size: 2, delay: "0.9s" },
            { top: "30%", left: "8%", size: 1.5, delay: "2.1s" },
            { top: "28%", left: "92%", size: 1.5, delay: "0.6s" }
          ].map((s, idx) => (
            <span
              key={idx}
              style={{
                top: s.top,
                left: s.left,
                width: `${s.size}px`,
                height: `${s.size}px`,
                animation: `pfStarTwinkle 4.5s ease-in-out ${s.delay} infinite`
              }}
              className="absolute rounded-full bg-cyan-100/80"
            />
          ))}
        </div>

        {/* Wide Volumetric Cyan-Teal Planet Horizon Arc */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[26%] sm:top-[24%] w-[210%] sm:w-[175%] lg:w-[160%] max-w-[2600px] h-[1100px] sm:h-[1350px] rounded-[100%] pf-arc-glow"
          style={{
            background:
              "radial-gradient(50% 34% at 50% 0%, rgba(103, 232, 249, 0.34) 0%, rgba(14, 165, 233, 0.24) 18%, rgba(8, 51, 68, 0.42) 38%, rgba(5, 8, 13, 0.96) 62%, #05080d 100%)",
            boxShadow:
              "inset 0 1.5px 2px rgba(240, 249, 255, 0.92), inset 0 12px 48px rgba(56, 189, 248, 0.38), 0 -18px 90px rgba(34, 211, 238, 0.34), 0 -2px 26px rgba(186, 230, 253, 0.5)"
          }}
        />

        {/* Deep Zenith Halo Bloom behind the Rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[16%] -translate-x-1/2 w-[560px] sm:w-[780px] h-[220px] rounded-full blur-[80px]"
          style={{ background: "radial-gradient(circle, rgba(34,211,238,0.28) 0%, rgba(14,165,233,0.12) 48%, transparent 78%)" }}
        />

        {/* Bottom Vignette Feather */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#05080d] via-[#05080d]/85 to-transparent"
        />

        {/* Centered Hero Content */}
        <div className="relative z-10 max-w-4xl mx-auto text-center">
          {/* Eyebrow Glass Pill */}
          <div className="pf-hero-reveal pf-delay-1 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-400/[0.07] px-3.5 py-1.5 backdrop-blur-md mb-7">
            <span className="relative flex h-2 w-2">
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.85)]" />
            </span>
            <span className="text-[11px] font-semibold tracking-[0.06em] uppercase text-cyan-100/90">
              AI-Powered Social &amp; Ads Command Center
            </span>
          </div>

          {/* Crisp Display Headline */}
          <h1 className="pf-hero-reveal pf-delay-2 text-[2.5rem] sm:text-6xl lg:text-[68px] font-bold tracking-[-0.035em] leading-[1.06] text-white">
            Turn Every Post Into a
            <span className="block mt-1 bg-gradient-to-r from-white via-cyan-300 to-sky-400 bg-clip-text text-transparent">
              Growth Opportunity
            </span>
          </h1>

          {/* Balanced Two-Line Subtitle */}
          <p className="pf-hero-reveal pf-delay-3 mt-6 text-[15px] sm:text-[17px] text-slate-300/80 font-normal leading-[1.65] max-w-[560px] mx-auto text-balance">
            Publish across 7+ networks, automate DMs &amp; comments, bring your own AI keys, and boost Meta ads from one unified workspace.
          </p>

          {/* Dual Balanced CTAs */}
          <div className="pf-hero-reveal pf-delay-4 mt-9 flex flex-col sm:flex-row items-center justify-center gap-3.5">
            <Link
              href="/login"
              className="pf-btn-sheen pf-magnetic group w-full sm:w-auto px-7 py-3.5 rounded-full bg-gradient-to-b from-cyan-300 to-sky-500 text-slate-950 font-semibold text-sm transition-all duration-200 inline-flex items-center justify-center gap-2 no-underline border-t border-white/60 shadow-[0_0_32px_rgba(34,211,238,0.42),0_10px_28px_rgba(2,132,199,0.28)] hover:shadow-[0_0_44px_rgba(56,189,248,0.62)] hover:-translate-y-0.5"
            >
              Get Started Free
              <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
            <a
              href="#showcase"
              className="pf-magnetic w-full sm:w-auto px-6 py-3.5 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] hover:border-white/[0.26] backdrop-blur-md text-slate-100 font-medium text-sm transition-all duration-200 inline-flex items-center justify-center gap-2 no-underline"
            >
              <Play className="w-3.5 h-3.5 fill-cyan-300 text-cyan-300" />
              Explore Platform
            </a>
          </div>
        </div>

        {/* Minimalist Official Channels Rail */}
        <div className="pf-hero-reveal pf-delay-5 relative z-10 mt-10 sm:mt-12 w-full max-w-4xl mx-auto text-center">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-slate-400/75 mb-4">
            Official APIs across 7 networks
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
            {socialPlatforms.map((p) => (
              <span
                key={p.name}
                className="flex items-center gap-2 bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-md px-3.5 py-2 rounded-full border border-white/[0.08] hover:border-cyan-300/35 text-xs font-medium text-slate-200/90 transition-all duration-200 hover:-translate-y-0.5 cursor-default"
              >
                <PlatformIcon platform={p.name} className="w-4 h-4 shrink-0" />
                {p.name}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ── EDITORIAL BENTO FEATURE SHOWCASE ── */}
      <section id="showcase" className="scroll-reveal bg-[#f5f7fa] px-4 sm:px-6 pt-20 pb-16 sm:pt-28 sm:pb-24 relative">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-14 space-y-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">
              Unified Creative Suite
            </span>
            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.03em] text-slate-950 leading-[1.12]">
              Built for speed, clarity, and scale
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left 8 Columns: Wide Top Card + 2 Bottom Cards */}
            <div className="lg:col-span-8 flex flex-col gap-5">
              {/* Wide Card: Post & Campaign Studio */}
              <div
                onMouseMove={handleSpotlightMove}
                className="pf-spotlight-card group rounded-[28px] bg-gradient-to-br from-[#eef5fc] via-[#f4f8fd] to-[#e1eefb] px-7 py-8 sm:px-10 sm:py-10 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center overflow-hidden border border-slate-200/80 shadow-[0_12px_36px_-22px_rgba(15,23,42,0.18)] hover:shadow-[0_24px_54px_-24px_rgba(2,132,199,0.28)] transition-all duration-300"
              >
                <div className="sm:col-span-6 space-y-4 text-left relative z-10">
                  <h3 className="text-2xl sm:text-[32px] font-bold text-slate-950 tracking-[-0.03em] leading-tight">
                    Post &amp; Campaign Studio
                  </h3>
                  <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed max-w-sm">
                    Create, schedule, and boost posts across 7+ networks with AI captions and copyright safety checks.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    <Link
                      href="/login"
                      className="pf-btn-sheen inline-flex items-center gap-1.5 rounded-full bg-slate-950 hover:bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white no-underline transition-colors shadow-sm"
                    >
                      Get it now <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href="/features"
                      className="inline-flex items-center rounded-full bg-white hover:bg-slate-50 px-5 py-2.5 text-xs font-semibold text-slate-800 border border-slate-200/90 no-underline transition-colors"
                    >
                      Learn more
                    </Link>
                  </div>
                </div>
                <div className="sm:col-span-6 flex justify-center sm:justify-end mix-blend-multiply">
                  <img
                    src="/images/features-studio-3d.jpg"
                    alt="Postflyr Campaign Studio"
                    style={{
                      maskImage: "radial-gradient(ellipse 76% 78% at 50% 50%, black 60%, transparent 100%)",
                      WebkitMaskImage: "radial-gradient(ellipse 76% 78% at 50% 50%, black 60%, transparent 100%)"
                    }}
                    className="w-full max-w-[300px] sm:max-w-[320px] h-auto object-contain brightness-[1.04] contrast-[1.05] transition-transform duration-500 ease-out group-hover:scale-[1.04] pf-float-slow"
                  />
                </div>
              </div>

              {/* Bottom 2 Cards Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 flex-1">
                {/* Bottom Left: Automation Workflows */}
                <div
                  onMouseMove={handleSpotlightMove}
                  className="pf-spotlight-card group rounded-[28px] bg-white p-7 border border-slate-200/80 shadow-[0_12px_36px_-22px_rgba(15,23,42,0.16)] hover:shadow-[0_24px_54px_-24px_rgba(2,132,199,0.22)] flex flex-col justify-between gap-4 text-left overflow-hidden transition-all duration-300"
                >
                  <div className="space-y-2 relative z-10">
                    <h3 className="text-2xl font-bold text-slate-950 tracking-[-0.025em]">Workflows</h3>
                    <p className="text-sm text-slate-600 leading-relaxed max-w-xs">
                      Automate DMs, comment replies, and multi-channel publishing schedules in seconds.
                    </p>
                  </div>
                  <div className="flex items-center justify-center pt-1 mix-blend-multiply">
                    <img
                      src="/images/channels-connect-3d.jpg"
                      alt="Automation Workflows"
                      className="w-full max-w-[270px] h-40 object-contain brightness-[1.04] contrast-[1.07] transition-transform duration-500 ease-out group-hover:scale-105"
                    />
                  </div>
                </div>

                {/* Bottom Right: Tracking & Analytics */}
                <div
                  onMouseMove={handleSpotlightMove}
                  className="pf-spotlight-card group rounded-[28px] bg-gradient-to-br from-[#0284c7] via-[#1d4ed8] to-[#0b132b] p-7 shadow-[0_18px_42px_-20px_rgba(29,78,216,0.5)] flex flex-col justify-between gap-5 text-left overflow-hidden relative transition-all duration-300"
                >
                  {/* Subtle internal luminous glow */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-12 -right-12 w-48 h-48 rounded-full bg-cyan-300/25 blur-3xl"
                  />
                  <div className="space-y-2 relative z-10">
                    <h3 className="text-2xl font-bold text-white tracking-[-0.025em]">Tracking</h3>
                    <p className="text-sm text-sky-100/85 leading-relaxed">
                      Monitor live reach, impressions, ad spend, and engagement from one unified view.
                    </p>
                  </div>
                  <div className="relative z-10 rounded-2xl bg-white p-4 shadow-[0_24px_48px_-12px_rgba(5,8,13,0.45)] border border-white/70 -rotate-2 translate-y-2 transition-transform duration-500 ease-out group-hover:rotate-0 group-hover:translate-y-0">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-2.5">
                      <span className="uppercase tracking-wider">Live Analytics</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-700 font-bold">
                        +32% MoM
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mb-3">
                      <div>
                        <p className="text-sm font-bold text-slate-950 tabular-nums">78.2K</p>
                        <p className="text-[10px] text-slate-500">Reach</p>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-950 tabular-nums">4,397</p>
                        <p className="text-[10px] text-slate-500">Clicks</p>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-blue-700 tabular-nums">98.2%</p>
                        <p className="text-[10px] text-slate-500">Delivered</p>
                      </div>
                    </div>
                    <div className="flex items-end gap-1.5 h-10">
                      {[32, 48, 40, 62, 54, 78, 70, 95].map((h, i) => (
                        <div key={i} className="flex-1 bg-slate-100 rounded-t-sm h-full flex items-end overflow-hidden">
                          <div
                            style={{ height: `${h}%` }}
                            className="w-full bg-gradient-to-t from-blue-700 to-cyan-400 rounded-t-sm transition-all duration-500"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 4 Columns: Tall Collaboration Card with Misty Horizon Photo */}
            <div
              onMouseMove={handleSpotlightMove}
              className="pf-spotlight-card group lg:col-span-4 rounded-[28px] bg-white border border-slate-200/80 shadow-[0_12px_36px_-22px_rgba(15,23,42,0.16)] hover:shadow-[0_24px_54px_-24px_rgba(2,132,199,0.22)] overflow-hidden flex flex-col justify-between text-left relative min-h-[460px] transition-all duration-300"
            >
              {/* Background editorial image fading seamlessly into white at top */}
              <img
                src="/images/bento-collab-horizon.jpg"
                alt="Calm alpine horizon representing seamless team collaboration"
                className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[82%] object-cover object-bottom transition-transform duration-700 ease-out group-hover:scale-[1.04]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white via-white/95 via-38% to-transparent"
              />

              <div className="relative z-10 p-7 sm:p-8 space-y-3.5">
                <h3 className="text-2xl sm:text-[28px] font-bold text-slate-950 tracking-[-0.025em]">
                  Collaboration
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Invite your team, assign inbox replies, approve drafts, and isolate client workspaces with RBAC.
                </p>
                <div className="flex items-center -space-x-2.5 pt-2">
                  {[
                    { initials: "SA", bg: "bg-slate-900" },
                    { initials: "AK", bg: "bg-blue-700" },
                    { initials: "PR", bg: "bg-sky-600" },
                    { initials: "NK", bg: "bg-indigo-600" },
                    { initials: "RM", bg: "bg-cyan-700" }
                  ].map((m) => (
                    <span
                      key={m.initials}
                      className={`w-10 h-10 rounded-full ${m.bg} text-white text-xs font-bold flex items-center justify-center ring-2 ring-white shadow-sm transition-transform duration-200 hover:-translate-y-1`}
                    >
                      {m.initials}
                    </span>
                  ))}
                </div>
              </div>

              <div className="relative z-10 p-6">
                <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-white px-4 py-3.5 shadow-[0_12px_28px_-10px_rgba(15,23,42,0.28)]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-950">Multi-Tenant Ready</p>
                    <Shield className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-700 mt-0.5">
                    Role-based approvals &amp; encrypted isolated workspaces
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Sleek Product Preview ── */}
      <section id="preview" className="scroll-reveal px-4 sm:px-6 pb-20 max-w-5xl mx-auto">
        <div
          onMouseMove={handleSpotlightMove}
          className="pf-spotlight-card bg-white rounded-3xl border border-slate-200/80 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.18)] p-5 sm:p-7 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />
              <span className="text-xs font-mono text-slate-500 ml-2">postflyr.kisandigital.org / dashboard</span>
            </div>
            <span className="text-[11px] font-semibold px-3 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200/80 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" /> Sample Workspace Metrics
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Total Followers", value: "128,450", badge: "+18.4%", tone: "text-blue-700" },
              { label: "Total Reach", value: "1.8M", badge: "+10.2%", tone: "text-sky-700" },
              { label: "Engagement Rate", value: "7.8%", badge: "+1.4%", tone: "text-cyan-700" },
              { label: "Scheduled Posts", value: "14", badge: "Next in 2h", tone: "text-slate-600" }
            ].map((k) => (
              <div
                key={k.label}
                className="bg-slate-50/80 hover:bg-white p-4 rounded-2xl border border-slate-200/80 hover:border-sky-300/80 transition-all duration-200"
              >
                <span className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wider">{k.label}</span>
                <div className="text-2xl font-bold text-slate-950 mt-1 tabular-nums">{k.value}</div>
                <span className={`text-[11px] font-semibold mt-1 inline-block ${k.tone}`}>{k.badge}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 12 Feature Grid Section ── */}
      <section id="features" className="scroll-reveal py-24 sm:py-28 px-4 sm:px-6 lg:px-8 bg-white border-t border-slate-200/70 relative overflow-hidden">
        <div className="max-w-7xl mx-auto space-y-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200/80">
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              <span className="text-[11px] font-bold text-blue-700 tracking-[0.12em] uppercase">Powerful All-In-One Engine</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-slate-950 tracking-[-0.03em] leading-[1.1]">
              Everything Needed to Manage{" "}
              <span className="bg-gradient-to-r from-blue-800 via-blue-600 to-cyan-600 bg-clip-text text-transparent">
                Social Media
              </span>
            </h2>
            <p className="text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
              Designed for creators, marketing teams, high-growth brands, and digital agencies to scale multi-channel presence effortlessly.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {featuresList.map((f, i) => (
              <div
                key={i}
                onMouseMove={handleSpotlightMove}
                className="pf-spotlight-card group relative bg-[#f9fafc] hover:bg-white rounded-2xl p-6 sm:p-7 border border-slate-200/80 hover:border-sky-300/70 shadow-xs hover:shadow-[0_18px_40px_-22px_rgba(2,132,199,0.28)] hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between overflow-hidden"
              >
                <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-blue-700 via-sky-500 to-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

                <div>
                  <div className="flex items-center justify-between gap-4 mb-5">
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${f.gradient} shadow-md transition-transform duration-300 group-hover:scale-105`}>
                      {f.icon}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white text-slate-600 group-hover:bg-sky-50 group-hover:text-sky-800 transition-colors border border-slate-200/80 group-hover:border-sky-200">
                        {f.tag}
                      </span>
                      <span className="text-xs font-bold font-mono text-slate-300 group-hover:text-blue-700 transition-colors">
                        {f.num}
                      </span>
                    </div>
                  </div>

                  <h3 className="text-lg font-bold text-slate-950 group-hover:text-blue-700 transition-colors mb-2">
                    {f.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{f.desc}</p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-200/60 flex items-center justify-between text-xs font-semibold text-slate-500 group-hover:text-blue-700 transition-colors">
                  <span>{f.highlight}</span>
                  <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Social Channels Section ── */}
      <section id="channels" className="scroll-reveal py-20 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold tracking-[-0.025em] text-slate-950">Connect All Your Social Channels</h2>
          <p className="text-sm text-slate-600 mt-2">Manage and publish content across 7 major social networks seamlessly.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {socialPlatforms.map((p, i) => (
            <div
              key={i}
              onMouseMove={handleSpotlightMove}
              className="pf-spotlight-card group bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between space-y-4 hover:border-sky-300/80 hover:shadow-[0_14px_32px_-20px_rgba(29,78,216,0.28)] hover:-translate-y-0.5 transition-all duration-300"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <PlatformIcon platform={p.name} className="w-8 h-8 shrink-0" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-950">{p.name}</h4>
                    <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/70">
                      Official OAuth
                    </span>
                  </div>
                </div>
                <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">{p.desc}</p>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50 group-hover:bg-blue-700 group-hover:text-white group-hover:border-blue-700 text-slate-900 font-semibold text-xs text-center no-underline transition-all"
              >
                Connect Channel
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* ── AI Tools & Automation Showcase Section ── */}
      <section id="ai-tools" className="scroll-reveal py-20 px-4 sm:px-6 bg-white border-t border-slate-200/70">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-[11px] font-bold text-blue-700 uppercase tracking-[0.12em]">
              <Zap className="w-3.5 h-3.5 text-blue-700" /> AI &amp; BYOK Automation
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold text-slate-950 tracking-[-0.03em]">
              Create Better Content, Faster
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
              Generate high-converting captions, hashtags, and safety scans directly inside your publishing workflow — with Postflyr Managed Gemini or your own encrypted API keys.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5 pt-2">
              {aiFeatures.map((tool, i) => (
                <div
                  key={i}
                  className="bg-[#f7f9fc] p-3 rounded-xl border border-slate-200/80 font-semibold text-xs text-slate-800 flex items-center gap-2 hover:border-blue-300 hover:bg-blue-50/50 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span className="truncate">{tool}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#eef5fc] to-[#f8fafc] border border-slate-200/80 p-6 sm:p-8 shadow-sm">
              <img
                src="/images/automation-workflow-3d.jpg"
                alt="Automated Multi-Channel Publishing Workflow"
                className="w-full h-auto max-h-[340px] object-contain mx-auto mix-blend-multiply brightness-[1.03] contrast-[1.04]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── 4-Step Workflow Section ── */}
      <section className="scroll-reveal py-20 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold tracking-[-0.025em] text-slate-950">Simple 4-Step Content Workflow</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-5">
          {[
            { step: "01", title: "Connect Accounts", desc: "Link your official social channels with secure OAuth." },
            { step: "02", title: "Create Content", desc: "Write posts, add media, and optimize with AI or BYOK." },
            { step: "03", title: "Schedule & Boost", desc: "Pick dates, publish everywhere, or boost via Meta Ads." },
            { step: "04", title: "Analyze Results", desc: "Track performance, reach, and audience growth." }
          ].map((w, i) => (
            <div
              key={i}
              onMouseMove={handleSpotlightMove}
              className="pf-spotlight-card bg-white rounded-2xl border border-slate-200/80 p-6 text-center space-y-2.5 hover:border-sky-300 transition-all duration-300"
            >
              <span className="text-2xl font-black bg-gradient-to-r from-blue-800 to-cyan-500 bg-clip-text text-transparent">
                {w.step}
              </span>
              <h4 className="text-sm font-bold text-slate-950">{w.title}</h4>
              <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">{w.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── CLIENT STORIES & TESTIMONIALS SLIDER ── */}
      <div id="reviews">
        <ClientReviewsSlider />
      </div>

      {/* ── PRICING SECTION ── */}
      <section id="pricing" className="scroll-reveal py-24 px-4 sm:px-6 bg-white border-t border-slate-200/70 relative">
        <div className="max-w-6xl mx-auto space-y-14">
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 text-[11px] font-bold uppercase tracking-[0.12em]">
              <Layers className="w-3.5 h-3.5 text-blue-700" /> Transparent India SaaS Pricing • Razorpay INR (₹)
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold text-slate-950 tracking-[-0.03em]">
              Simple Paid Pricing Plans
            </h2>
            <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
              Choose the right tier for your accounts and automation needs. Upgrade, downgrade, or cancel anytime.
            </p>
          </div>

          <TechminePricingBlock />

          <div className="bg-[#f5f7fa] rounded-2xl border border-slate-200/80 p-6 grid grid-cols-2 md:grid-cols-4 gap-4 text-center max-w-5xl mx-auto">
            <div className="space-y-1">
              <ShieldCheck className="w-6 h-6 text-blue-700 mx-auto" />
              <h4 className="text-xs font-bold text-slate-950">5-Day Free Trial</h4>
              <p className="text-[11px] text-slate-500">No credit card required to start.</p>
            </div>
            <div className="space-y-1">
              <Zap className="w-6 h-6 text-blue-700 mx-auto" />
              <h4 className="text-xs font-bold text-slate-950">Instant Activation</h4>
              <p className="text-[11px] text-slate-500">Connect 3 to Unlimited accounts.</p>
            </div>
            <div className="space-y-1">
              <CreditCard className="w-6 h-6 text-blue-700 mx-auto" />
              <h4 className="text-xs font-bold text-slate-950">Razorpay Secure</h4>
              <p className="text-[11px] text-slate-500">UPI, Cards &amp; Netbanking in ₹.</p>
            </div>
            <div className="space-y-1">
              <CheckCircle2 className="w-6 h-6 text-blue-700 mx-auto" />
              <h4 className="text-xs font-bold text-slate-950">Cancel Anytime</h4>
              <p className="text-[11px] text-slate-500">No contracts or hidden fees.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── COMPARISON MATRIX TABLE ── */}
      <section className="scroll-reveal py-20 px-4 sm:px-6 max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-[11px] font-bold text-blue-700 uppercase tracking-[0.12em]">Detailed Matrix</span>
          <h2 className="text-3xl font-bold tracking-[-0.025em] text-slate-950 mt-1">Compare Plan Features</h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Full side-by-side feature comparison of Starter (₹2,999), Growth (₹4,999) and Pro (₹7,999).
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200/80">
                  <th className="p-4 w-2/5">Feature Overview</th>
                  <th className="p-4 text-center">Starter (₹2,999/mo)</th>
                  <th className="p-4 text-center bg-blue-50/80 text-blue-950 font-extrabold">Growth (₹4,999/mo) ★</th>
                  <th className="p-4 text-center">Pro Unlimited (₹7,999/mo)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                {comparisonCategories.map((cat, catIdx) => (
                  <Fragment key={`cat-frag-${catIdx}`}>
                    <tr className="bg-slate-100/70 text-slate-900 font-bold">
                      <td colSpan={4} className="px-4 py-2.5 text-[11px] uppercase tracking-wider text-blue-800 bg-blue-50/60">
                        {cat.category}
                      </td>
                    </tr>
                    {cat.rows.map((r, rIdx) => (
                      <tr key={`row-${catIdx}-${rIdx}`} className="hover:bg-slate-50/60 transition-colors">
                        <td className="p-4 font-semibold text-slate-900">{r.name}</td>
                        <td className="p-4 text-center font-semibold text-slate-700">
                          {r.starter === "✓" ? <Check className="w-4 h-4 text-blue-700 mx-auto" /> : r.starter === "—" || r.starter === "— (NO AI)" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.starter}
                        </td>
                        <td className="p-4 text-center font-bold text-blue-950 bg-blue-50/25">
                          {r.growth === "✓" || r.growth === "✓ Included" ? <Check className="w-4 h-4 text-blue-700 mx-auto" /> : r.growth === "—" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.growth}
                        </td>
                        <td className="p-4 text-center font-semibold text-slate-700">
                          {r.pro === "✓" || r.pro === "✓ Unlimited AI" ? <Check className="w-4 h-4 text-blue-700 mx-auto" /> : r.pro === "—" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.pro}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ── FAQ Section ── */}
      <section id="faq" className="scroll-reveal py-20 px-4 sm:px-6 max-w-4xl mx-auto border-t border-slate-200/70">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-[11px] font-bold text-blue-700 uppercase tracking-[0.12em]">Got Questions?</span>
          <h2 className="text-3xl font-bold tracking-[-0.025em] text-slate-950 mt-1">Frequently Asked Questions</h2>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, index) => (
            <div key={index} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden transition-all hover:border-sky-300/70">
              <button
                onClick={() => setOpenFaq(openFaq === index ? null : index)}
                className="w-full p-5 text-left flex items-center justify-between font-semibold text-sm text-slate-950 focus:outline-none cursor-pointer"
              >
                <span className="pr-4">{faq.q}</span>
                <ChevronDown className={`w-4 h-4 text-blue-700 shrink-0 transition-transform duration-200 ${openFaq === index ? "rotate-180" : ""}`} />
              </button>
              {openFaq === index && (
                <div className="px-5 pb-5 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3 bg-slate-50/50">
                  {faq.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ── DARK HORIZON-ARC FINAL CTA (Bookends the Hero) ── */}
      <section
        data-surface="dark"
        className="relative overflow-hidden bg-[#070a0f] text-white pt-28 pb-24 px-4 sm:px-6 text-center"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[16%] w-[195%] max-w-[2400px] h-[900px] rounded-[100%] pf-arc-glow"
          style={{
            background:
              "radial-gradient(50% 38% at 50% 0%, rgba(56, 189, 248, 0.28) 0%, rgba(8, 51, 68, 0.36) 28%, rgba(7, 10, 15, 0.96) 62%, #070a0f 100%)",
            boxShadow:
              "inset 0 1.5px 2px rgba(240, 249, 255, 0.85), inset 0 12px 44px rgba(56, 189, 248, 0.32), 0 -16px 80px rgba(34, 211, 238, 0.28)"
          }}
        />
        <div className="relative z-10 max-w-3xl mx-auto space-y-6">
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.1] text-white">
            Ready to Scale Your
            <span className="block mt-1 bg-gradient-to-r from-cyan-300 to-sky-400 bg-clip-text text-transparent">
              Social Growth?
            </span>
          </h2>
          <p className="text-sm sm:text-base text-slate-300/80 max-w-lg mx-auto leading-relaxed">
            Explore our scheduling studio, BYOK AI assistant, unified inbox, and Meta boost engine in one secure workspace.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/login"
              className="pf-btn-sheen pf-magnetic px-7 py-3 rounded-full bg-gradient-to-b from-cyan-300 to-sky-500 text-slate-950 font-semibold text-sm no-underline transition-all shadow-[0_0_28px_rgba(34,211,238,0.42)] hover:-translate-y-0.5 inline-flex items-center gap-2"
            >
              Get Started Free <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/pricing"
              className="px-6 py-3 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-slate-100 font-medium text-sm no-underline transition-all inline-flex items-center gap-2"
            >
              View Pricing
            </Link>
          </div>
        </div>
      </section>

      <PublicFooter variant="dark" />
    </div>
  );
}
