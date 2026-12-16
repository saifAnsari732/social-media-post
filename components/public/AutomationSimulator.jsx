"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MapPin, MessageCircle, Play, ShieldCheck, Zap } from "lucide-react";

const SIMULATIONS = [
  {
    id: "ig-dm",
    label: "Instagram Comment → Auto-DM",
    trigger: "New Instagram Reel Comment",
    condition: 'Contains keyword: "price", "link", or "details"',
    action: "Send Private DM + Public Reply",
    latency: "142 ms",
    sampleInput: '@rohan.sharma commented: "Hey! Please send price and link 😍"',
    sampleOutput: 'Public Reply: "Sent you all details in DM! 📩" | DM Delivered: "Hi Rohan! Here is our catalog & instant checkout link →"'
  },
  {
    id: "copyright-shield",
    label: "Pre-Flight Copyright Shield",
    trigger: "Video Uploaded to Post Composer",
    condition: "Audio track / Frame scan confidence",
    action: "Compute 0–100 Safety Score & Flag Risk",
    latency: "820 ms",
    sampleInput: "Reel_Launch_Teaser_v2.mp4 (28 sec · Commercial Audio Check)",
    sampleOutput: "Safety Score: 96 / 100 (Safe Harbor Cleared) — Zero copyright matches found. Ready to publish across IG Reels & YouTube Shorts."
  },
  {
    id: "fb-comment",
    label: "Facebook Page Auto-Responder",
    trigger: "New Facebook Page Post Comment",
    condition: 'Contains keyword: "demo" or "support"',
    action: "Post Threaded Reply + Log in Social Inbox",
    latency: "168 ms",
    sampleInput: 'Priya Nair commented: "How do I book a product demo?"',
    sampleOutput: 'Threaded Reply: "Hi Priya! Our onboarding team is ready — book your live walkthrough here or message us anytime."'
  },
  {
    id: "gmb-review",
    label: "Google Business Profile Review Reply",
    trigger: "New Google Maps Customer Review",
    condition: "Star Rating 1★–5★ Detected",
    action: "Draft Personalized Response & Sync Location",
    latency: "310 ms",
    sampleInput: '5.0 ★ Review from Amit Patel: "Super fast delivery and helpful team!"',
    sampleOutput: 'Published Reply: "Thank you Amit for the 5-star review! We are delighted our team could help."'
  }
];

export default function AutomationSimulator() {
  const [selectedSimId, setSelectedSimId] = useState("ig-dm");
  const [testedCount, setTestedCount] = useState(1);
  const activeSim = SIMULATIONS.find((s) => s.id === selectedSimId) || SIMULATIONS[0];

  return (
    <>
      {/* ── HERO SECTION WITH 3D AUTOMATION WORKFLOW VISUAL ── */}
      <section className="bg-gradient-to-br from-white via-emerald-50/25 to-[#F1F0FF]/55 pt-8 pb-14 px-4 sm:px-6 border-b border-[#E9EAF3]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-[#059669] text-xs font-bold uppercase tracking-wider shadow-2xs">
              <Zap className="w-3.5 h-3.5 text-[#10B981]" /> 24/7 Rule &amp; Safety Engine
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold text-[#17172E] tracking-tight leading-[1.1]">
              Automate Replies, Content Workflows &amp; Copyright Checks
            </h1>
            <p className="text-sm sm:text-base text-[#667085] leading-relaxed max-w-xl">
              Build Trigger → Condition → Action workflows that convert social comments into instant DMs, verify videos against copyright policies before publishing, and respond to Google Business reviews around the clock.
            </p>
            <div className="space-y-2.5 pt-1 text-xs sm:text-sm text-[#17172E]">
              {[
                "Keyword-triggered Instagram & Facebook comment & DM auto-replies",
                "Pre-flight copyright, audio & policy safety scoring (0–100)",
                "Automated scheduled publishing queue with webhook audit logs"
              ].map((item) => (
                <div key={item} className="flex items-center gap-2.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href="/login"
                className="px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm shadow-md shadow-emerald-600/20 no-underline inline-flex items-center gap-2"
              >
                Create Automation Rules <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/features"
                className="px-6 py-3.5 rounded-xl bg-white border border-[#E9EAF3] hover:bg-[#F7F8FC] text-[#17172E] font-semibold text-sm no-underline"
              >
                Explore All Features
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-white border border-[#E9EAF3] p-3 shadow-xl shadow-indigo-950/5">
              <img
                src="/images/automation-workflow-3d.jpg"
                alt="Postflyr Automated Multi-Channel Workflow 3D Illustration"
                className="w-full h-auto max-h-[380px] rounded-2xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── INTERACTIVE LIVE WORKFLOW SIMULATOR ── */}
      <section className="max-w-7xl mx-auto pt-14 px-4 sm:px-6 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#5145E5]">
            Interactive Workflow Simulator
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#17172E]">
            Preview Trigger → Condition → Action Execution
          </h2>
          <p className="text-xs sm:text-sm text-[#667085]">
            Choose a real Postflyr automation template below to inspect how triggers evaluate conditions and dispatch responses in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {SIMULATIONS.map((sim) => (
            <button
              key={sim.id}
              type="button"
              onClick={() => setSelectedSimId(sim.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                selectedSimId === sim.id
                  ? "bg-[#5145E5] text-white border-[#5145E5] shadow-sm"
                  : "bg-white text-[#17172E] border-[#E9EAF3] hover:bg-[#F1F0FF]/60"
              }`}
            >
              {sim.label}
            </button>
          ))}
        </div>

        <div className="bg-white rounded-3xl border border-[#E9EAF3] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#5145E5]">
                1. WHEN (Trigger)
              </span>
              <p className="text-sm font-bold text-[#17172E]">{activeSim.trigger}</p>
            </div>
            <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
                2. IF (Condition)
              </span>
              <p className="text-sm font-bold text-[#17172E]">{activeSim.condition}</p>
            </div>
            <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#059669]">
                3. THEN (Action)
              </span>
              <p className="text-sm font-bold text-[#17172E]">{activeSim.action}</p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#17172E] text-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Live Rule Execution Preview · Run #{testedCount} · Latency {activeSim.latency}
              </div>
              <button
                type="button"
                onClick={() => setTestedCount((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5145E5] hover:bg-[#6D4AFF] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                <Play className="w-3 h-3 fill-white" /> Re-run Simulation
              </button>
            </div>
            <div className="space-y-2 text-xs font-mono">
              <p className="text-slate-300">
                <span className="text-indigo-300 font-bold">INPUT:</span> {activeSim.sampleInput}
              </p>
              <p className="text-emerald-300">
                <span className="text-emerald-400 font-bold">OUTPUT:</span> {activeSim.sampleOutput}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── CORE AUTOMATION PILLARS ── */}
      <section className="max-w-7xl mx-auto py-14 px-4 sm:px-6 grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          {
            icon: MessageCircle,
            title: "Smart Comment & DM Rules",
            desc: "Detect keywords like 'price', 'link', or 'offer' in Instagram & Facebook comments and send instant personalized DMs without manual typing.",
            tag: "Lead Capture"
          },
          {
            icon: ShieldCheck,
            title: "Copyright & Strike Shield",
            desc: "Scan video frames, background audio tracks, and captions before publishing so campaigns avoid takedowns, mutes, or demonetization.",
            tag: "Pre-Flight Safety"
          },
          {
            icon: MapPin,
            title: "Google Business Profile Agent",
            desc: "Monitor verified Google Business locations, craft timely replies to customer reviews, and keep local updates consistent across branches.",
            tag: "Local SEO"
          }
        ].map((card) => (
          <div key={card.title} className="rounded-2xl bg-white border border-[#E9EAF3] p-6 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center">
                <card.icon className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#F1F0FF] text-[#5145E5]">
                {card.tag}
              </span>
            </div>
            <h3 className="text-base font-bold text-[#17172E]">{card.title}</h3>
            <p className="text-xs sm:text-[13px] text-[#667085] leading-relaxed">{card.desc}</p>
          </div>
        ))}
      </section>
    </>
  );
}
