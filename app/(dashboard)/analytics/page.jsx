import AnalyticsClient from "./AnalyticsClient";
import { getServerSessionContext, getSsrAnalytics } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Analytics & Insights",
  robots: { index: false, follow: false }
};

export default async function AnalyticsPage() {
  const ctx = await getServerSessionContext();
  const initialData = ctx ? await getSsrAnalytics(ctx.userId, ctx.organizationId) : null;
  return <AnalyticsClient initialData={initialData} />;
}
