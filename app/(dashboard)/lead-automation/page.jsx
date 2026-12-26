"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bell, CheckCircle2, Plus, Workflow, Zap, AlertCircle } from "lucide-react";
import { LEAD_STATUSES } from "@/lib/marketingConstants.mjs";
import { ListSkeleton } from "@/components/ui/Skeletons";

const inputClass =
  "mt-1.5 block w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3.5 py-2.5 text-[13px] font-medium text-[#17172E] outline-none focus:border-[#1D4ED8] focus:bg-white transition-all";

export default function LeadAutomationPage() {
  const [data, setData] = useState({ rules: [], notifications: [] });
  const [members, setMembers] = useState([]);
  const [action, setAction] = useState("notify");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [r, m] = await Promise.all([
        fetch("/api/lead-automation", { credentials: "include" }),
        fetch("/api/marketing/members", { credentials: "include" })
      ]);
      const d = await r.json();
      const md = await m.json();
      if (!r.ok || !m.ok) throw new Error(d.error || md.error || "Could not load automation.");
      setData(d);
      setMembers(md.items || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e) => {
      setIsError(true);
      setMessage(e.message);
    });
  }, []);

  async function write(body) {
    setBusy(true);
    setIsError(false);
    try {
      const r = await fetch("/api/lead-automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body)
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Request failed");
      await load();
      setMessage("Saved.");
      return true;
    } catch (e) {
      setIsError(true);
      setMessage(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Workflow className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Lead Automation
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5">
              Trigger notifications, assign team members, and schedule follow-ups automatically when leads arrive.
            </p>
          </div>
        </div>

        <Link
          href="/crm"
          className="inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-[13px] font-semibold text-white shadow-2xs no-underline transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          Lead CRM
        </Link>
      </section>

      {message && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[13px] font-medium ${
            isError
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {isError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{message}</span>
        </div>
      )}

      {/* Rule Builder */}
      <form
        className="rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fields = Object.fromEntries(new FormData(form));
          if (await write({ ...fields, action, enabled: true, hours: Number(fields.hours) })) {
            form.reset();
          }
        }}
      >
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-[16px] font-semibold text-[#17172E]">Create Lead Automation Rule</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-xs font-semibold text-[#667085]">
            Rule name
            <input name="name" className={inputClass} required maxLength={100} placeholder="Assign qualified leads" />
          </label>
          <label className="block text-xs font-semibold text-[#667085]">
            Trigger
            <select name="trigger" className={inputClass}>
              <option value="created">Lead created</option>
              <option value="status_changed">Status changed</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-[#667085]">
            Only when status is
            <select name="status" className={inputClass}>
              <option value="">Any status</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-[#667085]">
            Action
            <select value={action} onChange={(e) => setAction(e.target.value)} className={inputClass}>
              <option value="notify">Notify triggering member</option>
              <option value="assign">Assign lead</option>
              <option value="follow_up">Set follow-up</option>
            </select>
          </label>
          {action === "assign" && (
            <label className="block text-xs font-semibold text-[#667085]">
              Assignee
              <select name="assignee" required className={inputClass}>
                <option value="">Select member</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "follow_up" && (
            <label className="block text-xs font-semibold text-[#667085]">
              Hours after event
              <input
                name="hours"
                type="number"
                min="1"
                max="8760"
                defaultValue="24"
                required
                className={inputClass}
              />
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-xs font-semibold text-white transition-all cursor-pointer disabled:opacity-60"
        >
          <Zap className="w-3.5 h-3.5" />
          Create rule
        </button>
      </form>

      {/* Active Rules + Notifications */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F2F8] pb-3">
            <h2 className="text-[15px] font-semibold text-[#17172E]">Automation Rules</h2>
            <span className="text-xs font-medium text-[#667085]">{data.rules.length} rules</span>
          </div>

          {loading ? (
            <ListSkeleton rows={3} compact />
          ) : data.rules.length === 0 ? (
            <p className="text-xs text-[#667085] py-4">No lead automation rules created yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.rules.map((r) => (
                <div
                  key={r._id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#17172E] truncate">{r.name}</p>
                    <p className="text-[11px] text-[#667085]">
                      {r.trigger} → {r.action}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => write({ toggleId: r._id, enabled: !r.enabled })}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold border transition-colors cursor-pointer shrink-0 ${
                      r.enabled
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                        : "bg-white text-[#667085] border-[#DCE4F0] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                    }`}
                  >
                    {r.enabled ? "Disable" : "Enable"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F2F8] pb-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-[15px] font-semibold text-[#17172E]">Your Notifications</h2>
            </div>
            <span className="text-xs font-medium text-[#667085]">{data.notifications.length} total</span>
          </div>

          {loading ? (
            <ListSkeleton rows={3} compact />
          ) : data.notifications.length === 0 ? (
            <p className="text-xs text-[#667085] py-4">No notifications recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.notifications.map((n) => (
                <div
                  key={n._id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#17172E]">Lead activity</p>
                    <p className="text-[11px] text-[#667085]">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.readAt && (
                    <button
                      type="button"
                      onClick={() => write({ readId: n._id })}
                      className="rounded-lg border border-[#DCE4F0] bg-[#EFF6FF] px-3 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer shrink-0"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
