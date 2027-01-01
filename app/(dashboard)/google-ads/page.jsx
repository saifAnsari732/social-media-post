"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TableSkeleton } from "@/components/ui/Skeletons";
import {
  BarChart3,
  CheckCircle2,
  AlertCircle,
  Users,
  Eye,
  MousePointerClick,
  DollarSign,
  Plus,
  Download,
  ShieldCheck,
  Search,
  Link2,
  Layers,
  RefreshCw,
  ArrowRight
} from "lucide-react";

const GoogleAdsLogo = ({ className = "w-4 h-4" }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#FBBC05" d="M3.27 15.83L9.64 4.8a2.5 2.5 0 0 1 4.33 2.5L7.6 18.33a2.5 2.5 0 1 1-4.33-2.5z" />
    <path fill="#4285F4" d="M20.73 15.83L14.36 4.8a2.5 2.5 0 1 0-4.33 2.5l6.37 11.03a2.5 2.5 0 0 0 4.33-2.5z" />
    <circle fill="#34A853" cx="5.43" cy="17.08" r="2.5" />
  </svg>
);

async function get(path, signal) {
  const response = await fetch(`/api/google-ads/${path}`, { signal, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Google Ads request failed.");
  return data;
}

export default function GoogleAdsPage() {
  const [accounts, setAccounts] = useState(null);
  const [selected, setSelected] = useState("");
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [writing, setWriting] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setNotice(new URLSearchParams(window.location.search).get("message") || "");
    get("accounts", controller.signal)
      .then((data) => {
        setAccounts(data);
        const firstClient = (data?.items || []).find((a) => !a.manager);
        if (firstClient) setSelected(firstClient.id);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setLoading(true);
    setCampaigns([]);
    setError("");
    get(`campaigns?customer=${encodeURIComponent(selected)}`, controller.signal)
      .then((data) => setCampaigns(data.items || []))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selected, revision]);

  async function write(action, fields = {}) {
    setWriting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/google-ads/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer: selected, ...fields })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Google Ads request failed.");
      if (action === "create-campaign") {
        setNotice("Paused Search campaign created.");
        setRevision((value) => value + 1);
      } else {
        setNotice(`Imported ${data.imported} new lead form submissions.`);
      }
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setWriting(false);
    }
  }

  const totalImpressions = campaigns.reduce((s, r) => s + Number(r.metrics?.impressions || 0), 0);
  const totalClicks = campaigns.reduce((s, r) => s + Number(r.metrics?.clicks || 0), 0);
  const totalSpend = campaigns.reduce((s, r) => s + Number(r.metrics?.costMicros || 0) / 1000000, 0);
  const currencyCode = campaigns[0]?.customer?.currencyCode || "";

  const inputClass =
    "mt-1.5 block w-full rounded-xl border border-[#DCE4F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[13px] font-medium text-[#17172E] placeholder:text-[#98A2B3] focus:bg-white focus:border-[#1D4ED8] focus:outline-none transition-all";
  const labelClass = "block text-xs font-semibold text-[#17172E]";

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 font-sans">
      {/* 1. Hero Header Banner */}
      <header
        className="pf-page-header flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
      >
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/20 text-xs font-semibold text-white">
            <GoogleAdsLogo className="w-4 h-4" />
            <span>Google Ads API · 30-Day Performance</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white">
            Google Ads
          </h1>
          <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
            Campaign performance for the last 30 days, Search campaign creation in paused mode, and automated Google lead form ingestion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            href="/ad-leads"
            className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2.5 text-xs font-semibold text-white no-underline transition-all whitespace-nowrap"
          >
            <Users className="w-4 h-4" />
            <span>Manage ad lead forms &amp; submissions</span>
          </Link>

          {accounts?.mode === "service_account" ? (
            <span className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#1D4ED8] shadow-sm whitespace-nowrap">
              <ShieldCheck className="w-4 h-4 text-[#16A36A]" />
              <span>Service account connected</span>
            </span>
          ) : (
            <a
              className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-[#EFF6FF] px-5 py-2.5 text-[13px] font-semibold text-[#1D4ED8] shadow-sm no-underline transition-all whitespace-nowrap"
              href="/api/google-ads/connect"
            >
              <Link2 className="w-4 h-4" />
              <span>{accounts?.connected ? "Reconnect Google Ads" : "Connect Google Ads"}</span>
            </a>
          )}
        </div>
      </header>

      {/* Status & Error Alerts */}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs sm:text-[13px] font-medium text-emerald-800"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-[13px] font-medium text-rose-800"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Connection Diagnostics Strip (OAuth, Ads API Access, Customer Eligibility, Auth Mode) */}
      {accounts && (
        <div className="rounded-2xl border border-[#E9EAF3] bg-white p-4 shadow-card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${accounts.oauthConnected ? "bg-emerald-50 text-emerald-700 border-emerald-200" : accounts.reconnectRequired ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                OAuth: {accounts.oauthConnected ? "Connected" : accounts.reconnectRequired ? "Reconnect required" : "Not connected"}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${accounts.apiAccessAvailable ? "bg-emerald-50 text-emerald-700 border-emerald-200" : accounts.status === "api_access_denied" ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                Ads API Access: {accounts.apiAccessAvailable ? "Available" : accounts.status === "api_access_denied" ? "Approval required" : !accounts.oauthConnected ? "Connect to check" : "Unavailable"}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${accounts.customerAccessible ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                Customer Access: {accounts.customerAccessible ? "Accessible" : !accounts.oauthConnected ? "Connect to check" : "No client account"}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${accounts.developerTokenStatus === "rejected" ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-blue-50 text-blue-700 border-blue-200"}`}>
                Auth Mode: {accounts.developerTokenStatus === "rejected" ? "Developer token rejected" : accounts.developerTokenStatus === "configured" ? "Developer token + OAuth" : "Cloud project v26 access"}
              </span>
            </div>
            {accounts.oauthConnected && accounts.mode !== "service_account" && (
              <button
                type="button"
                disabled={writing}
                onClick={async () => {
                  if (!window.confirm("Disconnect Google Ads from this workspace? You can reconnect anytime.")) return;
                  setWriting(true);
                  setError("");
                  try {
                    const res = await fetch("/api/google-ads/disconnect", { method: "DELETE" });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(data.error || "Could not disconnect Google Ads.");
                    setAccounts({ connected: false, configured: true, status: "not_connected", oauthConnected: false, apiAccessAvailable: false, customerAccessible: false, developerTokenStatus: accounts.developerTokenStatus, reconnectRequired: false, items: [], inaccessibleCustomers: [] });
                    setSelected("");
                    setCampaigns([]);
                    setNotice("Google Ads disconnected.");
                  } catch (err) {
                    setError(err.message);
                  } finally {
                    setWriting(false);
                  }
                }}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                Disconnect Google Ads
              </button>
            )}
          </div>
          {accounts.message && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 font-medium">
              {accounts.message}
            </p>
          )}
          {Array.isArray(accounts.inaccessibleCustomers) && accounts.inaccessibleCustomers.length > 0 && (
            <p className="text-xs text-slate-600">
              Skipped {accounts.inaccessibleCustomers.length} inaccessible/disabled Ads customer(s):{" "}
              {accounts.inaccessibleCustomers.map((c) => c.id).join(", ")}.
            </p>
          )}
        </div>
      )}

      {/* 2. Customer Selector + KPI Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#667085]">
              Customer Account
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                accounts?.connected
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200/70"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  accounts?.connected ? "bg-emerald-600" : "bg-slate-400"
                }`}
              />
              {accounts?.connected ? "Connected" : "Disconnected"}
            </span>
          </div>

          {accounts?.connected ? (
            <label className={labelClass}>
              Google Ads customer
              <select
                className={inputClass}
                value={selected}
                disabled={writing}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Select an account</option>
                {(accounts.items || []).map(({ id, name, manager }) => (
                  <option key={id} value={id} disabled={manager}>
                    {name ? `${name} (${id})` : id}
                    {manager ? " · Manager" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-xs text-[#667085] py-2">
              {loading
                ? "Checking Google Ads connection..."
                : "Connect your Google Ads account or configure scoped service account access to manage campaigns."}
            </p>
          )}

          {selected && (
            <button
              type="button"
              disabled={writing}
              onClick={() => write("sync-leads")}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-[#17172E] transition-all cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Import lead form submissions</span>
            </button>
          )}
        </div>

        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            {
              label: "Campaigns",
              value: campaigns.length.toLocaleString(),
              sub: "Last 30 days",
              icon: Layers,
              colorBg: "bg-[#EFF6FF] text-[#1D4ED8]"
            },
            {
              label: "Impressions",
              value: totalImpressions.toLocaleString(),
              sub: "Search & Display",
              icon: Eye,
              colorBg: "bg-blue-50 text-blue-600"
            },
            {
              label: "Clicks",
              value: totalClicks.toLocaleString(),
              sub:
                totalImpressions > 0
                  ? `${((totalClicks / totalImpressions) * 100).toFixed(2)}% CTR`
                  : "No clicks yet",
              icon: MousePointerClick,
              colorBg: "bg-amber-50 text-[#F59E0B]"
            },
            {
              label: "Total Spend",
              value: `${totalSpend.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currencyCode}`.trim(),
              sub: "30-day total",
              icon: DollarSign,
              colorBg: "bg-emerald-50 text-[#16A36A]"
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

      {/* 3. Create Paused Search Campaign Builder */}
      {selected && (
        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E9EAF3] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                <Search className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold text-[#17172E]">
                  Create Paused Search Campaign
                </h2>
                <p className="text-xs text-[#667085]">
                  Build a Responsive Search campaign with keywords and budget in PAUSED status.
                </p>
              </div>
            </div>
          </div>

          <form
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const fields = new FormData(form);
              if (
                await write("create-campaign", {
                  name: fields.get("name"),
                  dailyBudget: fields.get("dailyBudget"),
                  creative: {
                    headlines: String(fields.get("headlines"))
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    descriptions: String(fields.get("descriptions"))
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    keywords: String(fields.get("keywords"))
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    finalUrl: fields.get("finalUrl"),
                    maxCpc: fields.get("maxCpc")
                  },
                  confirmNonPolitical: fields.has("confirmNonPolitical")
                })
              ) {
                form.reset();
              }
            }}
          >
            <label className={labelClass}>
              Search campaign name
              <input
                className={inputClass}
                name="name"
                maxLength={128}
                placeholder="e.g. Brand Exact Search 2026"
                required
              />
            </label>

            <label className={labelClass}>
              HTTPS landing page
              <input
                className={inputClass}
                name="finalUrl"
                type="url"
                placeholder="https://yourdomain.com/landing"
                required
              />
            </label>

            <label className={labelClass}>
              Daily budget in account currency
              <input
                className={inputClass}
                name="dailyBudget"
                inputMode="decimal"
                placeholder="e.g. 1000"
                required
              />
            </label>

            <label className={labelClass}>
              Maximum CPC in account currency
              <input
                className={inputClass}
                name="maxCpc"
                inputMode="decimal"
                placeholder="e.g. 25"
                required
              />
            </label>

            <label className={labelClass}>
              Headlines (3–15, one per line)
              <textarea
                className={inputClass}
                name="headlines"
                rows={4}
                placeholder={"Automate Your Social Growth\nStart Your 5-Day Free Trial\nMulti-Channel Publisher"}
                required
              />
            </label>

            <label className={labelClass}>
              Descriptions (2–4, one per line)
              <textarea
                className={inputClass}
                name="descriptions"
                rows={4}
                placeholder={"Schedule posts and capture leads across social channels.\nFast setup with official API integrations."}
                required
              />
            </label>

            <label className={`md:col-span-2 ${labelClass}`}>
              Phrase keywords (one per line)
              <textarea
                className={inputClass}
                name="keywords"
                rows={3}
                placeholder={"social media scheduler\ninstagram automation tool"}
                required
              />
            </label>

            <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-[#E9EAF3]">
              <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#17172E] cursor-pointer">
                <input
                  type="checkbox"
                  name="confirmNonPolitical"
                  className="w-4 h-4 rounded border-[#DCE4F0] text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  required
                />
                <span>No EU political advertising</span>
              </label>

              <button
                type="submit"
                disabled={writing}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{writing ? "Creating..." : "Create paused campaign"}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 4. Campaigns Performance Table */}
      <section className="rounded-2xl border border-[#E9EAF3] bg-white shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E9EAF3] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="text-base font-semibold text-[#17172E]">Campaign Performance</h2>
          </div>
          {loading && (
            <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Loading Google Ads…
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-4">
            <TableSkeleton rows={4} />
          </div>
        ) : !error && selected && !campaigns.length ? (
          <div className="p-10 text-center space-y-2">
            <BarChart3 className="w-8 h-8 text-[#98A2B3] mx-auto" />
            <p className="text-sm font-semibold text-[#17172E]">No campaigns returned for this period.</p>
            <p className="text-xs text-[#667085]">Create a paused Search campaign above to launch.</p>
          </div>
        ) : !selected && !loading ? (
          <div className="p-10 text-center space-y-3">
            <GoogleAdsLogo className="w-8 h-8 mx-auto" />
            <p className="text-sm font-semibold text-[#17172E]">
              {accounts?.connected ? "Select a customer account above" : "Connect Google Ads to inspect campaigns"}
            </p>
            {!accounts?.connected && accounts?.mode !== "service_account" && (
              <a
                href="/api/google-ads/connect"
                className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm no-underline transition-all"
              >
                <span>Connect Google Ads</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : (
          selected &&
          !!campaigns.length && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
                <thead>
                  <tr className="bg-[#F7F8FC] border-b border-[#E9EAF3] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                    {["Campaign", "Status", "Impressions", "Clicks", "Spend"].map((label, idx) => (
                      <th
                        className={`py-3 px-5 ${idx >= 2 ? "text-right" : ""}`}
                        key={label}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9EAF3]">
                  {campaigns.map((row) => (
                    <tr key={row.campaign.id} className="hover:bg-[#F7F8FC]/70 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-[#17172E]">
                        {row.campaign.name}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            row.campaign.status === "ENABLED"
                              ? "bg-emerald-50 text-[#16A36A] border border-emerald-200/70"
                              : "bg-amber-50 text-amber-700 border border-amber-200/70"
                          }`}
                        >
                          {row.campaign.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right text-[#667085]">
                        {Number(row.metrics?.impressions || 0).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-5 text-right text-[#667085]">
                        {Number(row.metrics?.clicks || 0).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-5 text-right font-semibold text-[#17172E]">
                        {(Number(row.metrics?.costMicros || 0) / 1000000).toLocaleString(
                          undefined,
                          { maximumFractionDigits: 2 }
                        )}{" "}
                        {row.customer?.currencyCode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>
    </div>
  );
}
