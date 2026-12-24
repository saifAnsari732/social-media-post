import BillingClient from "./BillingClient";
import { getServerUserId, getSsrBilling } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Billing & Plans",
  robots: { index: false, follow: false }
};

export default async function BillingPage() {
  const userId = await getServerUserId({ allowExpired: true });
  const initialBilling = await getSsrBilling(userId);
  return <BillingClient initialBilling={initialBilling} />;
}
