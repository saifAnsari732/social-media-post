"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import MetaLeadAdBuilder from "@/components/marketing/MetaLeadAdBuilder";
import { TableSkeleton } from "@/components/ui/Skeletons";
import {
  Megaphone,
  TrendingUp,
  Eye,
  MousePointerClick,
  DollarSign,
  Plus,
  Users,
  Link2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Layers,
  Target,
  BarChart3
} from "lucide-react";

const MetaLogo = ({ className = "w-5 h-5" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.92 5.25c-2.06 0-3.6 1.38-4.92 3.16-1.32-1.78-2.86-3.16-4.92-3.16C3.94 5.25 1.5 8.17 1.5 12.1c0 3.74 2.13 6.65 5.18 6.65 2.02 0 3.55-1.08 5.32-3.59 1.77 2.51 3.3 3.59 5.32 3.59 3.05 0 5.18-2.91 5.18-6.65 0-3.93-2.44-6.85-5.58-6.85zm-9.84 11.1c-1.69 0-3.18-1.81-3.18-4.25 0-2.55 1.48-4.45 3.18-4.45 1.42 0 2.66 1.25 3.85 3.06-.99 1.49-2.29 3.64-3.85 5.64zm9.84 0c-1.56-2-2.86-4.15-3.85-5.64 1.19-1.81 2.43-3.06 3.85-3.06 1.7 0 3.18 1.9 3.18 4.45 0 2.44-1.49 4.25-3.18 4.25z" />
  </svg>
);

export default function MetaAdsPage() {
  const [accounts, setAccounts] = useState([]);
  const [selected, setSelected] = useState("");
  const [campaigns, setCampaigns] = useState([]);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);

  useEffect(() => {
    const errParam = new URLSearchParams(window.location.search).get("error") || "";
    if (errParam) {
      setIsError(true);
      setMessage(errParam);
    }
    fetch("/api/ads/accounts", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load Meta ad accounts.");
        const list = data.accounts || [];
        setAccounts(list);
        if (list.length > 0 && !selected) {
          setSelected(list[0].id);
        }
      })
      .catch((error) => {
        setIsError(true);
        setMessage(error.message);
      });
  }, []);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setLoadingCampaigns(true);
    fetch(`/api/ads/campaigns?accountId=${encodeURIComponent(selected)}`, {
      signal: controller.signal
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load Meta campaigns.");
        setCampaigns(data.campaigns || []);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setIsError(true);
          setMessage(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCampaigns(false);
      });
    return () => controller.abort();
  }, [selected]);

  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const response = await fetch("/api/ads/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: selected,
          name: fields.get("name"),
          objective: fields.get("objective"),
          specialAdCategories: [fields.get("category")]
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Campaign creation failed.");
      setCampaigns((current) => [
        data.campaign,
        ...current.filter((item) => item.id !== data.campaign.id)
      ]);
      setIsError(false);
      setMessage("Paused Meta campaign created.");
      form.reset();
    } catch (error) {
      setIsError(true);
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const activeAccount = accounts.find((a) => a.id === selected) || null;
  const totalSpend = campaigns.reduce((acc, c) => acc + (Number(c.spent) || 0), 0);
  const totalImpressions = campaigns.reduce((acc, c) => acc + (Number(c.impressions) || 0), 0);
  const totalClicks = campaigns.reduce((acc, c) => acc + (Number(c.clicks) || 0), 0);
  const activeCount = campaigns.filter((c) => c.status === "ACTIVE").length;

  const inputClass =
    "mt-1.5 block w-full rounded-xl border border-[#DCE4F0] bg-[#F8FAFC] px-3.5 py-2.5 pr-8 text-[13px] font-medium text-[#17172E] focus:bg-white focus:border-[#1D4ED8] focus:outline-none transition-all";

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 font-sans">
      {/* 1. Hero Header Banner */}
      <header
        className="relative overflow-hidden rounded-2xl p-6 sm:p-7 text-white shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
        style={{ background: "linear-gradient(110deg, #1E3A8A, #3B5BDB, #1D4ED8)" }}
      >
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/20 text-xs font-semibold text-white/95">
            <MetaLogo className="w-4 h-4" />
            <span>Meta Marketing API · Live Ad Accounts</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white">
            Meta Ads Manager
          </h1>
          <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
            Monitor live Facebook &amp; Instagram ad spend, launch paused campaigns, build Instant Lead Ads, and track real ROAS across connected ad accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            href="/ad-leads"
            className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2.5 text-xs font-semibold text-white no-underline transition-all whitespace-nowrap"
          >
            <Users className="w-4 h-4" />
            <span>Ad Leads</span>
          </Link>
          <a
            href="/api/auth/connect/meta_ads?returnTo=/ads"
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-[#EFF6FF] px-5 py-2.5 text-[13px] font-semibold text-[#1D4ED8] shadow-sm no-underline transition-all whitespace-nowrap"
          >
            <Link2 className="w-4 h-4" />
            <span>{accounts.length > 0 ? "Reconnect Meta Ads" : "Connect Meta Ads"}</span>
          </a>
        </div>
      </header>

      {/* Status / Error Banner */}
      {message && (
        <div
          role={isError ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-2xl border p-4 text-xs sm:text-[13px] font-medium ${
            isError
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          {isError ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          )}
          <span>{message}</span>
        </div>
      )}

      {/* 2. Ad Account Selector + Live KPI Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#667085]">
              Active Ad Account
            </span>
            {activeAccount && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200/70">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                {activeAccount.status || "Active"}
              </span>
            )}
          </div>
          <label className="block text-xs font-semibold text-[#17172E]">
            Ad account
            <select
              className={inputClass}
              value={selected}
              disabled={busy}
              onChange={(event) => {
                setSelected(event.target.value);
                setCampaigns([]);
                setMessage("");
                setIsError(false);
              }}
            >
              <option value="">Select an account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.id})
                </option>
              ))}
            </select>
          </label>
          <div className="text-[11px] text-[#667085] flex items-center justify-between pt-1">
            <span>{accounts.length} connected account(s)</span>
            {activeAccount?.currency && (
              <span className="font-semibold text-[#17172E]">Currency: {activeAccount.currency}</span>
            )}
          </div>
        </div>

        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            {
              label: "Total Campaigns",
              value: campaigns.length.toLocaleString(),
              sub: `${activeCount} Active`,
              icon: Layers,
              colorBg: "bg-[#EFF6FF] text-[#1D4ED8]"
            },
            {
              label: "Campaign Spend",
              value: `${activeAccount?.currency || ""} ${totalSpend.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim(),
              sub: "Live insights",
              icon: DollarSign,
              colorBg: "bg-emerald-50 text-[#16A36A]"
            },
            {
              label: "Impressions",
              value: totalImpressions.toLocaleString(),
              sub: "Across selected account",
              icon: Eye,
              colorBg: "bg-blue-50 text-blue-600"
            },
            {
              label: "Total Clicks",
              value: totalClicks.toLocaleString(),
              sub: totalImpressions > 0 ? `${((totalClicks / totalImpressions) * 100).toFixed(2)}% avg CTR` : "No clicks yet",
              icon: MousePointerClick,
              colorBg: "bg-amber-50 text-[#F59E0B]"
            }
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-2xl border border-[#E9EAF3] bg-white p-4 sm:p-5 shadow-card flex flex-col justify-between"
            >
              <div className={`w-10 h-10 rounded-xl ${kpi.colorBg} flex items-center justify-center mb-3`}>
                <kpi.icon className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] font-medium text-[#667085] block">{kpi.label}</span>
                <div className="text-lg sm:text-xl font-bold text-[#17172E] tracking-tight mt-0.5 truncate">
                  {kpi.value}
                </div>
                <span className="text-[11px] text-[#98A2B3] block mt-0.5">{kpi.sub}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Empty State when no ad account connected / selected */}
      {!selected && (
        <section className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 sm:p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center mx-auto">
            <MetaLogo className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-[#17172E]">
              {accounts.length === 0 ? "No Meta Ad Account Connected" : "Select a Meta Ad Account"}
            </h2>
            <p className="text-xs sm:text-[13px] text-[#667085] leading-relaxed">
              {accounts.length === 0
                ? "Connect your Meta Business account to load live campaigns, create paused Lead Gen campaigns, and import instant form submissions."
                : "Choose an ad account from the dropdown above to inspect campaigns and build lead ads."}
            </p>
          </div>
          {accounts.length === 0 && (
            <div className="pt-1">
              <a
                href="/api/auth/connect/meta_ads?returnTo=/ads"
                className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm no-underline transition-all"
              >
                <MetaLogo className="w-4 h-4" />
                <span>Connect Meta Ad Account</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </section>
      )}

      {/* 3. Create Paused Campaign Form */}
      {selected && (
        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#E9EAF3] pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                <Target className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#17172E]">Create Paused Campaign</h2>
                <p className="text-xs text-[#667085]">
                  Campaigns always launch in PAUSED state so you can review budgets and creatives safely.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={create} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <label className="md:col-span-4 block text-xs font-semibold text-[#17172E]">
              Campaign name
              <input
                className={inputClass}
                name="name"
                placeholder="e.g. Festive Lead Generation"
                required
              />
            </label>

            <label className="md:col-span-3 block text-xs font-semibold text-[#17172E]">
              Objective
              <select className={inputClass} name="objective">
                {["Awareness", "Traffic", "Engagement", "Leads", "App promotion", "Sales"].map(
                  (value) => (
                    <option key={value}>{value}</option>
                  )
                )}
              </select>
            </label>

            <label className="md:col-span-3 block text-xs font-semibold text-[#17172E]">
              Special ad category
              <select className={inputClass} name="category" required defaultValue="">
                <option value="">Select category</option>
                {[
                  "NONE",
                  "CREDIT",
                  "EMPLOYMENT",
                  "HOUSING",
                  "ISSUES_ELECTIONS_POLITICS",
                  "FINANCIAL_PRODUCTS_SERVICES"
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Create paused campaign</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 4. Meta Lead Ad Builder */}
      {selected && <MetaLeadAdBuilder key={selected} accountId={selected} campaigns={campaigns} />}

      {/* 5. Campaigns Performance Table */}
      {selected && (
        <section className="rounded-2xl border border-[#E9EAF3] bg-white shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E9EAF3] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-base font-semibold text-[#17172E]">Campaigns</h2>
            </div>
            <span className="text-xs font-medium text-[#667085]">
              {loadingCampaigns ? "Syncing..." : `${campaigns.length} campaign(s)`}
            </span>
          </div>

          {loadingCampaigns ? (
            <div className="p-4">
              <TableSkeleton rows={4} />
            </div>
          ) : campaigns.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="text-sm font-semibold text-[#17172E]">No campaigns found for this account</p>
              <p className="text-xs text-[#667085]">Create a paused campaign above to get started.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                <thead>
                  <tr className="bg-[#F7F8FC] border-b border-[#E9EAF3] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                    <th className="py-3 px-5">Campaign</th>
                    <th className="py-3 px-4">Objective</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Daily Budget</th>
                    <th className="py-3 px-4 text-right">Spent</th>
                    <th className="py-3 px-4 text-right">Impressions</th>
                    <th className="py-3 px-4 text-right">Clicks</th>
                    <th className="py-3 px-5 text-right">CTR / ROAS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9EAF3]">
                  {campaigns.map((campaign) => (
                    <tr key={campaign.id} className="hover:bg-[#F7F8FC]/70 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-[#17172E]">{campaign.name}</td>
                      <td className="py-3.5 px-4 text-[#667085]">{campaign.objective || "—"}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            campaign.status === "ACTIVE"
                              ? "bg-emerald-50 text-[#16A36A] border border-emerald-200/70"
                              : "bg-amber-50 text-amber-700 border border-amber-200/70"
                          }`}
                        >
                          {campaign.status || "PAUSED"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium text-[#17172E]">
                        {campaign.dailyBudget != null ? Number(campaign.dailyBudget).toLocaleString() : "—"}
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium text-[#17172E]">
                        {campaign.spent != null ? Number(campaign.spent).toLocaleString() : "—"}
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#667085]">
                        {campaign.impressions != null ? Number(campaign.impressions).toLocaleString() : "—"}
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#667085]">
                        {campaign.clicks != null ? Number(campaign.clicks).toLocaleString() : "—"}
                      </td>
                      <td className="py-3.5 px-5 text-right font-semibold text-[#1D4ED8]">
                        {campaign.ctr || "—"}{campaign.roas ? ` · ${campaign.roas}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
