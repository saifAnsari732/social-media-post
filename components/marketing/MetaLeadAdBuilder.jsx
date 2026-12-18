"use client";
import { useEffect, useRef, useState } from "react";
export default function MetaLeadAdBuilder({accountId,campaigns}) {
  const [pages,setPages]=useState([]);
  const [history,setHistory]=useState([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [imageHash,setImageHash]=useState("");
  const [pageId,setPageId]=useState("");
  const [forms,setForms]=useState([]);
  const requestId=useRef(null);
  async function load() {
    const [p,h]=await Promise.all([fetch("/api/meta-lead-forms"),fetch("/api/meta-lead-ads")]);
    const pd=await p.json(), hd=await h.json();
    if(!p.ok || !h.ok) throw new Error(pd.error || hd.error || "Could not load lead ad options.");
    setPages(pd.pages); setHistory(hd.items);
  }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
  useEffect(()=>{
    setForms([]);
    if (!pageId) return;
    const controller=new AbortController();
    fetch("/api/meta-lead-forms?page="+encodeURIComponent(pageId),{signal:controller.signal})
      .then(async r=>{const d=await r.json(); if(!r.ok) throw new Error(d.error); return d;})
      .then(d=>setForms(d.forms || [])).catch(e=>{if(!controller.signal.aborted) setMessage(e.message);});
    return ()=>controller.abort();
  },[pageId]);
  async function submit(e) {
    e.preventDefault(); const form=e.currentTarget, fields=Object.fromEntries(new FormData(form));
    setBusy(true); setMessage("");
    try {
      requestId.current ||= crypto.randomUUID();
      const response=await fetch("/api/meta-lead-ads",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...fields,accountId,requestId:requestId.current,dailyBudgetMinor:Number(fields.dailyBudgetMinor),
          countries:String(fields.countries).split(",").map(s=>s.trim().toUpperCase()).filter(Boolean)})});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error+(data.id?" Reference "+data.id:""));
      setMessage("Paused lead ad created. Reference "+data.id); form.reset(); setImageHash(""); setPageId(""); requestId.current=null;
    } catch(error) { setMessage(error.message); }
    finally { setBusy(false); await load().catch(()=>{}); }
  }
  async function upload(e) {
    const file=e.target.files?.[0]; if (!file) return;
    setBusy(true); setMessage("");
    try {
      const form=new FormData(); form.set("accountId",accountId); form.set("image",file);
      const response=await fetch("/api/meta-ad-images",{method:"POST",body:form});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error || "Upload failed.");
      setImageHash(data.hash); setMessage("Image uploaded to Meta.");
    } catch(error) { setMessage(error.message); } finally { setBusy(false); }
  }
  const input="block w-full rounded border p-2";
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <h2 className="text-lg font-semibold">Meta lead ad builder</h2>
    <p className="text-sm text-slate-600">Creates a paused ad set, creative and ad for an existing paused Leads campaign and form.</p>
    <label className="block text-sm">Upload PNG or JPEG to Meta, up to 1.5 MB
      <input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={upload}/></label>
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <label>Campaign<select className={input} name="campaignId" required defaultValue=""><option value="">Select campaign</option>
        {campaigns.filter(c=>c.status==="PAUSED" && c.objective==="OUTCOME_LEADS").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Page<select className={input} name="pageId" required value={pageId} onChange={e=>setPageId(e.target.value)}><option value="">Select Page</option>
        {pages.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Lead form<select className={input} name="formId" required key={pageId} defaultValue=""><option value="">Select form</option>
        {forms.map(f=><option key={f.id} value={f.id}>{f.name} · {f.status}</option>)}</select></label>
      {[["imageHash","Meta ad image hash"],["website","HTTPS website URL"],
        ["name","Ad name"],["headline","Headline"],["message","Primary text"],["countries","Country codes, comma separated"],
        ["dailyBudgetMinor","Daily budget in account minor units"]].map(([key,label])=>
        <label key={key}>{label}<input className={input} name={key} type={key==="website"?"url":key==="dailyBudgetMinor"?"number":"text"}
          min={key==="dailyBudgetMinor"?1:undefined} required {...(key==="imageHash"?{value:imageHash,onChange:e=>setImageHash(e.target.value)}:{})}/></label>)}
      <button disabled={busy} className="rounded bg-indigo-600 px-4 py-2 text-white">Create paused lead ad</button>
      <button type="button" disabled={busy} onClick={()=>{requestId.current=null;setMessage("New attempt selected. Check creation history for existing resources first.");}}
        className="rounded border px-4 py-2">Start new attempt</button>
    </form>
    {message && <p role="status">{message}</p>}
    <details><summary>Creation history</summary>{history.map(h=><p key={h._id} className="text-sm">
      {h.status} · {h._id} · {Object.values(h.ids || {}).join(", ")}</p>)}</details>
  </section>;
}
