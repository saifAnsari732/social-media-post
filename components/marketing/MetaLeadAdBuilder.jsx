"use client";

import { useEffect, useRef, useState } from "react";
import {
  ImagePlus,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  ChevronDown,
  FileSpreadsheet,
  Globe,
  Megaphone
} from "lucide-react";

export default function MetaLeadAdBuilder({ accountId, campaigns }) {
  const [pages, setPages] = useState([]);
  const [history, setHistory] = useState([]);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageHash, setImageHash] = useState("");
  const [pageId, setPageId] = useState("");
  const [forms, setForms] = useState([]);
  const requestId = useRef(null);

  async function load() {
    const [p, h] = await Promise.all([
      fetch("/api/meta-lead-forms"),
      fetch("/api/meta-lead-ads")
    ]);
    const pd = await p.json();
    const hd = await h.json();
    if (!p.ok || !h.ok) {
      throw new Error(pd.error || hd.error || "Could not load lead ad options.");
    }
    setPages(pd.pages || []);
    setHistory(hd.items || []);
  }

  useEffect(() => {
    load().catch((e) => {
      setIsError(true);
      setMessage(e.message);
    });
  }, []);

  useEffect(() => {
    setForms([]);
    if (!pageId) return;
    const controller = new AbortController();
    fetch("/api/meta-lead-forms?page=" + encodeURIComponent(pageId), {
      signal: controller.signal
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        return d;
      })
      .then((d) => setForms(d.forms || []))
      .catch((e) => {
        if (!controller.signal.aborted) {
          setIsError(true);
          setMessage(e.message);
        }
      });
    return () => controller.abort();
  }, [pageId]);

  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      requestId.current ||= crypto.randomUUID();
      const response = await fetch("/api/meta-lead-ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          accountId,
          requestId: requestId.current,
          dailyBudgetMinor: Number(fields.dailyBudgetMinor),
          countries: String(fields.countries)
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean)
        })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error + (data.id ? " Reference " + data.id : ""));
      }
      setIsError(false);
      setMessage("Paused lead ad created. Reference " + data.id);
      form.reset();
      setImageHash("");
      setPageId("");
      requestId.current = null;
    } catch (error) {
      setIsError(true);
      setMessage(error.message);
    } finally {
      setBusy(false);
      await load().catch(() => {});
    }
  }

  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const form = new FormData();
      form.set("accountId", accountId);
      form.set("image", file);
      const response = await fetch("/api/meta-ad-images", {
        method: "POST",
        body: form
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Upload failed.");
      setImageHash(data.hash);
      setIsError(false);
      setMessage("Image uploaded to Meta.");
    } catch (error) {
      setIsError(true);
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1.5 block w-full rounded-xl border border-[#DCE4F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[13px] font-medium text-[#17172E] placeholder:text-[#98A2B3] focus:bg-white focus:border-[#1D4ED8] focus:outline-none transition-all";
  const labelClass = "block text-xs font-semibold text-[#17172E]";

  const pausedLeadCampaigns = campaigns.filter(
    (c) => c.status === "PAUSED" && c.objective === "OUTCOME_LEADS"
  );

  return (
    <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-card space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E9EAF3] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-[17px] font-semibold text-[#17172E] tracking-tight">
              Meta Lead Ad Builder
            </h2>
            <p className="text-xs text-[#667085] mt-0.5">
              Creates a paused ad set, creative, and ad for an existing paused Leads campaign and Instant Form.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-[11px] font-semibold whitespace-nowrap self-start">
          <Sparkles className="w-3.5 h-3.5" /> Safe Paused Creation
        </span>
      </div>

      {/* Creative Image Upload Box */}
      <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-[#F7F8FC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white border border-[#E9EAF3] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <ImagePlus className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[#17172E]">
              Upload Ad Creative Image (PNG or JPEG, max 1.5 MB)
            </p>
            <p className="text-[11px] text-[#667085]">
              Automatically generates the Meta Ad Image Hash required below.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-[#EFF6FF] border border-[#DCE4F0] text-[#1D4ED8] text-xs font-semibold cursor-pointer transition-colors shrink-0 shadow-2xs">
          <ImagePlus className="w-3.5 h-3.5" />
          <span>{busy ? "Uploading..." : "Choose Image"}</span>
          <input
            type="file"
            accept="image/png,image/jpeg"
            disabled={busy}
            onChange={upload}
            className="sr-only"
          />
        </label>
      </div>

      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <label className={labelClass}>
          Paused Leads Campaign
          <select className={inputClass} name="campaignId" required defaultValue="">
            <option value="">Select campaign</option>
            {pausedLeadCampaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          Facebook Page
          <select
            className={inputClass}
            name="pageId"
            required
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
          >
            <option value="">Select Page</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          Instant Lead Form
          <select className={inputClass} name="formId" required key={pageId} defaultValue="">
            <option value="">Select form</option>
            {forms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} · {f.status}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          Meta Ad Image Hash
          <input
            className={inputClass}
            name="imageHash"
            type="text"
            placeholder="Upload image above or paste hash"
            required
            value={imageHash}
            onChange={(e) => setImageHash(e.target.value)}
          />
        </label>

        <label className={labelClass}>
          HTTPS Website URL
          <div className="relative">
            <input
              className={inputClass}
              name="website"
              type="url"
              placeholder="https://yourdomain.com/offer"
              required
            />
          </div>
        </label>

        <label className={labelClass}>
          Ad Name
          <input
            className={inputClass}
            name="name"
            type="text"
            placeholder="e.g. Q4 Lead Gen Ad #1"
            required
          />
        </label>

        <label className={labelClass}>
          Headline
          <input
            className={inputClass}
            name="headline"
            type="text"
            placeholder="Get Your Free Demo Today"
            required
          />
        </label>

        <label className={labelClass}>
          Primary Text
          <input
            className={inputClass}
            name="message"
            type="text"
            placeholder="Tell prospects why they should submit the form..."
            required
          />
        </label>

        <label className={labelClass}>
          Country Codes (comma separated)
          <div className="relative">
            <input
              className={inputClass}
              name="countries"
              type="text"
              placeholder="IN, US, AE"
              required
            />
          </div>
        </label>

        <label className={labelClass}>
          Daily Budget (account minor units, e.g. paise/cents)
          <input
            className={inputClass}
            name="dailyBudgetMinor"
            type="number"
            min={1}
            placeholder="50000"
            required
          />
        </label>

        <div className="md:col-span-2 flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-all cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busy ? "Creating Lead Ad..." : "Create Paused Lead Ad"}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              requestId.current = null;
              setIsError(false);
              setMessage("New attempt selected. Check creation history for existing resources first.");
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCE4F0] bg-white hover:bg-[#F7F8FC] px-4 py-2.5 text-[13px] font-semibold text-[#667085] hover:text-[#17172E] transition-all cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Start New Attempt</span>
          </button>
        </div>
      </form>

      {message && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs font-medium ${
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

      {history.length > 0 && (
        <details className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-3.5 group">
          <summary className="flex items-center justify-between cursor-pointer text-xs font-semibold text-[#17172E] list-none">
            <span className="inline-flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#1D4ED8]" />
              Creation History ({history.length})
            </span>
            <ChevronDown className="w-4 h-4 text-[#667085] group-open:rotate-180 transition-transform" />
          </summary>
          <div className="mt-3 space-y-2 border-t border-[#E9EAF3] pt-3">
            {history.map((h) => (
              <div
                key={h._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-[#E9EAF3] px-3 py-2 text-xs text-[#667085]"
              >
                <span className="font-semibold text-[#17172E]">{h.status}</span>
                <span className="font-mono text-[11px]">{h._id}</span>
                <span className="truncate max-w-md">{Object.values(h.ids || {}).join(", ")}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
