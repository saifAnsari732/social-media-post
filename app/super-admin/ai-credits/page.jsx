"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AGENTS } from "@/lib/marketingConstants.mjs";
import "../admin.css";

export default function CreditsAdmin() {
  const [data, setData] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [blockedText, setBlockedText] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await fetch("/api/super-admin/ai-credits", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Access denied.");
    setData(d);
    setPolicy({
      monthlyLimit: d.policy.monthlyLimit,
      costs: Object.fromEntries(Object.keys(AGENTS).map((k) => [k, d.policy.costs?.[k] || 1])),
      byokEnabled: d.policy.byokEnabled !== false,
      allowedProviders: d.policy.allowedProviders || Object.keys(d.catalog || {})
    });
    setBlockedText((d.policy.blockedModels || []).join(", "));
  }

  useEffect(() => {
    load().catch((e) => setMessage(e.message));
  }, []);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const payload = {
        ...policy,
        blockedModels: blockedText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      };
      const r = await fetch("/api/super-admin/ai-credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Save failed.");
      await load();
      setMessage("AI Credit & BYOK governance policy saved.");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  function toggleProvider(pid) {
    setPolicy((prev) => {
      const has = prev.allowedProviders.includes(pid);
      return {
        ...prev,
        allowedProviders: has ? prev.allowedProviders.filter((x) => x !== pid) : [...prev.allowedProviders, pid]
      };
    });
  }

  return (
    <main className="admin-credits min-h-screen space-y-5 p-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/super-admin" className="text-xs font-semibold text-blue-700 hover:underline">
            ← Back to Super Admin
          </Link>
          <span className="admin-eyebrow mt-4">AI GOVERNANCE</span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">AI Credits &amp; BYOK Governance</h1>
        </div>
      </div>

      {message && (
        <p role="status" className="p-3 rounded-xl border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-900">
          {message}
        </p>
      )}

      {data && (
        <section className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">Marketing Credits ({data.period})</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{data.used}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">Managed AI Requests</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{data.modeSummary?.platformRequests || 0}</p>
          </div>
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
            <p className="text-xs font-semibold text-blue-800">Customer BYOK Requests</p>
            <p className="text-xl font-bold text-blue-900 mt-1">{data.modeSummary?.byokRequests || 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">Provider Errors ({data.period})</p>
            <p className="text-xl font-bold text-red-700 mt-1">{data.modeSummary?.errors || 0}</p>
          </div>
        </section>
      )}

      {policy && (
        <form className="space-y-5 rounded-xl border border-slate-200 bg-white p-6" onSubmit={save}>
          <div className="space-y-3 border-b border-slate-100 pb-4">
            <h2 className="text-base font-bold text-slate-900">Global BYOK Controls</h2>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.byokEnabled}
                onChange={(e) => setPolicy({ ...policy, byokEnabled: e.target.checked })}
              />
              Allow workspaces to bring their own AI API keys (BYOK)
            </label>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">Allowed BYOK Providers</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(data?.catalog || {}).map(([pid, meta]) => {
                  const checked = policy.allowedProviders.includes(pid);
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => toggleProvider(pid)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        checked ? "bg-blue-700 text-white border-blue-700" : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block text-xs font-semibold text-slate-700">
              Restricted / Blocked Models (comma-separated, optional)
              <input
                type="text"
                value={blockedText}
                onChange={(e) => setBlockedText(e.target.value)}
                placeholder="e.g. gpt-4.1, claude-sonnet-4-6"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">Managed AI Monthly Credit Allocation</h2>
            <label className="block text-xs font-semibold text-slate-700">
              Monthly credits per workspace
              <input
                type="number"
                min="0"
                max="1000000"
                required
                className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={policy.monthlyLimit}
                onChange={(e) => setPolicy({ ...policy, monthlyLimit: Number(e.target.value) })}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(AGENTS).map(([k, label]) => (
                <label key={k} className="text-xs font-semibold text-slate-700">
                  {label}
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    required
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={policy.costs[k]}
                    onChange={(e) => setPolicy({ ...policy, costs: { ...policy.costs, [k]: Number(e.target.value) } })}
                  />
                </label>
              ))}
            </div>
          </div>

          <button
            disabled={busy}
            className="rounded-lg bg-blue-700 hover:bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save Governance Policy"}
          </button>
        </form>
      )}

      {data?.recentErrors?.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900">Recent AI Provider Errors (Secrets Redacted)</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {data.recentErrors.map((err, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-3">
                <div>
                  <span className="font-semibold text-slate-900">{err.provider}</span> ({err.model}) ·{" "}
                  <span className="text-slate-500">{err.feature}</span>
                  <p className="text-red-700 mt-0.5">{err.error}</p>
                </div>
                <span className="text-slate-400 whitespace-nowrap">{err.createdAt ? new Date(err.createdAt).toLocaleString() : ""}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
