import { PublicNavbar, PublicFooter } from "@/components/landing/PublicShell";
import ChannelsExplorer from "@/components/public/ChannelsExplorer";

export const dynamic = "force-static";

export const metadata = {
  title: "Supported Social Channels — Meta, YouTube, LinkedIn, X, Threads & Pinterest",
  description:
    "Connect Instagram Professional, Facebook Pages, YouTube Channels & Shorts, LinkedIn, X (Twitter), Threads, Pinterest, and Google Business Profile via official OAuth 2.0.",
  alternates: { canonical: "/channels" }
};

export default function ChannelsPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
      <PublicNavbar />
      <ChannelsExplorer />
      <PublicFooter />
    </div>
  );
}
