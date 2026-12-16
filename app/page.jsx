import SaaSLandingPage from "@/components/landing/SaaSLandingPage";

export const dynamic = "force-static";

export const metadata = {
  title: "Postflyr — Social Media Management, Multi-Channel Publisher & Automation SaaS",
  description:
    "Automate social media publishing, content creation, copyright scanning, DM/comment auto-replies, and unified analytics across 7+ platforms in one multi-tenant workspace.",
  alternates: { canonical: "/" }
};

export default function RootHomePage() {
  return <SaaSLandingPage />;
}
