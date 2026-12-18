import AccountsClient from "./AccountsClient";
import { getServerUserId, getSsrAccounts } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Social Channels",
  robots: { index: false, follow: false }
};

export default async function AccountsPage() {
  const userId = await getServerUserId();
  const initialAccounts = await getSsrAccounts(userId);
  return <AccountsClient initialAccounts={initialAccounts} />;
}
