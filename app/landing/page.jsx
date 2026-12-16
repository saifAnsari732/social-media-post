import SaaSLandingPage from "@/components/landing/SaaSLandingPage";

export const dynamic = "force-static";

export const metadata = {
  title: "Platform Overview & Pricing",
  description:
    "Explore Postfly's AI social media scheduler, copyright risk scanner, Google Business Profile AI agent, and flexible SaaS plans.",
  alternates: { canonical: "/landing" }
};

export default function LandingPageRoute() {
  return <SaaSLandingPage />;
}
