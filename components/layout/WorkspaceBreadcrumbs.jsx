"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

const sections = {
  dashboard: ["Workspace", "Overview"], posts: ["Publishing", "Posts"], publisher: ["Publishing", "Composer"],
  calendar: ["Publishing", "Calendar"], accounts: ["Publishing", "Social channels"], media: ["Publishing", "Media library"],
  templates: ["Publishing", "Templates"], inbox: ["Engagement", "Inbox"], comments: ["Engagement", "Comments"],
  rules: ["Engagement", "Automation rules"], social: ["Engagement", "Meta workspace"],
  analytics: ["Marketing", "Analytics"], "ai-marketing": ["Marketing", "AI marketing"], "ai-assistant": ["Marketing", "AI assistant"],
  ads: ["Marketing", "Meta Ads"], "google-ads": ["Marketing", "Google Ads"], "ad-leads": ["Marketing", "Ad leads"],
  crm: ["Marketing", "Lead CRM"], "lead-automation": ["Marketing", "Lead automation"], gmb: ["Marketing", "Google Business"],
  "business-profile": ["Marketing", "Business profile"], "content-safety": ["Publishing", "Content safety"],
  team: ["Administration", "Team"], billing: ["Administration", "Billing"], settings: ["Administration", "Settings"],
  profile: ["Administration", "Profile"], admin: ["Administration", "Admin"], tenants: ["Administration", "Tenants"],
  revenue: ["Administration", "Revenue"], coupons: ["Administration", "Coupons"], ledger: ["Administration", "Ledger"],
  "webhook-logs": ["Administration", "Webhook logs"]
};
export default function WorkspaceBreadcrumbs() {
  const path = usePathname();
  const section = sections[path.split("/")[1]];
  if (!section || path === "/dashboard") return null;
  return <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
    <Link href="/dashboard" className="hover:text-blue-700">Workspace</Link>
    <ChevronRight size={14} aria-hidden="true"/><span>{section[0]}</span>
    <ChevronRight size={14} aria-hidden="true"/><span aria-current="page" className="text-slate-900">{section[1]}</span>
  </nav>;
}
