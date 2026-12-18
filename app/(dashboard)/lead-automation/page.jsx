"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LEAD_STATUSES } from "@/lib/marketingIntelligence.mjs";
const input="block w-full rounded border p-2";
export default function LeadAutomationPage() {
  const [data,setData]=useState({rules:[],notifications:[]});
  const [members,setMembers]=useState([]);
  const [action,setAction]=useState("notify");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function load() {
    const [r,m]=await Promise.all([fetch("/api/lead-automation"),fetch("/api/marketing/members")]);
    const d=await r.json(), md=await m.json();
    if(!r.ok || !m.ok) throw new Error(d.error || md.error || "Could not load automation.");
    setData(d); setMembers(md.items);
  }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
  async function write(body) {
    setBusy(true);
    try {
      const r=await fetch("/api/lead-automation",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const d=await r.json(); if(!r.ok) throw new Error(d.error);
      await load(); setMessage("Saved."); return true;
    } catch(e) {setMessage(e.message); return false;} finally {setBusy(false);}
  }
  return <main className="mx-auto max-w-4xl space-y-4 p-6">
    <Link href="/crm" className="text-indigo-700 underline">Lead CRM</Link>
    <h1 className="text-2xl font-semibold">Lead automation</h1>
    <form className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2" onSubmit={async e=>{
      e.preventDefault(); const form=e.currentTarget, fields=Object.fromEntries(new FormData(form));
      if(await write({...fields,action,enabled:true,hours:Number(fields.hours)})) form.reset();
    }}>
      <label>Rule name<input name="name" className={input} required maxLength={100}/></label>
      <label>Trigger<select name="trigger" className={input}><option value="created">Lead created</option>
        <option value="status_changed">Status changed</option></select></label>
      <label>Only when status is<select name="status" className={input}><option value="">Any status</option>
        {LEAD_STATUSES.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Action<select value={action} onChange={e=>setAction(e.target.value)} className={input}>
        <option value="notify">Notify triggering member</option><option value="assign">Assign lead</option>
        <option value="follow_up">Set follow-up</option></select></label>
      {action==="assign" && <label>Assignee<select name="assignee" required className={input}><option value="">Select member</option>
        {members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}</select></label>}
      {action==="follow_up" && <label>Hours after event<input name="hours" type="number" min="1" max="8760" defaultValue="24" required className={input}/></label>}
      <button disabled={busy} className="rounded bg-indigo-600 px-4 py-2 text-white">Create rule</button>
    </form>
    {message && <p role="status">{message}</p>}
    <section className="space-y-2"><h2 className="font-semibold">Rules</h2>{data.rules.map(r=><div key={r._id} className="flex justify-between rounded border p-3">
      <span>{r.name} · {r.trigger} · {r.action}</span><button disabled={busy} onClick={()=>write({toggleId:r._id,enabled:!r.enabled})}
        className="underline">{r.enabled?"Disable":"Enable"}</button></div>)}</section>
    <section className="space-y-2"><h2 className="font-semibold">Your notifications</h2>{data.notifications.map(n=><div key={n._id} className="rounded border p-3">
      Lead activity · {new Date(n.createdAt).toLocaleString()} {!n.readAt && <button className="ml-3 underline" onClick={()=>write({readId:n._id})}>Mark read</button>}
    </div>)}</section>
  </main>;
}
