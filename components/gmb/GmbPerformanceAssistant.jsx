"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  Download,
  Link2,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbConfirmModal, GmbEmptyState, GmbSkeleton, GmbStatusBadge } from "./GmbStatusBadge";

function calcDelta(curr, prev) {
  const c = Number(curr || 0);
  const p = Number(prev || 0);
  if (p === 0) return c > 0 ? "+100%" : "0%";
  const pct = Math.round(((c - p) / p) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

export function GmbPerformancePanel({ locations = [], selectedLocationId, onSelectLocation }) {
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(false);
  const [perfData, setPerfData] = useState(null);
  const [multiData, setMultiData] = useState([]);

  async function loadPerformance(locId = selectedLocationId, rangeDays = days) {
    setLoading(true);
    try {
      const [singleRes, multiRes] = await Promise.all([
        locId
          ? fetch("/api/gmb", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "get_performance", locationId: locId, days: rangeDays, compare: true, live: true })
            })
          : Promise.resolve(null),
        fetch("/api/gmb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "get_performance", live: false })
        })
      ]);
      if (singleRes) {
        const d = await singleRes.json();
        setPerfData(d);
      }
      if (multiRes?.ok) {
        const m = await multiRes.json();
        setMultiData(m.locations || []);
      }
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    if (locations.length) loadPerformance(selectedLocationId || locations[0]?.locationId, days);
  }, [selectedLocationId, days, locations.length]);

  function exportCsv() {
    const daily = perfData?.current?.daily || [];
    if (!daily.length) {
      toast.error("No real Google performance rows available to export.");
      return;
    }
    const headers = [
      "Date",
      "Desktop_Search",
      "Mobile_Search",
      "Desktop_Maps",
      "Mobile_Maps",
      "Website_Clicks",
      "Call_Clicks",
      "Direction_Requests"
    ];
    const rows = daily.map((r) =>
      [
        r.date,
        r.BUSINESS_IMPRESSIONS_DESKTOP_SEARCH || 0,
        r.BUSINESS_IMPRESSIONS_MOBILE_SEARCH || 0,
        r.BUSINESS_IMPRESSIONS_DESKTOP_MAPS || 0,
        r.BUSINESS_IMPRESSIONS_MOBILE_MAPS || 0,
        r.WEBSITE_CLICKS || 0,
        r.CALL_CLICKS || 0,
        r.BUSINESS_DIRECTION_REQUESTS || 0
      ].join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gbp-performance-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!locations.length) {
    return (
      <GmbEmptyState
        icon={BarChart3}
        title="No Business Locations Connected for Analytics"
        description="Connect and sync a Google Business Profile location to view real Google Search/Maps impressions, calls, website clicks, and direction requests."
      />
    );
  }

  const totals = perfData?.current?.totals || null;
  const prevTotals = perfData?.previous?.totals || null;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedLocationId || locations[0]?.locationId || ""}
            onChange={(e) => onSelectLocation?.(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          >
            {locations.map((l) => (
              <option key={l.locationId} value={l.locationId}>
                {l.title}
              </option>
            ))}
          </select>
          <div className="flex rounded-lg border border-slate-300 overflow-hidden text-xs font-semibold">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-2 cursor-pointer ${days === d ? "bg-blue-700 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadPerformance(selectedLocationId || locations[0]?.locationId, days)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {perfData?.freshness && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <span>{perfData.freshness.reportingDelayNote}</span>
          <span>
            Source: <strong>{perfData.source}</strong>
            {perfData.freshness.syncedAt ? ` · Updated ${new Date(perfData.freshness.syncedAt).toLocaleString()}` : ""}
          </span>
        </div>
      )}

      {loading ? (
        <GmbSkeleton rows={3} />
      ) : !totals ? (
        <GmbEmptyState
          icon={BarChart3}
          title="Performance Metrics Currently Unavailable"
          description={
            perfData?.providerError ||
            "Google Business Profile Performance API has not returned metrics for this location yet. Postflyr never displays fabricated numbers."
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: "Search Impressions", key: "SEARCH_IMPRESSIONS" },
              { label: "Maps Impressions", key: "MAPS_IMPRESSIONS" },
              { label: "Website Clicks", key: "WEBSITE_CLICKS" },
              { label: "Call Clicks", key: "CALL_CLICKS" },
              { label: "Direction Requests", key: "BUSINESS_DIRECTION_REQUESTS" }
            ].map((m) => (
              <div key={m.key} className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-semibold text-slate-500">{m.label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{Number(totals[m.key] || 0).toLocaleString()}</p>
                {prevTotals && (
                  <p className="text-xs text-blue-700 font-semibold mt-1">
                    {calcDelta(totals[m.key], prevTotals[m.key])} vs prev {days}d
                  </p>
                )}
              </div>
            ))}
          </div>

          {perfData?.keywords?.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Top Local Search Keywords (Monthly Google Impressions)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {perfData.keywords.slice(0, 15).map((kw, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate">{kw.keyword}</span>
                    <span className="font-bold text-blue-700 shrink-0 ml-2">
                      {kw.isThreshold ? `<${kw.impressions}` : kw.impressions.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {multiData.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 overflow-x-auto">
          <h3 className="text-sm font-bold text-slate-900">Multi-Location 30-Day Summary</h3>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Search</th>
                <th className="px-3 py-2">Maps</th>
                <th className="px-3 py-2">Website</th>
                <th className="px-3 py-2">Calls</th>
                <th className="px-3 py-2">Directions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {multiData.map((row) => (
                <tr key={row.locationId}>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{row.locationTitle || row.locationId}</td>
                  <td className="px-3 py-2.5">{Number(row.totals?.SEARCH_IMPRESSIONS || 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5">{Number(row.totals?.MAPS_IMPRESSIONS || 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5">{Number(row.totals?.WEBSITE_CLICKS || 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5">{Number(row.totals?.CALL_CLICKS || 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5">{Number(row.totals?.BUSINESS_DIRECTION_REQUESTS || 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const AI_TASKS = [
  { id: "description", label: "Business Description" },
  { id: "keywords", label: "Local Keywords" },
  { id: "categories", label: "Category Ideas" },
  { id: "completeness", label: "Profile Completeness" },
  { id: "content_ideas", label: "Local Content Ideas" },
  { id: "monthly_calendar", label: "Monthly Post Calendar" },
  { id: "offer_event_draft", label: "Offer / Event Draft" },
  { id: "consistency_check", label: "NAP Consistency Check" },
  { id: "localize", label: "Multi-Language Copy" },
  { id: "performance_summary", label: "Performance Summary" },
  { id: "next_actions", label: "Suggested Next Actions" }
];

export function GmbAssistantPanel({ locations = [], selectedLocationId, aiProvider }) {
  const [locId, setLocId] = useState(selectedLocationId || locations[0]?.locationId || "");
  const [language, setLanguage] = useState("English");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState(null);
  const [confirmProposal, setConfirmProposal] = useState(null);

  async function runTask(taskId, customPrompt = "") {
    setBusy(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ai_assistant",
          task: taskId,
          locationId: locId || undefined,
          language,
          prompt: customPrompt || prompt
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI assistant request failed.");
      setResponse(data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function executeApprovedProposal() {
    if (!confirmProposal?.action) return;
    setBusy(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...confirmProposal, approved: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to execute approved change.");
      toast.success("Approved change applied to Google Business Profile.");
      setConfirmProposal(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">AI Local Business Assistant</h3>
              <p className="text-xs text-slate-500">
                Grounded strictly in authorized workspace data. Proposed changes require explicit approval before execution.
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800">
            Provider: {aiProvider?.provider || "built-in"} ({aiProvider?.mode || "deterministic"})
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={locId}
            onChange={(e) => setLocId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Workspace-wide context</option>
            {locations.map((l) => (
              <option key={l.locationId} value={l.locationId}>
                {l.title}
              </option>
            ))}
          </select>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          >
            {["English", "Hindi", "Spanish", "French", "German", "Arabic", "Portuguese"].map((lang) => (
              <option key={lang} value={lang}>
                Output Language: {lang}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          {AI_TASKS.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={busy}
              onClick={() => runTask(t.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3 h-3 text-blue-700" />
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && prompt.trim() && runTask("chat", prompt)}
            placeholder="Ask about your profile completeness, local offers, reviews, or seasonal updates..."
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
          />
          <button
            type="button"
            disabled={busy || !prompt.trim()}
            onClick={() => runTask("chat", prompt)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {busy ? "Thinking..." : "Ask AI"}
          </button>
        </div>
      </div>

      {response && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">Assistant Output ({response.task})</h4>
            <span className="text-xs text-slate-500">
              {response.aiProvider?.provider} · {response.aiProvider?.model}
            </span>
          </div>
          {response.summary && <p className="text-sm text-slate-800 font-medium">{response.summary}</p>}
          {response.answer && <p className="text-sm text-slate-700 whitespace-pre-wrap">{response.answer}</p>}
          {response.draftDescription && (
            <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200 text-sm text-slate-800">
              <p className="text-xs font-semibold text-blue-800 mb-1">Draft Description ({response.draftDescription.length}/750 chars)</p>
              {response.draftDescription}
            </div>
          )}
          <pre className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 overflow-x-auto max-h-80">
            {JSON.stringify(
              {
                ...(response.keywords ? { keywords: response.keywords } : {}),
                ...(response.ideas ? { ideas: response.ideas } : {}),
                ...(response.calendar ? { calendar: response.calendar } : {}),
                ...(response.draftPost ? { draftPost: response.draftPost } : {}),
                ...(response.completeness ? { completenessScore: response.completeness.score, missing: response.completeness.missingRecommendations } : {}),
                ...(response.consistency ? { consistency: response.consistency } : {}),
                ...(response.measuredMetrics ? { measuredMetrics: response.measuredMetrics } : {}),
                ...(response.recommendations ? { recommendations: response.recommendations } : {}),
                ...(response.suggestedNextActions ? { suggestedNextActions: response.suggestedNextActions } : {})
              },
              null,
              2
            )}
          </pre>
          {response.proposedAction && (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-amber-50 border border-amber-200">
              <span className="text-xs font-semibold text-amber-900">
                Proposed write action ({response.proposedAction.action}) requires your explicit approval.
              </span>
              <button
                type="button"
                onClick={() => setConfirmProposal(response.proposedAction)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                Review & Approve Action
              </button>
            </div>
          )}
          {response.disclaimer && <p className="text-[11px] text-slate-500">{response.disclaimer}</p>}
        </div>
      )}

      <GmbConfirmModal
        open={Boolean(confirmProposal)}
        title="Approve AI-Proposed Action"
        description="Review the exact parameters below before applying this change to Google Business Profile."
        details={confirmProposal}
        confirmLabel="Approve & Execute"
        busy={busy}
        onCancel={() => setConfirmProposal(null)}
        onConfirm={executeApprovedProposal}
      />
    </div>
  );
}

export function GmbSyncLogsPanel({ syncJobs = [], auditLogs = [], onSyncNow, onRefresh }) {
  const [retrying, setRetrying] = useState("");

  async function handleRetry(jobId) {
    setRetrying(jobId);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_sync_job", jobId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not re-queue job.");
      toast.success("Dead-letter sync job re-queued for execution.");
      onRefresh?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRetrying("");
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Background Sync Jobs</h3>
            <p className="text-xs text-slate-500">Worker leases, exponential backoff, partial failure reporting, and dead-letter recovery.</p>
          </div>
          <button
            type="button"
            onClick={onSyncNow}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Trigger Full Sync
          </button>
        </div>
        {syncJobs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No background sync jobs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Job ID</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Attempts</th>
                  <th className="px-3 py-2">Error / Notes</th>
                  <th className="px-3 py-2">Updated</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncJobs.map((j) => (
                  <tr key={j.jobId}>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{j.jobId}</td>
                    <td className="px-3 py-2.5"><GmbStatusBadge status={j.status} /></td>
                    <td className="px-3 py-2.5">{j.attempts || 0}/{j.maxAttempts || 5}</td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-xs truncate">{j.error || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-500">{j.updatedAt ? new Date(j.updatedAt).toLocaleString() : "—"}</td>
                    <td className="px-3 py-2.5">
                      {(j.status === "dead" || j.status === "partial") && (
                        <button
                          type="button"
                          disabled={retrying === j.jobId}
                          onClick={() => handleRetry(j.jobId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-700 text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Activity className="w-4 h-4 text-blue-700" />
          Security & Change Audit Log ({auditLogs.length})
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No GBP audit events yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Location</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((a) => (
                  <tr key={a.auditId}>
                    <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">{a.createdAt ? new Date(a.createdAt).toLocaleString() : ""}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{a.action}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{a.locationId || "—"}</td>
                    <td className="px-3 py-2.5"><GmbStatusBadge status={a.status} /></td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-sm truncate">{a.error || JSON.stringify(a.after || a.metadata || {})}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function GmbSettingsPanel({ settings, accounts = [], scopeSeparation, onSaved }) {
  const [form, setForm] = useState({
    notifyOnNewReviews: settings?.notifyOnNewReviews !== false,
    autoSyncEnabled: settings?.autoSyncEnabled !== false,
    defaultLanguageCode: settings?.defaultLanguageCode || "en",
    defaultRegionCode: settings?.defaultRegionCode || "US",
    pubsubTopic: settings?.pubsubTopic || ""
  });
  const [saving, setSaving] = useState(false);

  // Google Ads Linking (18.9)
  const [adsCustomers, setAdsCustomers] = useState([]);
  const [adsConnected, setAdsConnected] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [adsLinks, setAdsLinks] = useState([]);
  const [linkPreview, setLinkPreview] = useState(null);
  const [adsLoading, setAdsLoading] = useState(false);

  useEffect(() => {
    fetch("/api/google-ads/accounts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.connected && Array.isArray(data.items)) {
          setAdsConnected(true);
          const clients = data.items.filter((c) => !c.manager);
          setAdsCustomers(clients);
          if (clients[0]?.id) setSelectedCustomer(clients[0].id);
        }
      })
      .catch(() => {});
  }, []);

  async function loadAdsLinks(custId = selectedCustomer) {
    if (!custId) return;
    setAdsLoading(true);
    try {
      const res = await fetch(`/api/google-ads/gbp-links?customer=${encodeURIComponent(custId)}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) setAdsLinks(data.links || []);
    } catch {}
    setAdsLoading(false);
  }

  async function previewAdsLink() {
    if (!selectedCustomer) return;
    setAdsLoading(true);
    try {
      const res = await fetch("/api/google-ads/link-gbp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: selectedCustomer,
          gmbAccountDbId: accounts[0]?.id,
          previewOnly: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not preview Google Ads link.");
      setLinkPreview(data.preview);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAdsLoading(false);
    }
  }

  async function confirmAdsLink() {
    if (!selectedCustomer || !linkPreview) return;
    setAdsLoading(true);
    try {
      const res = await fetch("/api/google-ads/link-gbp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: selectedCustomer,
          gmbAccountDbId: accounts[0]?.id,
          businessAccountId: linkPreview.businessAccountId,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to link GBP to Google Ads.");
      toast.success("Google Business Profile linked to Google Ads customer account.");
      setLinkPreview(null);
      await loadAdsLinks(selectedCustomer);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAdsLoading(false);
    }
  }

  async function handleSaveSettings() {
    setSaving(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_settings", ...form })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save settings.");
      toast.success("Google Business Profile workspace settings saved.");
      onSaved?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Workspace GBP Settings */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">Workspace GBP Preferences</h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSettings}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.notifyOnNewReviews}
              onChange={(e) => setForm({ ...form, notifyOnNewReviews: e.target.checked })}
            />
            <span className="text-xs font-medium text-slate-800">Notify workspace members when new unanswered or low-star reviews arrive</span>
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoSyncEnabled}
              onChange={(e) => setForm({ ...form, autoSyncEnabled: e.target.checked })}
            />
            <span className="text-xs font-medium text-slate-800">Enable scheduled incremental background sync</span>
          </label>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Default Region (ISO 2-letter)</label>
            <input
              type="text"
              maxLength={2}
              value={form.defaultRegionCode}
              onChange={(e) => setForm({ ...form, defaultRegionCode: e.target.value.toUpperCase() })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Google Cloud Pub/Sub Notification Topic (optional)</label>
            <input
              type="text"
              value={form.pubsubTopic}
              onChange={(e) => setForm({ ...form, pubsubTopic: e.target.value })}
              placeholder="projects/your-project/topics/gbp-events"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>

      {/* Google Ads Location Linking (18.9) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-700" />
              Google Ads Location Linking (LOCATION_SYNC)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Link eligible GBP locations to a verified Google Ads customer account. Linking does not activate ad spend or campaigns automatically.
            </p>
          </div>
          {!adsConnected && (
            <a
              href="/api/google-ads/connect"
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              Connect Google Ads
            </a>
          )}
        </div>

        {adsConnected ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedCustomer}
                onChange={(e) => setSelectedCustomer(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                {adsCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => loadAdsLinks(selectedCustomer)}
                disabled={adsLoading || !selectedCustomer}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Check Linked Asset Sets
              </button>
              <button
                type="button"
                onClick={previewAdsLink}
                disabled={adsLoading || !selectedCustomer || accounts.length === 0}
                className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Preview GBP Link
              </button>
            </div>
            {adsLinks.length > 0 && (
              <div className="space-y-1.5">
                {adsLinks.map((lnk) => (
                  <div key={lnk.resourceName} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{lnk.name}</p>
                      <p className="text-slate-500">{lnk.emailAddress} · {lnk.resourceName}</p>
                    </div>
                    <GmbStatusBadge status="active" label={lnk.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-600">
            Connect Google Ads (separate <code className="bg-slate-100 px-1 rounded">adwords</code> OAuth scope) to inspect or link Business Profile location asset sets.
          </p>
        )}
      </div>

      {/* Scope Separation & Security Policy */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-700" />
          Google OAuth Scope Separation & Policy Compliance
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">Google Business Profile</p>
            <p className="font-mono text-[11px] text-blue-700">business.manage</p>
            <p className="text-slate-600">{scopeSeparation?.googleBusinessProfile?.note || "Explicit OAuth consent required; Google sign-in alone never grants GBP access."}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">Google Ads</p>
            <p className="font-mono text-[11px] text-blue-700">adwords</p>
            <p className="text-slate-600">{scopeSeparation?.googleAds?.note || "Separate developer token and OAuth connection."}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">YouTube</p>
            <p className="font-mono text-[11px] text-blue-700">youtube.upload</p>
            <p className="text-slate-600">{scopeSeparation?.youtube?.note || "Separate YouTube Data API scopes."}</p>
          </div>
        </div>
      </div>

      <GmbConfirmModal
        open={Boolean(linkPreview)}
        title="Approve Google Business Profile ↔ Google Ads Link"
        description="Confirm creating a LOCATION_SYNC AssetSet linking this Business Profile to the selected Google Ads customer account. No ad spend or campaign will be activated."
        details={linkPreview}
        confirmLabel="Approve & Link Locations"
        busy={adsLoading}
        onCancel={() => setLinkPreview(null)}
        onConfirm={confirmAdsLink}
      />
    </div>
  );
}
