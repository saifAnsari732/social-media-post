import AccountsClient from "./AccountsClient";
import { getServerSessionContext, getSsrAccounts } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Social Channels",
  robots: { index: false, follow: false }
};

export default async function AccountsPage() {
  const ctx = await getServerSessionContext();
  const initialAccounts = ctx ? await getSsrAccounts(ctx.userId, ctx.organizationId) : [];
  return <AccountsClient initialAccounts={initialAccounts} />;
}
