"use client";

import { leadScheduleRows } from "@/lib/leadSchedules.mjs";
import Link from "next/link";
import MetaLeadWebhookPanel from "@/components/MetaLeadWebhookPanel";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ListSkeleton } from "@/components/ui/Skeletons";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Filter,
  FolderPlus,
  Inbox,
  Layers,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  UserCheck,
  Users,
  AlertCircle,
} from "lucide-react";

const LEAD_STATUSES = ["New", "Contacted", "Qualified", "Won", "Lost"];
const LEAD_SOURCES = ["Meta", "Google Ads"];

const STATUS_BADGE_STYLES = {
  New: "bg-[#EFF6FF] text-[#1D4ED8] border-[#DCE4F0]",
  Contacted: "bg-blue-50 text-blue-700 border-blue-200",
  Qualified: "bg-amber-50 text-amber-700 border-amber-200",
  Won: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Lost: "bg-slate-100 text-slate-600 border-slate-200",
};

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function LeadCard({ lead, onSave }) {
  const [status, setStatus] = useState(lead.status || "New");
  const [notes, setNotes] = useState(lead.notes || "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setStatus(lead.status || "New");
    setNotes(lead.notes || "");
  }, [lead.status, lead.notes]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setSavedFlag(false);
    setSaveError("");
    try {
      await onSave({ id: lead.id, source: lead.source, status, notes });
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2000);
    } catch (error) {
      setSaveError(error.message || "Could not save this lead.");
    } finally {
      setSaving(false);
    }
  }

  const badgeStyle = STATUS_BADGE_STYLES[status] || STATUS_BADGE_STYLES.New;
  const details =
    lead.details && typeof lead.details === "object"
      ? Object.entries(lead.details)
      : lead.details
      ? [["Details", String(lead.details)]]
      : [];

  return (
    <article className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-xs transition hover:border-[#1D4ED8]/30">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F1F2F8] pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                lead.source === "Google Ads"
                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                  : "bg-[#EFF6FF] text-[#1D4ED8] border border-[#DCE4F0]"
              }`}
            >
              {lead.source || "Meta"}
            </span>
            <span className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyle}`}>
              {status}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-[#667085]">
              <Clock className="h-3.5 w-3.5 text-[#98A2B3]" />
              {formatDate(lead.submittedAt)}
            </span>
          </div>
          {lead.campaign && (
            <p className="text-[14px] font-semibold text-[#17172E]">
              Campaign: <span className="text-[#1D4ED8]">{lead.campaign}</span>
            </p>
          )}
        </div>
        <span className="text-[11px] font-mono text-[#98A2B3]">ID: {lead.id}</span>
      </div>

      {details.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] p-3">
          {details.map(([key, val]) => (
            <div key={key} className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#98A2B3] truncate">{key}</p>
              <p className="text-[13px] font-medium text-[#17172E] break-words">
                {typeof val === "object" && val !== null ? JSON.stringify(val) : String(val)}
              </p>
            </div>
          ))}
        </div>
      )}

      {saveError && <p role="alert" className="mt-3 text-sm text-red-700">{saveError}</p>}
      <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-12 items-end">
        <div className="sm:col-span-3">
          <label className="mb-1.5 block text-[12px] font-medium text-[#667085]">
            Lead status
          </label>
          <select
            name="status"
            aria-label="Lead status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-[13px] font-medium text-[#17172E] outline-none transition focus:border-[#1D4ED8] focus:bg-white"
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-7">
          <label className="mb-1.5 block text-[12px] font-medium text-[#667085]">
            CRM Notes
          </label>
          <textarea
            name="notes"
            aria-label="Lead notes"
            rows={1}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add follow-up context, call outcome, or qualification notes..."
            className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-[13px] text-[#17172E] placeholder:text-[#98A2B3] outline-none transition focus:border-[#1D4ED8] focus:bg-white"
          />
        </div>

        <div className="sm:col-span-2 flex justify-end">
          <button
            type="submit"
            aria-label="Save lead follow-up"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#1D4ED8] px-4 py-2 text-[13px] font-semibold text-white shadow-xs transition hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : savedFlag ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save lead
          </button>
        </div>
      </form>
    </article>
  );
}

export default function AdLeadsPage() {
  const [items, setItems] = useState([]);
  const [nextOffset, setNextOffset] = useState(null);
  const [sourceFilter, setSourceFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncingMeta, setSyncingMeta] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);

  const [accounts, setAccounts] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [formCampaigns, setFormCampaigns] = useState([]);
  const [metaPages, setMetaPages] = useState([]);

  const [jobs, setJobs] = useState([]);
  const [schedulerConfigured, setSchedulerConfigured] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState("");

  const [googleForm, setGoogleForm] = useState({
    campaign: "",
    businessName: "",
    headline: "",
    description: "",
    privacyUrl: "",
  });
  const [metaForm, setMetaForm] = useState({
    page: "",
    name: "",
    privacyUrl: "",
  });
  const [creatingGoogleForm, setCreatingGoogleForm] = useState(false);
  const [creatingMetaForm, setCreatingMetaForm] = useState(false);

  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadLeads = useCallback(
    async (offset = 0, append = false) => {
      if (!append) setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("offset", String(offset));
        if (sourceFilter) params.set("source", sourceFilter);
        if (statusFilter) params.set("status", statusFilter);
        const res = await fetch(`/api/ad-leads?${params.toString()}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load leads");
        setItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
        setNextOffset(data.nextOffset ?? null);
      } catch (err) {
        setErrorMsg(err.message || "Unable to load ad leads");
      } finally {
        setLoading(false);
      }
    },
    [sourceFilter, statusFilter]
  );

  const loadSchedulesAndSources = useCallback(async () => {
    try {
      const [schedRes, gAccountsRes, metaRes] = await Promise.all([
        fetch("/api/ad-lead-schedules", { cache: "no-store" }),
        fetch("/api/google-ads/accounts", { cache: "no-store" }),
        fetch("/api/meta-lead-forms", { cache: "no-store" }),
      ]);
      if (schedRes.ok) {
        const schedData = await schedRes.json();
        setJobs(schedData.jobs || []);
        setSchedulerConfigured(Boolean(schedData.schedulerConfigured));
      }
      if (gAccountsRes.ok) {
        const gData = await gAccountsRes.json();
        const acctList = (gData.items || []).filter(a => !a.manager);
        setAccounts(acctList);
        setSelectedCustomer(prev => acctList.some(a => a.id === prev) ? prev : acctList[0]?.id || "");
      }
      if (metaRes.ok) {
        const mData = await metaRes.json();
        const pages = mData.pages || [];
        setMetaPages(pages);
        setMetaForm(prev => ({ ...prev, page: pages.some(page => page.id === prev.page) ? prev.page : pages[0]?.id || "" }));
      }
    } catch {
      // Non-blocking background metadata load
    }
  }, []);

  useEffect(() => {
    loadLeads(0, false);
  }, [loadLeads]);

  useEffect(() => {
    loadSchedulesAndSources();
  }, [loadSchedulesAndSources]);

  useEffect(() => {
    setFormCampaigns([]);
    setGoogleForm(prev => ({ ...prev, campaign: "" }));
    if (!selectedCustomer) return;
    const controller = new AbortController();
    fetch(`/api/google-ads/form-campaigns?customer=${encodeURIComponent(selectedCustomer)}`, {
      cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load Google Ads campaigns.");
      if (controller.signal.aborted) return;
      const campaigns = data.items || [];
      setFormCampaigns(campaigns);
      setGoogleForm(prev => ({ ...prev, campaign: campaigns[0]?.campaign?.id || "" }));
    }).catch(error => {
      if (!controller.signal.aborted) setErrorMsg(error.message);
    });
    return () => controller.abort();
  }, [selectedCustomer]);

  async function handleSyncMeta() {
    setSyncingMeta(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/ad-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer: selectedCustomer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Meta lead sync failed");
      setStatusMsg(`Imported ${data.imported ?? 0} Meta lead(s).`);
      await loadLeads(0, false);
    } catch (err) {
      setErrorMsg(err.message || "Meta lead sync failed");
    } finally {
      setSyncingMeta(false);
    }
  }

  async function handleSyncGoogle() {
    setSyncingGoogle(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/google-ads/sync-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer: selectedCustomer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Google lead sync failed");
      setStatusMsg(`Imported ${data.imported ?? 0} Google Ads lead(s).`);
      await loadLeads(0, false);
    } catch (err) {
      setErrorMsg(err.message || "Google lead sync failed");
    } finally {
      setSyncingGoogle(false);
    }
  }

  async function handleSaveLead(payload) {
    setErrorMsg("");
    setStatusMsg("");
    const res = await fetch("/api/ad-leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to update lead");
    }
    setItems((prev) =>
      prev.map((item) =>
        item.id === payload.id
          ? { ...item, status: payload.status, notes: payload.notes }
          : item
      )
    );
    setStatusMsg("Lead saved.");
  }

  async function handleToggleSchedule(provider, currentEnabled) {
    setSavingSchedule(provider);
    setErrorMsg("");
    try {
      const res = await fetch("/api/ad-lead-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          enabled: !currentEnabled,
          customer: provider === "google" ? selectedCustomer : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update schedule");
      setStatusMsg(
        `${provider} daily sync ${!currentEnabled ? "enabled" : "disabled"}.`
      );
      await loadSchedulesAndSources();
    } catch (err) {
      setErrorMsg(err.message || "Schedule update failed");
    } finally {
      setSavingSchedule("");
    }
  }

  async function handleCreateGoogleForm(e) {
    e.preventDefault();
    setCreatingGoogleForm(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/google-ads/create-lead-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...googleForm, customer: selectedCustomer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create Google lead form");
      setStatusMsg("Google Ads lead form created.");
      setGoogleForm((prev) => ({ ...prev, businessName: "", headline: "", description: "", privacyUrl: "" }));
    } catch (err) {
      setErrorMsg(err.message || "Google lead form creation failed");
    } finally {
      setCreatingGoogleForm(false);
    }
  }

  async function handleCreateMetaForm(e) {
    e.preventDefault();
    setCreatingMetaForm(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/meta-lead-forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...metaForm, customer: selectedCustomer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create Meta lead form");
      setStatusMsg("Meta instant lead form created.");
      setMetaForm((prev) => ({ ...prev, name: "", privacyUrl: "" }));
    } catch (err) {
      setErrorMsg(err.message || "Meta lead form creation failed");
    } finally {
      setCreatingMetaForm(false);
    }
  }

  const leadStats = useMemo(() => {
    const metaCount = items.filter((i) => i.source === "Meta").length;
    const googleCount = items.filter((i) => i.source === "Google Ads").length;
    const qualifiedCount = items.filter((i) => i.status === "Qualified" || i.status === "Won").length;
    return { total: items.length, metaCount, googleCount, qualifiedCount };
  }, [items]);

  return (
    <div className="space-y-5 pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Inbox className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Ad Leads &amp; Form Submissions
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5 truncate">
              Sync Meta Instant Forms and Google Ads lead assets into one workspace and automate daily imports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/ads"
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-700 transition-colors no-underline"
          >
            <ArrowLeft className="h-4 w-4 text-slate-500" />
            Meta Ads
          </Link>
          <Link
            href="/google-ads"
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-[13px] font-semibold text-white shadow-2xs transition-colors no-underline"
          >
            <Layers className="h-4 w-4" />
            Google Ads
          </Link>
        </div>
      </section>

      <MetaLeadWebhookPanel />
      {/* Clean KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { label: "Loaded Leads", value: leadStats.total, icon: Users },
          { label: "Meta Lead Forms", value: leadStats.metaCount, icon: Sparkles },
          { label: "Google Ads Leads", value: leadStats.googleCount, icon: Layers },
          { label: "Qualified / Won", value: leadStats.qualifiedCount, icon: UserCheck },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-3 rounded-2xl bg-white border border-slate-200 px-4 py-3.5 shadow-2xs"
          >
            <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <stat.icon className="h-4 w-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block">
                {stat.label}
              </span>
              <p className="text-lg font-bold text-slate-900 leading-tight">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-medium text-emerald-700"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Sync Toolbar & Filters */}
      <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[210px]">
              <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[#667085]">
                Google Ads Customer
              </label>
              <select
                aria-label="Google Ads customer"
                value={selectedCustomer}
                disabled={!!savingSchedule || creatingGoogleForm || syncingGoogle}
                onChange={(e) => setSelectedCustomer(e.target.value)}
                className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-[13px] font-medium text-[#17172E] outline-none focus:border-[#1D4ED8] focus:bg-white"
              >
                {accounts.length === 0 ? (
                  <option value="">No Google Ads accounts loaded</option>
                ) : (
                  accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name || a.id} {a.manager ? "(Manager)" : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="min-w-[150px]">
              <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[#667085]">
                Filter by source
              </label>
              <select
                aria-label="Filter by source"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-[13px] font-medium text-[#17172E] outline-none focus:border-[#1D4ED8] focus:bg-white"
              >
                <option value="">All sources</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[150px]">
              <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[#667085]">
                Filter by status
              </label>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-[13px] font-medium text-[#17172E] outline-none focus:border-[#1D4ED8] focus:bg-white"
              >
                <option value="">All statuses</option>
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSyncMeta}
              disabled={syncingMeta}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-[13px] font-semibold text-white shadow-xs transition hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              {syncingMeta ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Sync Meta leads
            </button>
            <button
              type="button"
              onClick={handleSyncGoogle}
              disabled={syncingGoogle || !selectedCustomer}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DCE4F0] bg-[#EFF6FF] px-4 py-2.5 text-[13px] font-semibold text-[#1D4ED8] transition hover:bg-[#DBEAFE] disabled:opacity-60 cursor-pointer"
            >
              {syncingGoogle ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Sync Google leads
            </button>
          </div>
        </div>

        {/* Daily Automatic Sync Schedules */}
        <div className="border-t border-[#F1F2F8] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-[14px] font-semibold text-[#17172E]">Daily Automatic Sync</h2>
            </div>
            <span className="text-[11px] font-medium text-[#667085]">
              {schedulerConfigured ? "Schedule key configured" : "Daily sync unavailable"}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {leadScheduleRows(jobs, selectedCustomer).map((job) => (
              <div
                key={job.provider}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[#17172E]">{job.label}{job.customer ? " · " + job.customer : ""}</p>
                  <p className="text-[12px] text-[#667085] truncate">
                    {job.lastRunAt
                      ? `Last run ${formatDate(job.lastRunAt)}${
                          job.lastResult?.success === false ? " · Sync failed" : job.lastResult ? ` · ${job.lastResult.imported ?? 0} imported` : ""
                        }`
                      : "No scheduled run recorded yet"}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!!savingSchedule || (!job.enabled && (!schedulerConfigured || (job.provider === "google" ? !job.customer : !metaPages.length)))}
                  onClick={() => handleToggleSchedule(job.provider, job.enabled)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer ${
                    job.enabled
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                      : "bg-white text-[#667085] border border-[#DCE4F0] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                  }`}
                >
                  {savingSchedule === job.provider
                    ? "Saving..."
                    : job.enabled
                    ? "Enabled"
                    : "Enable daily sync"}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Collapsible Lead Form Builders */}
      <details className="group rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-xs">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
              <FolderPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[#17172E]">Lead Form Builders</h2>
              <p className="text-[12px] text-[#667085]">
                Create new Google Ads lead form assets or Meta Instant Forms
              </p>
            </div>
          </div>
          <span className="rounded-lg border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-1 text-[12px] font-medium text-[#667085] group-open:bg-[#EFF6FF] group-open:text-[#1D4ED8]">
            Toggle builders
          </span>
        </summary>

        <div className="mt-5 grid gap-5 lg:grid-cols-2 border-t border-[#F1F2F8] pt-5">
          {/* Google Ads Lead Form */}
          <form
            onSubmit={handleCreateGoogleForm}
            className="space-y-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4"
          >
            <h3 className="text-[14px] font-semibold text-[#17172E]">Create Google Ads Lead Form</h3>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Campaign</label>
              <select
                aria-label="Google Ads lead form campaign"
                value={googleForm.campaign}
                onChange={(e) => setGoogleForm((p) => ({ ...p, campaign: e.target.value }))}
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              >
                {formCampaigns.length === 0 ? (
                  <option value="">No eligible campaigns found</option>
                ) : (
                  formCampaigns.map((c) => (
                    <option key={c.campaign?.id} value={c.campaign?.id}>
                      {c.campaign?.name} ({c.campaign?.advertisingChannelType})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#667085]">Business name</label>
                <input
                  type="text"
                  aria-label="Google lead form business name"
                  required
                  value={googleForm.businessName}
                  onChange={(e) => setGoogleForm((p) => ({ ...p, businessName: e.target.value }))}
                  placeholder="Acme Studio"
                  className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#667085]">Headline</label>
                <input
                  type="text"
                  aria-label="Google lead form headline"
                  required
                  value={googleForm.headline}
                  onChange={(e) => setGoogleForm((p) => ({ ...p, headline: e.target.value }))}
                  placeholder="Request a free demo"
                  className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Description</label>
              <input
                type="text"
                aria-label="Google lead form description"
                required
                value={googleForm.description}
                onChange={(e) => setGoogleForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Share your details and our team will respond today."
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Privacy Policy URL</label>
              <input
                type="url"
                aria-label="Google lead form privacy policy URL"
                required
                value={googleForm.privacyUrl}
                onChange={(e) => setGoogleForm((p) => ({ ...p, privacyUrl: e.target.value }))}
                placeholder="https://example.com/privacy"
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <button
              type="submit"
              aria-label="Create Google lead form"
              disabled={creatingGoogleForm || !selectedCustomer || !googleForm.campaign}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              {creatingGoogleForm && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Google lead form
            </button>
          </form>

          {/* Meta Instant Form */}
          <form
            onSubmit={handleCreateMetaForm}
            className="space-y-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4"
          >
            <h3 className="text-[14px] font-semibold text-[#17172E]">Create Meta Instant Form</h3>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Facebook Page</label>
              <select
                aria-label="Meta lead form Facebook Page"
                value={metaForm.page}
                onChange={(e) => setMetaForm((p) => ({ ...p, page: e.target.value }))}
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              >
                {metaPages.length === 0 ? (
                  <option value="">No connected Facebook pages</option>
                ) : (
                  metaPages.map((pg) => (
                    <option key={pg.id} value={pg.id}>
                      {pg.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Form name</label>
              <input
                type="text"
                aria-label="Meta lead form name"
                required
                value={metaForm.name}
                onChange={(e) => setMetaForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Spring Promo Lead Form"
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#667085]">Privacy Policy URL</label>
              <input
                type="url"
                aria-label="Meta lead form privacy policy URL"
                required
                value={metaForm.privacyUrl}
                onChange={(e) => setMetaForm((p) => ({ ...p, privacyUrl: e.target.value }))}
                placeholder="https://example.com/privacy"
                className="w-full rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <button
              type="submit"
              aria-label="Create Meta lead form"
              disabled={creatingMetaForm || !metaForm.page}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              {creatingMetaForm && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Meta lead form
            </button>
          </form>
        </div>
      </details>

      {/* Leads List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#1D4ED8]" />
            <h2 className="text-[17px] font-semibold text-[#17172E]">Lead Submissions</h2>
          </div>
          <span className="text-[12px] font-medium text-[#667085]">
            Showing {items.length} lead{items.length === 1 ? "" : "s"}
          </span>
        </div>

        {loading ? (
          <ListSkeleton rows={4} />
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DCE4F0] bg-white p-10 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#1D4ED8]">
              <Inbox className="h-6 w-6" />
            </div>
            <h3 className="text-[15px] font-semibold text-[#17172E]">No ad leads found</h3>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-[#667085]">
              Click &ldquo;Sync Meta leads&rdquo; or &ldquo;Sync Google leads&rdquo; above to pull recent form submissions from your connected ad accounts.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((lead) => (
              <LeadCard key={`${lead.source}-${lead.id}`} lead={lead} onSave={handleSaveLead} />
            ))}
          </div>
        )}

        {nextOffset !== null && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => loadLeads(nextOffset, true)}
              className="rounded-xl border border-[#DCE4F0] bg-white px-5 py-2.5 text-[13px] font-semibold text-[#17172E] transition hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer"
            >
              Load more leads
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
