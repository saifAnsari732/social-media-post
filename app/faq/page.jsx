import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import FaqExplorer from "@/components/public/FaqExplorer";

export const dynamic = "force-static";

export const metadata = {
  title: "FAQ & Help Center — Channels, Automation & Billing",
  description:
    "Find answers to common questions about Postflyr social media scheduling, OAuth 2.0 channel setup, copyright safety scanning, and Razorpay INR billing.",
  alternates: { canonical: "/faq" }
};

export default function FaqPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
      <PublicNavbar />
      <FaqExplorer />
      <PublicFooter />
    </div>
  );
}
