"use client";

import { useState } from "react";

export default function MetaLeadWebhookPanel() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editor,setEditor]=useState(null);
  async function edit(pageId) {
    setBusy(true); setMessage(""); setEditor(null);
    try {
      const response=await fetch("/api/meta-lead-forms?page="+pageId,{cache:"no-store"});
      const result=await response.json();
      if(!response.ok) throw Error(result.error||"Cannot load forms");
      const pref=data.preferences.find(item=>item.pageId===pageId);
      const forms = result.forms.map(f=>f.id);
      setEditor({pageId, options:result.forms, forms:pref ? forms.filter(id=>pref.forms.includes(id)) : forms, mapping:pref?.mapping||{}});
    } catch(e){setMessage(e.message)} finally {setBusy(false)}
  }
  async function update(body){
    setBusy(true);setMessage("");
    try {
      const response=await fetch("/api/meta-lead-webhooks",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok) throw Error(result.error||"Update failed");
      setEditor(null); await load(); setMessage(result.queued?"Retry queued.":"Import settings saved.");
    } catch(e){setMessage(e.message)} finally {setBusy(false)}
  }
  async function load() {
    const response = await fetch("/api/meta-lead-webhooks", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load webhook settings.");
    setData(result);
  }
  async function toggle() {
    if (open) { setOpen(false); return; }
    setEditor(null); setData(null); setOpen(true); setBusy(true); setMessage("");
    try { await load(); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function subscribe(pageId, disconnect = false) {
    if (disconnect && !window.confirm("Stop webhook imports for this Page in this workspace? Existing leads and daily sync are unchanged.")) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/meta-lead-webhooks", { method: disconnect ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pageId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Subscription failed.");
      setData(null); await load(); setMessage(disconnect ? "Webhook imports stopped for this workspace." : "Page lead subscription saved.");
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold text-slate-900">Meta lead webhooks</h2>
        <p className="text-sm text-slate-500">Receive new Page leads as Meta delivers them.</p></div>
      <button type="button" aria-expanded={open} disabled={busy} onClick={toggle} className="rounded-xl border border-blue-200 px-4 py-2 text-sm font-semibold text-blue-700">{open ? "Close settings" : "Manage webhooks"}</button>
    </div>
    {open && <div className="mt-4 space-y-3 text-sm">
      <p className="text-slate-600">Configure the Meta app Page webhook at <code className="break-all">{typeof window !== "undefined" ? window.location.origin : ""}/api/webhook/facebook</code> and subscribe to leadgen. Reconnect Meta Ads if Page permissions have changed.</p>
      {data && !data.configured && <p className="text-amber-700">The server verification token and Meta app credentials must be configured first.</p>}
      {data?.failedConnections > 0 && <p role="alert" className="text-amber-800">Some Page lists could not be loaded. Refresh or reconnect Meta Ads to check missing Pages.</p>}
      {data && <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => {
        setBusy(true); setMessage(""); setEditor(null);
        load().catch(error => setMessage(error.message)).finally(() => setBusy(false));
      }}>Refresh status</button>}
      {data?.pages?.map(page => <div key={page.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
        <div className="min-w-0 break-words">
          <p className="font-semibold text-slate-900">{page.name || page.id}</p>
          {data.preferences.some(pref=>pref.pageId===page.id && !pref.forms.length) && <p className="font-medium text-amber-800">All forms paused</p>}
          <p className={page.subscribed ? "text-emerald-800" : "text-slate-600"}>
            {page.unavailable ? "Page access missing" : page.subscribed === null ? "Could not verify with Meta" :
              page.subscribed ? "Lead subscription confirmed by Meta" : page.linked ? "Reconnect to resume imports" : "Not connected"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!page.unavailable && <button type="button" disabled={busy} className="rounded-lg border bg-white px-3 py-2" onClick={()=>edit(page.id)}>Choose forms</button>}
          {!page.subscribed && !page.unavailable && <button type="button" disabled={busy || !data.configured} onClick={() => subscribe(page.id)}
            className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50">{page.linked ? "Reconnect" : "Subscribe Page"}</button>}
          {page.linked && <button type="button" disabled={busy} onClick={() => subscribe(page.id, true)}
            className="rounded-lg border border-red-200 bg-white px-3 py-2 font-semibold text-red-700 disabled:opacity-50">Stop imports</button>}
        </div>
      </div>)}
      {data?.pages?.length === 0 && !data.failedConnections && <p>Connect a Meta Ads account with an accessible Page first.</p>}
      {editor && <fieldset disabled={busy} className="space-y-3 rounded-xl border p-4">
        <legend>Page {editor.pageId} · Import settings</legend>
        <p>Applies to webhook and historical imports. Clear all to pause this Page. New forms require selection after saving.</p>
        {editor.options.map(f=><label key={f.id} className="block"><input type="checkbox" checked={editor.forms.includes(f.id)} onChange={e=>setEditor({...editor,forms:e.target.checked?[...editor.forms,f.id]:editor.forms.filter(id=>id!==f.id)})}/> {f.name} · {f.status}</label>)}
        <p>Optional Meta question keys for new CRM records</p>
        <div className="grid gap-2 sm:grid-cols-3">{["full_name","email","phone_number","company_name","job_title","city","state","country","postal_code"].map(key=><label key={key}>{key.replaceAll("_"," ")}<input className="block w-full rounded-lg border p-2" value={editor.mapping[key]||""} onChange={e=>setEditor({...editor,mapping:{...editor.mapping,[key]:e.target.value}})}/></label>)}</div>
        <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={()=>update({action:"save",pageId:editor.pageId,forms:editor.forms,mapping:Object.fromEntries(Object.entries(editor.mapping).filter(([,v])=>v.trim()).map(([k,v])=>[k,v.trim().toLowerCase()]))})}>Save selection</button>
        <button type="button" className="px-4" onClick={()=>setEditor(null)}>Cancel</button>
      </fieldset>}
      {data?.sync?.map(s=><p key={s._id}>Page {s.pageId} · Form {s.formId} · {s.status} {s.updatedAt && new Date(s.updatedAt).toLocaleString()}</p>)}
      {data?.jobs?.map(j=><div key={j._id}>Page {j.pageId} · Lead {j.leadId} failed after {j.attempts} attempts <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-blue-700" onClick={()=>update({action:"retry",pageId:j.pageId,leadId:j.leadId})}>Retry import</button></div>)}
      {busy && <p role="status">Checking webhook settings…</p>}
      {message && <p role="status">{message}</p>}
    </div>}
  </section>;
}
