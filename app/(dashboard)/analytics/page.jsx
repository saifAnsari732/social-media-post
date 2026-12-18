import AnalyticsClient from "./AnalyticsClient";
import { getServerUserId, getSsrAnalytics } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Analytics & Insights",
  robots: { index: false, follow: false }
};

export default async function AnalyticsPage() {
  const userId = await getServerUserId();
  const initialData = await getSsrAnalytics(userId);
  return <AnalyticsClient initialData={initialData} />;
}
