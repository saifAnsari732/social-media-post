import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import AutomationSimulator from "@/components/public/AutomationSimulator";

export const dynamic = "force-static";

export const metadata = {
  title: "Automation Engine — Auto-Reply Rules & Copyright Scanner",
  description:
    "Automate Instagram & Facebook comment replies, private DMs, Google Business reviews, and pre-flight copyright risk scanning across your social channels.",
  alternates: { canonical: "/automation" }
};

export default function AutomationPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
      <PublicNavbar />
      <AutomationSimulator />
      <PublicFooter />
    </div>
  );
}
