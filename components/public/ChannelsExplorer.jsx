"use client";

import React, { useState } from "react";
import Link from "next/link";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { ArrowRight, CheckCircle2, Lock, ShieldCheck, Zap } from "lucide-react";

const CHANNELS = [
  {
    id: "Instagram",
    name: "Instagram",
    authType: "Meta Graph API v21.0 · Official OAuth 2.0",
    formats: ["Reels (9:16 MP4)", "Single Photo (1:1 / 4:5)", "Carousels (up to 10)", "Video Stories"],
    maxCaption: "2,200 characters · 30 hashtags",
    automation: "Keyword Comment Replies + Private Auto-DM Webhooks",
    scopes: "instagram_basic, instagram_content_publish, pages_show_list",
    desc: "Publish Reels, high-resolution feed photos, and carousels directly to Instagram Business & Creator accounts while automating comment-to-DM lead capture."
  },
  {
    id: "Facebook",
    name: "Facebook Pages",
    authType: "Meta App Review Approved · App ID 1401279338528045",
    formats: ["Feed Posts & Links", "Native Page Videos", "Photo Albums", "Scheduled Updates"],
    maxCaption: "63,206 characters",
    automation: "Page Comment Sync, Engagement Tracking & Auto-Replies",
    scopes: "pages_manage_posts, pages_read_engagement, pages_show_list, Page Public Metadata Access",
    desc: "Manage unlimited brand Facebook Pages, schedule native posts and videos, monitor Page engagement metrics, and reply inside the unified Social Inbox."
  },
  {
    id: "YouTube",
    name: "YouTube & Shorts",
    authType: "Google OAuth 2.0 · YouTube Data API v3",
    formats: ["YouTube Shorts (<60s 9:16)", "Full HD/4K Videos (16:9)", "Custom Thumbnails", "Tag Metadata"],
    maxCaption: "Title 100 chars · Description 5,000 chars",
    automation: "Privacy Controls (Public / Unlisted / Private) & Analytics Sync",
    scopes: "youtube.upload, youtube.readonly, yt-analytics.readonly",
    desc: "Push vertical YouTube Shorts and full-length horizontal videos straight to your YouTube channel with title, description, tags, and category metadata."
  },
  {
    id: "LinkedIn",
    name: "LinkedIn",
    authType: "LinkedIn OAuth 2.0 · Marketing & Share API",
    formats: ["Thought-Leadership Text", "Image Posts", "Company Page Updates", "Document Summaries"],
    maxCaption: "3,000 characters",
    automation: "Scheduled B2B Publishing Cadence & Impression Metrics",
    scopes: "w_member_social, w_organization_social, r_liteprofile",
    desc: "Publish executive thought-leadership updates and B2B product launches across personal LinkedIn profiles and verified Organization Company Pages."
  },
  {
    id: "X / Twitter",
    name: "X / Twitter",
    authType: "OAuth 2.0 PKCE · API v2",
    formats: ["Standard Posts", "Image Attachments (up to 4)", "Short Video Clips", "Launch Announcements"],
    maxCaption: "280 characters (Standard) / Long-form enabled",
    automation: "Automatic Token Refresh & Instant Queue Dispatch",
    scopes: "tweet.read, tweet.write, users.read, offline.access",
    desc: "Deliver timely product announcements, visual updates, and campaign posts to X with background OAuth token refresh and zero manual re-logins."
  },
  {
    id: "Threads",
    name: "Threads",
    authType: "Meta Threads API · Official OAuth",
    formats: ["Text Conversations", "Image Updates", "Short Video Clips"],
    maxCaption: "500 characters",
    automation: "Cross-Post Sync alongside Instagram & X",
    scopes: "threads_basic, threads_content_publish",
    desc: "Grow conversational reach on Meta Threads by cross-posting crisp text updates, photos, and short videos straight from your Postflyr composer."
  },
  {
    id: "Pinterest",
    name: "Pinterest",
    authType: "Pinterest API v5 · Official OAuth 2.0",
    formats: ["Standard Idea Pins (2:3)", "Product Catalog Pins", "Board Organization"],
    maxCaption: "Title 100 chars · Description 500 chars + Destination URL",
    automation: "Board Mapping & Automated Traffic Link Injection",
    scopes: "boards:read, pins:write, user_accounts:read",
    desc: "Drive compounding organic discovery by scheduling vertical visual Pins mapped directly to your curated Pinterest boards with outbound landing URLs."
  }
];

export default function ChannelsExplorer() {
  const [selectedId, setSelectedId] = useState("Instagram");
  const activeChannel = CHANNELS.find((c) => c.id === selectedId) || CHANNELS[0];

  return (
    <>
      {/* ── HERO SPLIT WITH 3D CHANNELS HUB CHARACTER ── */}
      <section className="bg-gradient-to-br from-white via-emerald-50/25 to-[#EFF6FF]/55 pt-8 pb-14 px-4 sm:px-6 border-b border-[#E9EAF3]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-[#059669] text-xs font-bold uppercase tracking-wider shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" /> Official OAuth 2.0 Integrations
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold text-[#17172E] tracking-tight leading-[1.1]">
              Connect All 7 Major Social Networks in Seconds
            </h1>
            <p className="text-sm sm:text-base text-[#667085] leading-relaxed max-w-xl">
              Zero password sharing, zero browser-extension hacks. Postflyr uses officially approved Meta Graph APIs, YouTube Data API v3, LinkedIn, X, Threads, and Pinterest OAuth flows — plus Google Business Profile management.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              {["Meta App ID 1401279338528045", "Encrypted OAuth Tokens", "Instant Token Health Check"].map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-xs font-semibold text-[#17172E]"
                >
                  <Lock className="w-3.5 h-3.5 text-[#1D4ED8]" /> {item}
                </span>
              ))}
            </div>
            <div className="pt-2">
              <Link
                href="/login"
                className="px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm shadow-md shadow-emerald-600/20 no-underline inline-flex items-center gap-2 transition-all"
              >
                Connect Your First Channel <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-white border border-[#E9EAF3] p-3 shadow-xl shadow-indigo-950/5">
              <img
                src="/images/channels-connect-3d.jpg"
                alt="Postflyr Multi-Channel Connectivity Hub 3D Illustration"
                className="w-full h-auto max-h-[380px] rounded-2xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── INTERACTIVE PLATFORM SPEC EXPLORER ── */}
      <section className="max-w-7xl mx-auto pt-14 px-4 sm:px-6 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
            Interactive Network Inspector
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#17172E]">
            Inspect Publishing Formats, Limits &amp; OAuth Scopes
          </h2>
          <p className="text-xs sm:text-sm text-[#667085]">
            Click any network below to inspect supported post formats, caption limits, automation triggers, and verified API permissions.
          </p>
        </div>

        {/* Clickable Channel Switcher */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {CHANNELS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setSelectedId(ch.id)}
              className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                selectedId === ch.id
                  ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-md shadow-[#1D4ED8]/20"
                  : "bg-white text-[#17172E] border-[#E9EAF3] hover:border-[#1D4ED8]/40 hover:bg-[#EFF6FF]/50"
              }`}
            >
              <PlatformIcon platform={ch.id} className="w-5 h-5 shrink-0" />
              <span>{ch.name}</span>
            </button>
          ))}
        </div>

        {/* Selected Channel Deep Spec Card */}
        <div className="bg-white rounded-3xl border border-[#E9EAF3] p-6 sm:p-8 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center gap-3.5">
              <PlatformIcon platform={activeChannel.id} className="w-12 h-12 shrink-0" />
              <div>
                <h3 className="text-xl font-extrabold text-[#17172E]">{activeChannel.name}</h3>
                <p className="text-xs font-semibold text-[#059669]">{activeChannel.authType}</p>
              </div>
            </div>
            <p className="text-sm text-[#667085] leading-relaxed">{activeChannel.desc}</p>
            <div className="p-3.5 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#98A2B3]">
                Verified OAuth Scopes
              </span>
              <p className="text-xs font-mono text-[#17172E] break-words">{activeChannel.scopes}</p>
            </div>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white font-semibold text-xs no-underline transition-colors"
            >
              Connect {activeChannel.name} Now <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                Supported Formats
              </span>
              <ul className="space-y-2">
                {activeChannel.formats.map((fmt) => (
                  <li key={fmt} className="flex items-center gap-2 text-xs font-medium text-[#17172E]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                    <span>{fmt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                  Caption &amp; Length Limit
                </span>
                <p className="text-xs font-semibold text-[#17172E]">{activeChannel.maxCaption}</p>
              </div>
              <div className="rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#059669]">
                  Automation &amp; Sync
                </span>
                <p className="text-xs font-medium text-[#17172E] flex items-start gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" />
                  <span>{activeChannel.automation}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── ALL 7 CHANNELS GRID ── */}
      <section className="max-w-7xl mx-auto py-14 px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {CHANNELS.map((ch) => (
            <div
              key={ch.id}
              className="rounded-2xl bg-white border border-[#E9EAF3] p-6 shadow-2xs hover:border-[#1D4ED8]/40 hover:shadow-md transition-all flex flex-col justify-between space-y-5"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <PlatformIcon platform={ch.id} className="w-10 h-10 shrink-0" />
                  <div>
                    <h3 className="text-base font-bold text-[#17172E]">{ch.name}</h3>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#059669] bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/70">
                      <CheckCircle2 className="w-3 h-3" /> OAuth 2.0 Verified
                    </span>
                  </div>
                </div>
                <p className="text-xs sm:text-[13px] text-[#667085] leading-relaxed">{ch.desc}</p>
                <div className="p-2.5 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-[11px] text-[#667085] font-mono break-words">
                  Scopes: {ch.scopes}
                </div>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-xs text-center no-underline inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                Connect {ch.name} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
