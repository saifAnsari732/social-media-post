"use client";

import { useState } from "react";

export default function MetaLeadWebhookPanel() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load() {
    const response = await fetch("/api/meta-lead-webhooks", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load webhook settings.");
    setData(result);
  }
  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true); setBusy(true); setMessage("");
    try { await load(); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function subscribe(pageId) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/meta-lead-webhooks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pageId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Subscription failed.");
      await load(); setMessage("Page lead subscription saved.");
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold text-slate-900">Meta lead webhooks</h2>
        <p className="text-sm text-slate-500">Receive new Page leads as Meta delivers them.</p></div>
      <button type="button" onClick={toggle} className="rounded-xl border border-blue-200 px-4 py-2 text-sm font-semibold text-blue-700">{open ? "Close settings" : "Manage webhooks"}</button>
    </div>
    {open && <div className="mt-4 space-y-3 text-sm">
      <p className="text-slate-600">Configure the Meta app Page webhook at <code className="break-all">{typeof window !== "undefined" ? window.location.origin : ""}/api/webhook/facebook</code> and subscribe to leadgen. Reconnect Meta Ads if Page permissions have changed.</p>
      {data && !data.configured && <p className="text-amber-700">The server verification token and Meta app credentials must be configured first.</p>}
      {data?.pages?.map(page => <div key={page.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
        <span>{page.name || page.id}</span><button type="button" disabled={busy || !data.configured || page.subscribed} onClick={() => subscribe(page.id)} className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50">{page.subscribed ? "Subscribed" : "Subscribe Page"}</button>
      </div>)}
      {data?.pages?.length === 0 && <p>Connect a Meta Ads account with an accessible Page first.</p>}
      {busy && <p role="status">Checking webhook settings…</p>}
      {message && <p role="status">{message}</p>}
    </div>}
  </section>;
}
