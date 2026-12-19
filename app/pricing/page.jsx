import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import TechminePricingBlock from "@/components/landing/TechminePricingBlock";
import { Check, CheckCircle2, CreditCard, ShieldCheck, Zap } from "lucide-react";

export const dynamic = "force-static";

export const metadata = {
  title: "Pricing Plans — Starter, Growth & Pro Unlimited",
  description:
    "Compare Postflyr INR & USD pricing plans with 5-day free trial, multi-channel publishing, copyright scanning, and 0% markup quotas.",
  alternates: { canonical: "/pricing" }
};

const COMPARE_FEATURES = [
  { name: "Connected Social Networks", starter: "3 Accounts", growth: "6 Accounts", pro: "Unlimited" },
  { name: "Monthly Scheduled Posts", starter: "50 / mo", growth: "Unlimited", pro: "Unlimited" },
  { name: "Content & Caption Studio Credits", starter: "Basic", growth: "500 / mo", pro: "Unlimited" },
  { name: "Pre-Flight Copyright Risk Scans", starter: "20 / mo", growth: "200 / mo", pro: "Unlimited" },
  { name: "Comment & DM Auto-Reply Rules", starter: "Limited", growth: "Full Rules", pro: "Unlimited + Priority" },
  { name: "Unified Social Inbox & Comments", starter: "—", growth: true, pro: true },
  { name: "Google Business Profile Automation", starter: "—", growth: "1 Location", pro: "Multi-Location" },
  { name: "ImageKit Cloud Media Library", starter: "2 GB", growth: "15 GB", pro: "100 GB" },
  { name: "Multi-Client Workspaces & Roles", starter: "1 Seat", growth: "3 Workspaces", pro: "Unlimited + White-Label" }
];

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-white text-[#17172E] font-sans antialiased">
      <PublicNavbar />

      <section className="pt-10 pb-8 px-6 text-center bg-gradient-to-b from-emerald-50/35 to-white">
        <div className="max-w-3xl mx-auto space-y-3">
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-[#17172E] tracking-tight">
            Simple, Transparent Pricing
          </h1>
          <p className="text-sm sm:text-base text-[#667085] max-w-xl mx-auto">
            Start with a 5-day free trial. Upgrade, downgrade, or cancel anytime with zero hidden fees.
          </p>
        </div>
      </section>

      <section className="max-w-6xl mx-auto pt-4 pb-16 px-4 sm:px-6 space-y-14">
        <TechminePricingBlock />

        <div className="bg-[#F7F8FC] rounded-2xl border border-[#E9EAF3] p-6 grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          <div className="space-y-1">
            <ShieldCheck className="w-5 h-5 text-[#10B981] mx-auto" />
            <h4 className="text-xs font-bold text-[#17172E]">5-Day Free Trial</h4>
            <p className="text-[11px] text-[#667085]">No credit card required.</p>
          </div>
          <div className="space-y-1">
            <Zap className="w-5 h-5 text-[#10B981] mx-auto" />
            <h4 className="text-xs font-bold text-[#17172E]">Instant Activation</h4>
            <p className="text-[11px] text-[#667085]">Connect 3 to Unlimited channels.</p>
          </div>
          <div className="space-y-1">
            <CreditCard className="w-5 h-5 text-[#10B981] mx-auto" />
            <h4 className="text-xs font-bold text-[#17172E]">Razorpay Secure</h4>
            <p className="text-[11px] text-[#667085]">UPI, Cards &amp; Netbanking in ₹.</p>
          </div>
          <div className="space-y-1">
            <CheckCircle2 className="w-5 h-5 text-[#10B981] mx-auto" />
            <h4 className="text-xs font-bold text-[#17172E]">Cancel Anytime</h4>
            <p className="text-[11px] text-[#667085]">1-click cancel from Billing.</p>
          </div>
        </div>

        {/* Full Plan Comparison Matrix */}
        <div className="bg-white rounded-3xl border border-[#E9EAF3] p-6 sm:p-8 shadow-2xs space-y-5">
          <div className="text-center max-w-xl mx-auto space-y-1">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#17172E]">
              Detailed Plan Comparison
            </h2>
            <p className="text-xs sm:text-sm text-[#667085]">
              Everything included across Starter, Growth, and Pro Unlimited workspaces.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-[#E9EAF3] text-[#667085] uppercase text-[11px] font-bold">
                  <th className="py-3 pr-4">Feature</th>
                  <th className="py-3 px-4">Starter</th>
                  <th className="py-3 px-4 text-[#059669]">Growth</th>
                  <th className="py-3 pl-4 text-[#1D4ED8]">Pro Unlimited</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EAF3]">
                {COMPARE_FEATURES.map((row) => (
                  <tr key={row.name} className="hover:bg-[#F7F8FC]/60">
                    <td className="py-3.5 pr-4 font-semibold text-[#17172E]">{row.name}</td>
                    {[row.starter, row.growth, row.pro].map((val, i) => (
                      <td
                        key={i}
                        className={`py-3.5 px-4 ${
                          i === 1 ? "font-semibold text-[#059669]" : i === 2 ? "font-semibold text-[#1D4ED8]" : "text-[#667085]"
                        }`}
                      >
                        {val === true ? <Check className="w-4 h-4 text-[#10B981]" /> : val}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
