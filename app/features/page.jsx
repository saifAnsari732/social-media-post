import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import FeaturesExplorer from "@/components/public/FeaturesExplorer";

export const dynamic = "force-static";

export const metadata = {
  title: "Features — Multi-Channel Publishing, Content Studio & Analytics",
  description:
    "Explore all Postflyr capabilities: 1-click publishing across 7+ networks, Gemini Content Studio, pre-flight copyright scanner, auto-reply DM/comment rules, unified inbox, and analytics.",
  alternates: { canonical: "/features" }
};

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
      <PublicNavbar />
      <FeaturesExplorer />
      <PublicFooter />
    </div>
  );
}
