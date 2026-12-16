"use client";

import React, { useState, useEffect, Fragment } from "react";
import { useRouter } from "next/navigation";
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
  MessageCircle, 
  BarChart3, 
  CreditCard, 
  ShieldCheck, 
  Layers, 
  Globe, 
  Cpu as Bot,
  Play,
  ChevronDown,
  CheckCircle2,
  Calendar,
  Users,
  Folder,
  MessageSquare,
  FileText,
  UserCheck,
  Building,
  Briefcase,
  HelpCircle,
  TrendingUp,
  Heart,
  Eye,
  Clock,
  Mail,
  Shield,
  Star,
  Lock,
  ArrowUpRight,
  Minus,
  Menu,
  X
} from "lucide-react";

export default function SaaSLandingPage() {
  const [yearly, setYearly] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);
  const [emailInput, setEmailInput] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const userStr = localStorage.getItem("socialflow_user") || localStorage.getItem("yt_user");
    if (userStr) {
      setIsLoggedIn(true);
    }
  }, []);

  const socialPlatforms = [
    { name: "Instagram", desc: "Share photos, reels, and stories with automated scheduling.", color: "bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF]" },
    { name: "Facebook", desc: "Manage pages, post updates, and automate comment replies.", color: "bg-[#1877F2]" },
    { name: "LinkedIn", desc: "Publish professional posts, articles, and corporate updates.", color: "bg-[#0A66C2]" },
    { name: "YouTube", desc: "Upload shorts and videos with automated metadata optimization.", color: "bg-[#FF0000]" },
    { name: "X / Twitter", desc: "Post tweets, threads, and schedule updates seamlessly.", color: "bg-slate-900" },
    { name: "Threads", desc: "Engage your community with text and media updates.", color: "bg-black" },
    { name: "Pinterest", desc: "Publish pins and manage visual boards for your brand.", color: "bg-[#E60023]" }
  ];

  const featuresList = [
    { 
      num: "01",
      icon: <Send className="w-6 h-6 text-white" />, 
      title: "Multi-Platform Publishing", 
      desc: "Publish tailored content across Instagram, Facebook, X, LinkedIn, YouTube, TikTok, and Threads simultaneously from one unified composer.",
      gradient: "bg-gradient-to-br from-indigo-500 to-blue-600 shadow-indigo-500/25",
      tag: "1-Click Sync",
      highlight: "Unified Composer & Preview"
    },
    { 
      num: "02",
      icon: <Calendar className="w-6 h-6 text-white" />, 
      title: "Social Media Calendar", 
      desc: "Plan, schedule, and visually organize weeks of content with an intuitive drag-and-drop interactive visual calendar.",
      gradient: "bg-gradient-to-br from-blue-500 to-cyan-600 shadow-blue-500/25",
      tag: "Visual Planner",
      highlight: "Drag & Drop Reschedule"
    },
    { 
      num: "03",
      icon: <Sparkles className="w-6 h-6 text-white" />, 
      title: "AI Caption Assistant", 
      desc: "Generate viral captions, trending hashtags, content angles, and catchy hooks in seconds powered by Gemini AI.",
      gradient: "bg-gradient-to-br from-purple-500 to-indigo-600 shadow-purple-500/25",
      tag: "Gemini AI",
      highlight: "Tone, Hashtags & Hooks"
    },
    { 
      num: "04",
      icon: <Clock className="w-6 h-6 text-white" />, 
      title: "Smart Post Scheduling", 
      desc: "Automate delivery for peak engagement hours across different timezones to maximize reach and organic interactions.",
      gradient: "bg-gradient-to-br from-amber-500 to-orange-600 shadow-amber-500/25",
      tag: "Auto-Queue",
      highlight: "Timezone-Aware Queuing"
    },
    { 
      num: "05",
      icon: <CheckCircle2 className="w-6 h-6 text-white" />, 
      title: "Content Approval Flow", 
      desc: "Multi-tier approval workflows to collaborate, review, comment, and sign off on posts before they go live.",
      gradient: "bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/25",
      tag: "Team Review",
      highlight: "Audit Logs & Client Sign-Off"
    },
    { 
      num: "06",
      icon: <BarChart3 className="w-6 h-6 text-white" />, 
      title: "Analytics & Reporting", 
      desc: "Gain deep insights into reach, engagement rates, follower growth, best-performing posts, and generate white-label PDF reports.",
      gradient: "bg-gradient-to-br from-rose-500 to-pink-600 shadow-rose-500/25",
      tag: "Live Stats",
      highlight: "Exportable Brand Reports"
    },
    { 
      num: "07",
      icon: <Users className="w-6 h-6 text-white" />, 
      title: "Team Collaboration", 
      desc: "Invite colleagues, assign workspace permissions, and manage multiple client workspaces with granular role security.",
      gradient: "bg-gradient-to-br from-violet-600 to-purple-600 shadow-violet-500/25",
      tag: "Multi-Member",
      highlight: "Granular Role Permissions"
    },
    { 
      num: "08",
      icon: <Folder className="w-6 h-6 text-white" />, 
      title: "Cloud Media Library", 
      desc: "Store, organize, categorize, and reuse high-resolution photos, reels, and video assets in a secure central asset hub.",
      gradient: "bg-gradient-to-br from-sky-500 to-blue-600 shadow-sky-500/25",
      tag: "Asset Hub",
      highlight: "Fast Cloud Storage & Tags"
    },
    { 
      num: "09",
      icon: <MessageSquare className="w-6 h-6 text-white" />, 
      title: "Unified Social Inbox", 
      desc: "Centralize comments, mentions, and direct messages across all networks in one inbox to reply faster than ever.",
      gradient: "bg-gradient-to-br from-cyan-600 to-teal-600 shadow-cyan-500/25",
      tag: "Zero-Missed",
      highlight: "DMs & Comments Centralized"
    },
    { 
      num: "10",
      icon: <Bot className="w-6 h-6 text-white" />, 
      title: "Auto Reply Automation", 
      desc: "Set intelligent trigger keywords to instantly respond to comments and DMs 24/7 to boost algorithmic reach.",
      gradient: "bg-gradient-to-br from-indigo-600 to-violet-700 shadow-indigo-500/25",
      tag: "24/7 Triggers",
      highlight: "Comment-to-DM Sales Engine"
    },
    { 
      num: "11",
      icon: <Layers className="w-6 h-6 text-white" />, 
      title: "Campaign Management", 
      desc: "Bundle multi-platform posts into thematic marketing campaigns and evaluate aggregated ROI and performance.",
      gradient: "bg-gradient-to-br from-fuchsia-500 to-pink-600 shadow-fuchsia-500/25",
      tag: "Campaigns",
      highlight: "Thematic ROI Tracking"
    },
    { 
      num: "12",
      icon: <Globe className="w-6 h-6 text-white" />, 
      title: "White Label Agency", 
      desc: "Give your clients a custom-branded portal with your own logo, custom domain, and company styling.",
      gradient: "bg-gradient-to-br from-slate-700 to-slate-900 shadow-slate-900/25",
      tag: "Agency White-Label",
      highlight: "Custom Domain & Branding"
    }
  ];

  const aiFeatures = [
    "AI Caption Generator", "Hashtag Generator", "Content Ideas", "Post Rewriter",
    "Tone Changer", "Shorten Content", "Expand Content", "CTA Generator",
    "Content Repurposing", "Post Suggestions"
  ];

  // ── EXACT 3 USER-SPECIFIED PRICING PLANS ──
  const pricingPlans = [
    {
      id: "starter",
      name: "STARTER",
      tagline: "For solopreneurs & small creators starting out",
      badge: "ENTRY PLAN",
      monthlyPrice: 2999,
      yearlyPrice: 2849,
      accentBg: "bg-slate-50",
      border: "border border-slate-200/90 shadow-2xs hover:shadow-md transition-all",
      btnBg: "bg-slate-900 hover:bg-slate-800 text-white",
      features: [
        "3 Connected Social Accounts",
        "🛡️ 20 AI Copyright & Safe Harbor Scans / mo",
        "❌ NO Full AI Assistant / Caption Bot",
        "50 Scheduled Posts / month",
        "Visual Content Calendar",
        "Multi-Platform Composer",
        "Basic Reach & Engagement Stats",
        "2 GB Cloud Media Library",
        "Standard Email Support"
      ]
    },
    {
      id: "growth",
      name: "GROWTH",
      tagline: "For growing brands, creators & active teams",
      badge: "★ MOST POPULAR",
      popular: true,
      monthlyPrice: 4999,
      yearlyPrice: 4749,
      accentBg: "bg-gradient-to-b from-emerald-50/60 to-white",
      border: "border-2 border-emerald-600 shadow-xl shadow-emerald-600/10 hover:shadow-2xl hover:shadow-emerald-600/15 transition-all relative",
      btnBg: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/25",
      features: [
        "6 Connected Social Accounts",
        "🛡️ ✨ 200 Deep Gemini 2.5 AI Copyright Scans / mo",
        "🛡️ Content ID Match & Policy Shield",
        "✅ Full AI Support & Assistant",
        "500 AI Generator Credits / mo",
        "Unlimited Scheduled Posts",
        "AI Caption & Hashtag Generator",
        "Unified Social Inbox (Comments & DMs)",
        "Advanced Performance Analytics",
        "3 Team Workspaces & Permissions",
        "15 GB Cloud Media Storage",
        "Priority Live Chat Support"
      ]
    },
    {
      id: "pro",
      name: "PRO UNLIMITED",
      tagline: "For power marketers, brands & agencies needing all capabilities",
      badge: "ALL UNLIMITED",
      monthlyPrice: 7999,
      yearlyPrice: 7599,
      accentBg: "bg-slate-50",
      border: "border border-slate-200/90 shadow-2xs hover:border-emerald-300 hover:shadow-md transition-all",
      btnBg: "bg-slate-900 hover:bg-slate-800 text-white shadow-xs",
      features: [
        "Unlimited Connected Social Accounts",
        "🛡️ ✨ UNLIMITED Gemini 2.5 AI Copyright & Strike Scans",
        "🛡️ Commercial Label & Fair Use Clearance",
        "Google Business Profile & Review Automation",
        "✅ Unlimited AI Credits & All AI Tools",
        "Unlimited Scheduled Posts & Queues",
        "Smart Auto-Reply Comment Bot Rules",
        "Full Campaign Management & Tagging",
        "Multi-Client Workspaces & White-Label",
        "Unlimited Team Members & Roles",
        "100 GB Cloud Media Storage",
        "24/7 Dedicated Account Manager"
      ]
    }
  ];

  const comparisonCategories = [
    {
      category: "Publishing & Social Accounts",
      rows: [
        { name: "Connected Social Accounts", starter: "3 Accounts", growth: "6 Accounts", pro: "Unlimited Accounts" },
        { name: "Scheduled Posts / Month", starter: "50 / mo", growth: "Unlimited", pro: "Unlimited" },
        { name: "Visual Content Calendar", starter: "✓", growth: "✓", pro: "✓" },
        { name: "Multi-Channel Post Composer", starter: "✓", growth: "✓", pro: "✓" },
        { name: "Bulk Post Scheduling & Queues", starter: "—", growth: "✓", pro: "✓" },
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
        { name: "Auto-Reply Comment Bot Rules", starter: "—", growth: "—", pro: "✓" },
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
    { q: "Which social platforms are supported by Postfly?", a: "Postfly supports Instagram, Facebook, LinkedIn, YouTube, X / Twitter, Threads, and Pinterest with direct OAuth integration." },
    { q: "Can I schedule posts for future dates and times?", a: "Yes, you can schedule single posts, carousel posts, reels, shorts, and video content for any future date and time across all connected networks." },
    { q: "What is the difference between the ₹2,999, ₹4,999 and ₹7,999 plans?", a: "The Starter plan (₹2,999) includes 3 social accounts. The Growth plan (₹4,999) includes 6 accounts with full AI support and 500 credits. The Pro plan (₹7,999) gives you Unlimited accounts, Unlimited AI credits, and multi-workspace features." },
    { q: "Can multiple team members use one account?", a: "Yes! Growth and Pro Unlimited plans include multi-user collaboration with custom permissions, approval workflows, and role assignments." },
    { q: "Does Postfly support marketing agencies and client management?", a: "Yes! Our Pro Unlimited plan offers unlimited client workspaces, white-label PDF analytics reports, custom branding, and client access controls." },
    { q: "How does Razorpay billing work in INR (₹)?", a: "All subscriptions are securely processed via Razorpay in Indian Rupees (INR ₹). We accept UPI (GPay, PhonePe, Paytm), Credit/Debit Cards, and Netbanking." },
    { q: "Can I cancel or change my plan anytime?", a: "Yes, you can upgrade, downgrade, or cancel your subscription at any time from your Account Settings with zero hidden cancellation fees." }
  ];

  const handleSubscribe = (e) => {
    e.preventDefault();
    if (emailInput) {
      setSubscribed(true);
      setEmailInput("");
      setTimeout(() => setSubscribed(false), 4000);
    }
  };

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("opacity-100", "translate-y-0");
            entry.target.classList.remove("opacity-0", "translate-y-8");
          }
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -40px 0px" }
    );

    const elements = document.querySelectorAll(".scroll-reveal");
    elements.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans antialiased selection:bg-indigo-500 selection:text-white">
      <CustomCursor />
      <ScrollProgressBar />
      
      <PublicNavbar />

      {/* ── HERO SECTION (2-Column Split Layout inspired by Techmine CRM) ── */}
      <section id="top" className="relative overflow-hidden bg-gradient-to-br from-white via-emerald-50/25 to-emerald-100/45 pt-6 pb-12 sm:pt-8 sm:pb-16 px-4 sm:px-6 border-b border-slate-200/70">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          
          {/* Left Column: Value Proposition & CTAs */}
          <div className="lg:col-span-6 text-left space-y-5 lg:pt-1">
            {/* Bold Left-Aligned Headline */}
            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-black text-slate-900 tracking-tight leading-[1.08]">
              Official Multi-Channel Social &amp; AI Automation Platform
            </h1>

            {/* Supporting Subtitle */}
            <p className="text-base sm:text-lg text-slate-600 font-normal leading-relaxed max-w-xl">
              Publish posts, Reels, and Shorts across 7+ networks, run copyright safety scans, automate DMs &amp; comments, and track unified analytics — all in one workspace.
            </p>

            {/* 3 Trust Chips */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-xs font-semibold whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> No Credit Card
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-xs font-semibold whitespace-nowrap">
                <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> Setup in Minutes
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-xs font-semibold whitespace-nowrap">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> 5-Day Free Trial
              </span>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <Link
                href="/login"
                className="px-7 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-lg shadow-emerald-600/20 transition-all inline-flex items-center justify-center gap-2 no-underline whitespace-nowrap"
              >
                Start for FREE <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </Link>
              <a
                href="#demo-video"
                className="px-6 py-3.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-800 font-semibold text-sm shadow-2xs transition-all inline-flex items-center justify-center gap-2 no-underline whitespace-nowrap"
              >
                Explore Studio &amp; Demo <Play className="w-3.5 h-3.5 fill-slate-800" />
              </a>
            </div>
          </div>

          {/* Right Column: Interactive Metrics + 3D Character & Studio Preview */}
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
              {/* 3D Character Card */}
              <div className="sm:col-span-5 rounded-2xl bg-white/95 border border-emerald-200/70 p-2 shadow-lg shadow-emerald-900/5 overflow-hidden flex items-center justify-center">
                <img
                  src="/images/hero-creator-3d.jpg"
                  alt="Postfly Social Media Automation Character"
                  className="w-full h-full max-h-[190px] object-cover rounded-xl"
                />
              </div>

              <div className="sm:col-span-7 flex flex-col gap-4 justify-between">
                {/* Floating Stat Card 1 */}
                <div className="rounded-2xl bg-white/95 backdrop-blur-sm border border-slate-200/90 p-3.5 shadow-lg shadow-slate-900/5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Posts Published</span>
                    <span className="font-bold text-emerald-600">+32%</span>
                  </div>
                  <div className="flex items-end gap-1.5 h-8 pt-1">
                    {[35, 50, 42, 65, 58, 82, 74, 95].map((h, i) => (
                      <div key={i} className="flex-1 bg-emerald-100 rounded-t-sm overflow-hidden h-full flex items-end">
                        <div style={{ height: `${h}%` }} className="w-full bg-emerald-500 rounded-t-sm" />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Floating Stat Card 2 */}
                <div className="rounded-2xl bg-white/95 backdrop-blur-sm border border-slate-200/90 p-3.5 shadow-lg shadow-slate-900/5 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">Delivery Rate</span>
                    <span className="text-xl font-black text-emerald-600 tracking-tight">98.2%</span>
                    <span className="text-[11px] text-slate-500 block">7 Connected Networks</span>
                  </div>
                  <div className="flex items-end gap-1 h-10">
                    {[40, 60, 55, 80, 100].map((h, i) => (
                      <div key={i} style={{ height: `${h}%` }} className="w-2 rounded-full bg-emerald-500" />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Framed Live Studio Video Showcase */}
            <div id="demo-video" className="rounded-2xl overflow-hidden shadow-2xl border border-slate-200/90 bg-slate-950">
              <div className="flex items-center justify-between px-4 py-2 bg-slate-900 border-b border-slate-800 text-left">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                </div>
                <span className="text-[11px] font-medium text-slate-400">postflyr.kisandigital.org — Live Studio</span>
                <span className="text-[10px] font-semibold text-emerald-400">ONLINE</span>
              </div>
              <video
                src="/video-hero/hero-video.mp4"
                autoPlay
                loop
                muted
                playsInline
                controls
                className="w-full h-auto max-h-[340px] object-cover block"
              />
            </div>
          </div>

        </div>

        {/* Supported Channels Pills */}
        <div className="pt-8 flex flex-wrap items-center justify-center gap-3">
          {socialPlatforms.map((p) => (
            <span key={p.name} className="flex items-center gap-2.5 bg-white px-4 py-2.5 rounded-2xl border border-slate-200/90 shadow-sm text-sm font-semibold text-slate-800 hover:border-[#5145E5]/40 hover:shadow-md transition-all cursor-pointer">
              <PlatformIcon platform={p.name} className="w-6 h-6 shrink-0" />
              {p.name}
            </span>
          ))}
        </div>

      </section>

      {/* ── Realistic Product Preview ── */}
      <section id="preview" className="scroll-reveal opacity-100 translate-y-0 transition-all duration-700 ease-out px-6 py-16 max-w-5xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xl shadow-indigo-600/10 p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-rose-400"></span>
              <span className="w-3 h-3 rounded-full bg-amber-400"></span>
              <span className="w-3 h-3 rounded-full bg-emerald-400"></span>
              <span className="text-xs font-mono text-slate-500 ml-2">app.postfly.com / dashboard</span>
            </div>
            <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Active Workspace
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Followers</span>
              <div className="text-xl font-bold text-slate-900 mt-1">128,450</div>
              <span className="text-[10px] font-bold text-emerald-600 mt-1 inline-block">+18.4%</span>
            </div>
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Reach</span>
              <div className="text-xl font-bold text-slate-900 mt-1">1.8M</div>
              <span className="text-[10px] font-bold text-emerald-600 mt-1 inline-block">+10.2%</span>
            </div>
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Engagement Rate</span>
              <div className="text-xl font-bold text-slate-900 mt-1">7.8%</div>
              <span className="text-[10px] font-bold text-emerald-600 mt-1 inline-block">+1.4%</span>
            </div>
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Scheduled Posts</span>
              <div className="text-xl font-bold text-slate-900 mt-1">14</div>
              <span className="text-[10px] font-bold text-indigo-600 mt-1 inline-block">Next in 2h</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── 12 Feature Grid Section ── */}
      <section id="features" className="scroll-reveal opacity-100 translate-y-0 transition-all duration-700 ease-out py-24 sm:py-32 px-4 sm:px-6 lg:px-8 bg-gradient-to-b from-slate-50/80 via-white to-slate-50/60 border-t border-slate-200/80 relative overflow-hidden">
        {/* Soft Ambient Background Glows */}
        <div className="absolute top-1/4 -left-36 w-96 h-96 bg-indigo-200/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 -right-36 w-96 h-96 bg-purple-200/20 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto space-y-16 relative z-10">
          
          {/* Section Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-indigo-50 border border-indigo-200/80 shadow-xs">
              <Sparkles className="w-4 h-4 text-indigo-600 animate-pulse" />
              <span className="text-xs sm:text-sm font-bold text-indigo-700 tracking-wide uppercase">Powerful All-In-One Engine</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-slate-900 tracking-tight leading-tight">
              Everything Needed to Manage <span className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600 bg-clip-text text-transparent">Social Media</span>
            </h2>
            <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed">
              Designed for creators, marketing teams, high-growth brands, and digital agencies to scale multi-channel presence effortlessly.
            </p>
          </div>

          {/* 12 Features Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {featuresList.map((f, i) => (
              <div 
                key={i} 
                className="group relative bg-white rounded-2xl p-7 sm:p-8 border border-slate-200/90 shadow-sm hover:shadow-xl hover:border-emerald-300 hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between overflow-hidden"
              >
                {/* Top Subtle Gradient Accent Line on Hover */}
                <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                
                <div>
                  {/* Top Row: Icon + Tag & Number */}
                  <div className="flex items-center justify-between gap-4 mb-6">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${f.gradient} shadow-md transition-transform duration-300 group-hover:scale-105`}>
                      {f.icon}
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-100/90 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors border border-slate-200/60 group-hover:border-emerald-200">
                        {f.tag}
                      </span>
                      <span className="text-xs font-black font-mono text-slate-300 group-hover:text-emerald-600 transition-colors">
                        #{f.num}
                      </span>
                    </div>
                  </div>

                  {/* Title */}
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 group-hover:text-emerald-700 transition-colors mb-2.5">
                    {f.title}
                  </h3>

                  {/* Description */}
                  <p className="text-sm text-slate-600 leading-relaxed font-normal">
                    {f.desc}
                  </p>
                </div>

                {/* Bottom Highlight */}
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-500 group-hover:text-emerald-700 transition-colors">
                  <span>{f.highlight}</span>
                  <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            ))}
          </div>

        </div>
      </section>

      {/* ── Social Channels Section ── */}
      <section id="channels" className="scroll-reveal opacity-100 translate-y-0 transition-all duration-700 ease-out py-20 px-6 max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">Connect All Your Social Channels</h2>
          <p className="text-sm text-slate-600 mt-2">Manage and publish content across 7 major social networks seamlessly.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {socialPlatforms.map((p, i) => (
            <div key={i} className="saas-card p-5 flex flex-col justify-between space-y-4 hover:border-emerald-300 transition-all">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <PlatformIcon platform={p.name} className="w-8 h-8 shrink-0" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/70">
                      API Verified
                    </span>
                  </div>
                </div>
                <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed font-normal">{p.desc}</p>
              </div>
              <Link href="/login" className="w-full py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 text-slate-900 font-semibold text-xs text-center no-underline transition-all">
                Connect Channel
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* ── AI Tools & Automation Showcase Section ── */}
      <section id="ai-tools" className="py-20 px-6 bg-white border-t border-slate-200/80">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-xs font-bold text-emerald-700 uppercase tracking-wider">
              <Zap className="w-3.5 h-3.5 text-emerald-600" /> Automation &amp; Productivity
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight">Create Better Content, Faster</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Generate high-converting captions, hashtags, and safety scans directly inside your publishing workflow — powered by Gemini 2.5 and multi-channel automation rules.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
              {aiFeatures.map((tool, i) => (
                <div key={i} className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 font-semibold text-xs text-slate-800 flex items-center gap-2 hover:border-emerald-300 hover:bg-emerald-50/50 transition-colors">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{tool}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-gradient-to-br from-emerald-50/70 to-white border border-emerald-200/70 p-4 shadow-xl shadow-emerald-900/5">
              <img
                src="/images/automation-workflow-3d.jpg"
                alt="Automated Multi-Channel Publishing Workflow"
                className="w-full h-auto max-h-[360px] object-cover rounded-2xl"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── 4-Step Workflow Section ── */}
      <section className="py-20 px-6 max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">Simple 4-Step Content Workflow</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-5">
          {[
            { step: "01", title: "Connect Accounts", desc: "Link your official social channels with secure OAuth." },
            { step: "02", title: "Create Content", desc: "Write posts, add media, and optimize with AI." },
            { step: "03", title: "Schedule & Publish", desc: "Pick dates, times, or publish instantly everywhere." },
            { step: "04", title: "Analyze Results", desc: "Track performance, reach, and audience growth." }
          ].map((w, i) => (
            <div key={i} className="saas-card p-6 text-center space-y-2.5 relative hover:border-emerald-300">
              <span className="text-2xl font-black text-emerald-600">{w.step}</span>
              <h4 className="text-sm font-bold text-slate-900">{w.title}</h4>
              <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed font-normal">{w.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── CLIENT STORIES & TESTIMONIALS SLIDER SECTION ── */}
      <div id="reviews">
        <ClientReviewsSlider />
      </div>

      {/* ── CUSTOMIZED PAID PRICING SECTION (3 PLANS) ── */}
      <section id="pricing" className="scroll-reveal opacity-100 translate-y-0 transition-all duration-700 ease-out py-24 px-6 bg-white border-t border-slate-200/80 relative">
        <div className="max-w-6xl mx-auto space-y-16">
          
          {/* Section Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-bold uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5 text-emerald-600" /> Transparent India SaaS Pricing • Razorpay INR (₹)
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
              Simple Paid Pricing Plans
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-xl mx-auto font-normal leading-relaxed">
              Choose the right tier for your accounts and automation needs. Upgrade, downgrade, or cancel anytime.
            </p>
          </div>

          <TechminePricingBlock />

          {/* Guarantee & Trust Badges */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-6 grid grid-cols-2 md:grid-cols-4 gap-4 text-center max-w-5xl mx-auto">
            <div className="space-y-1">
              <ShieldCheck className="w-6 h-6 text-emerald-600 mx-auto" />
              <h4 className="text-xs font-bold text-slate-900">5-Day Free Trial</h4>
              <p className="text-[11px] text-slate-500">No credit card required to start.</p>
            </div>
            <div className="space-y-1">
              <Zap className="w-6 h-6 text-emerald-600 mx-auto" />
              <h4 className="text-xs font-bold text-slate-900">Instant Activation</h4>
              <p className="text-[11px] text-slate-500">Connect 3 to Unlimited accounts.</p>
            </div>
            <div className="space-y-1">
              <CreditCard className="w-6 h-6 text-emerald-600 mx-auto" />
              <h4 className="text-xs font-bold text-slate-900">Razorpay Secure</h4>
              <p className="text-[11px] text-slate-500">UPI, Cards & Netbanking in ₹.</p>
            </div>
            <div className="space-y-1">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <h4 className="text-xs font-bold text-slate-900">Cancel Anytime</h4>
              <p className="text-[11px] text-slate-500">No contracts or hidden fees.</p>
            </div>
          </div>

        </div>
      </section>

      {/* ── ENHANCED COMPARISON MATRIX TABLE (3 PLANNED COLUMNS) ── */}
      <section className="py-20 px-6 max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">Detailed Matrix</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Compare Plan Features</h2>
          <p className="text-xs text-slate-500 mt-1">Full side-by-side feature comparison of Starter (₹2,999), Growth (₹4,999) and Pro (₹7,999).</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200/80">
                  <th className="p-4 w-2/5">Feature Overview</th>
                  <th className="p-4 text-center">Starter (₹2,999/mo)</th>
                  <th className="p-4 text-center bg-emerald-50/70 text-emerald-950 font-extrabold">Growth (₹4,999/mo) ★</th>
                  <th className="p-4 text-center">Pro Unlimited (₹7,999/mo)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                {comparisonCategories.map((cat, catIdx) => (
                  <Fragment key={`cat-frag-${catIdx}`}>
                    <tr className="bg-slate-100/70 text-slate-900 font-bold">
                      <td colSpan={4} className="px-4 py-2.5 text-[11px] uppercase tracking-wider text-emerald-800 bg-emerald-50/60">
                        {cat.category}
                      </td>
                    </tr>
                    {cat.rows.map((r, rIdx) => (
                      <tr key={`row-${catIdx}-${rIdx}`} className="hover:bg-slate-50/60 transition-colors">
                        <td className="p-4 font-bold text-slate-900">{r.name}</td>
                        <td className="p-4 text-center font-semibold text-slate-700">
                          {r.starter === "✓" ? <Check className="w-4 h-4 text-emerald-600 mx-auto" /> : r.starter === "—" || r.starter === "— (NO AI)" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.starter}
                        </td>
                        <td className="p-4 text-center font-bold text-emerald-950 bg-emerald-50/20">
                          {r.growth === "✓" || r.growth === "✓ Included" ? <Check className="w-4 h-4 text-emerald-600 mx-auto" /> : r.growth === "—" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.growth}
                        </td>
                        <td className="p-4 text-center font-semibold text-slate-700">
                          {r.pro === "✓" || r.pro === "✓ Unlimited AI" ? <Check className="w-4 h-4 text-emerald-600 mx-auto" /> : r.pro === "—" ? <Minus className="w-4 h-4 text-slate-300 mx-auto" /> : r.pro}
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
      <section id="faq" className="py-20 px-6 max-w-4xl mx-auto border-t border-slate-200/80">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">Got Questions?</span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Frequently Asked Questions</h2>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, index) => (
            <div key={index} className="saas-card overflow-hidden transition-all">
              <button
                onClick={() => setOpenFaq(openFaq === index ? null : index)}
                className="w-full p-4 text-left flex items-center justify-between font-bold text-xs text-slate-900 focus:outline-none"
              >
                <span className="pr-4">{faq.q}</span>
                <ChevronDown className={`w-4 h-4 text-indigo-600 shrink-0 transition-transform ${openFaq === index ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === index && (
                <div className="p-4 pt-0 text-xs text-slate-600 leading-relaxed border-t border-slate-100 font-normal bg-slate-50/50">
                  {faq.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ── Final CTA Banner (Clean Light SaaS Theme) ── */}
      <section className="py-20 sm:py-24 px-6 bg-gradient-to-b from-white via-emerald-50/40 to-slate-50 border-t border-slate-200/80 relative text-center overflow-hidden">
        <div className="max-w-4xl mx-auto space-y-6 relative z-10">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/90 text-emerald-700 text-xs font-bold shadow-2xs">
            <Layers className="w-4 h-4 text-emerald-600" /> Start Your 5-Day Free Trial Today
          </div>
          <h2 className="text-3xl sm:text-5xl font-black text-slate-950 tracking-tight leading-tight">
            Ready to Supercharge Your Social Media?
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto leading-relaxed font-normal">
            Join creators, brands, and digital agencies using Postfly to create, schedule, and scale their content strategy.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-3">
            <Link href="/login" className="px-7 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 no-underline transition-all flex items-center justify-center gap-2 cursor-pointer">
              Get Started for Free <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/pricing" className="px-7 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs shadow-2xs no-underline transition-all flex items-center justify-center gap-2 cursor-pointer">
              View Pricing Plans
            </Link>
          </div>
        </div>
      </section>

      <PublicFooter />

    </div>
  );
}
