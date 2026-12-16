import Link from "next/link";
import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import ClientReviewsSlider from "@/components/landing/ClientReviewsSlider";
import { ArrowRight, CheckCircle2, Star, TrendingUp } from "lucide-react";

export const dynamic = "force-static";

export const metadata = {
  title: "Customer Reviews & Case Studies",
  description:
    "See how creators, D2C brands, and digital agencies use Postflyr to automate social publishing, boost conversions, and save 20+ hours weekly.",
  alternates: { canonical: "/reviews" }
};

const CASE_STUDIES = [
  {
    company: "Zeeshan Organics",
    segment: "D2C E-Commerce",
    metric: "+₹3.4L Sales in 30 Days",
    summary: "Replaced manual DM replies with keyword-triggered Instagram comment-to-DM checkout links across daily product Reels.",
    bullets: ["98.4% DM delivery latency < 1s", "3.2x faster lead response time"]
  },
  {
    company: "Golden Harvest Foods",
    segment: "Multi-Brand Marketing",
    metric: "25+ Hours Saved Weekly",
    summary: "Consolidated 7 network logins into one multi-tenant Content Calendar with pre-flight copyright checks before festive launches.",
    bullets: ["Zero video copyright takedowns", "1-click Reels & YouTube Shorts sync"]
  },
  {
    company: "Rajesh Foods & Sweets",
    segment: "Multi-Branch Retail",
    metric: "4.6x Campaign Reach",
    summary: "Published synchronized festival creatives across Facebook Pages, Instagram, and Google Business locations simultaneously.",
    bullets: ["Unified inbox moderation across branches", "Weekly PDF/CSV performance tracking"]
  }
];

export default function ReviewsPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
      <PublicNavbar />

      {/* ── HERO SPLIT WITH 3D CUSTOMER COMMUNITY ILLUSTRATION ── */}
      <section className="bg-gradient-to-br from-white via-emerald-50/25 to-[#F1F0FF]/55 pt-8 pb-14 px-4 sm:px-6 border-b border-[#E9EAF3]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] text-[#059669] text-xs font-bold uppercase tracking-wider shadow-2xs">
              <Star className="w-3.5 h-3.5 fill-[#10B981] text-[#10B981]" /> Trusted by Creators &amp; Agencies
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold text-[#17172E] tracking-tight leading-[1.1]">
              Real Results from High-Growth Teams Using Postflyr
            </h1>
            <p className="text-sm sm:text-base text-[#667085] leading-relaxed max-w-xl">
              Discover how D2C brands, regional retailers, and digital marketing agencies automate daily publishing, protect media against strikes, and capture leads 24/7.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
              {[
                { label: "4.9 / 5", sub: "Verified Rating" },
                { label: "98.2%", sub: "Publish Success SLA" },
                { label: "20+ hrs", sub: "Saved Every Week" }
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-white border border-[#E9EAF3] px-3.5 py-2.5 shadow-2xs">
                  <div className="text-sm font-extrabold text-[#17172E]">{stat.label}</div>
                  <div className="text-[11px] font-medium text-[#667085]">{stat.sub}</div>
                </div>
              ))}
            </div>
            <div className="pt-2">
              <Link
                href="/login"
                className="px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm shadow-md shadow-emerald-600/20 no-underline inline-flex items-center gap-2"
              >
                Start Your 5-Day Free Trial <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-white border border-[#E9EAF3] p-3 shadow-xl shadow-indigo-950/5">
              <img
                src="/images/reviews-community-3d.jpg"
                alt="Postflyr Customer Success & Growth Analytics 3D Illustration"
                className="w-full h-auto max-h-[380px] rounded-2xl object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── CASE STUDIES SPOTLIGHT ── */}
      <section className="max-w-7xl mx-auto pt-14 pb-6 px-4 sm:px-6 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#5145E5]">
            Verified Customer Case Studies
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#17172E]">
            Measurable Growth Across Channels
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {CASE_STUDIES.map((cs) => (
            <div key={cs.company} className="rounded-2xl bg-white border border-[#E9EAF3] p-6 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5145E5] bg-[#F1F0FF] px-2.5 py-1 rounded-full">
                  {cs.segment}
                </span>
                <TrendingUp className="w-4 h-4 text-[#10B981]" />
              </div>
              <div>
                <div className="text-xl font-extrabold text-[#059669]">{cs.metric}</div>
                <h3 className="text-base font-bold text-[#17172E] mt-1">{cs.company}</h3>
                <p className="text-xs sm:text-[13px] text-[#667085] leading-relaxed mt-2">{cs.summary}</p>
              </div>
              <ul className="space-y-1.5 pt-3 border-t border-[#E9EAF3]">
                {cs.bullets.map((b) => (
                  <li key={b} className="flex items-center gap-2 text-xs font-medium text-[#17172E]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <ClientReviewsSlider />

      <section className="py-14 px-6 text-center bg-white border-t border-[#E9EAF3]">
        <div className="max-w-2xl mx-auto space-y-4">
          <h2 className="text-2xl font-bold text-[#17172E]">Ready to try Postflyr with your own channels?</h2>
          <Link
            href="/login"
            className="px-7 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm shadow-md shadow-emerald-600/20 no-underline inline-flex items-center gap-2"
          >
            Start 5-Day Free Trial <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
