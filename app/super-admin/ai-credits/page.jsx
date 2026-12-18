"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AGENTS } from "@/lib/marketingIntelligence.mjs";
export default function CreditsAdmin() {
  const [data,setData]=useState(null);
  const [policy,setPolicy]=useState(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function load() {
    const r=await fetch("/api/super-admin/ai-credits",{cache:"no-store"}); const d=await r.json();
    if(!r.ok) throw new Error(d.error || "Access denied.");
    setData(d); setPolicy({monthlyLimit:d.policy.monthlyLimit,
      costs:Object.fromEntries(Object.keys(AGENTS).map(k=>[k,d.policy.costs?.[k] || 1]))});
  }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
  async function save(e) {
    e.preventDefault(); setBusy(true);
    try {
      const r=await fetch("/api/super-admin/ai-credits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(policy)});
      const d=await r.json(); if(!r.ok) throw new Error(d.error);
      await load(); setMessage("Credit policy saved.");
    } catch(e) {setMessage(e.message);} finally {setBusy(false);}
  }
  return <main className="mx-auto max-w-3xl space-y-4 p-6">
    <Link href="/super-admin" className="text-indigo-700 underline">Back to admin</Link>
    <h1 className="text-2xl font-semibold">AI credit policy</h1>
    {message && <p role="status">{message}</p>}
    {data && <section className="rounded border p-4"><p>{data.period} · {data.used} credits used across workspaces</p>
      {data.tokens.map(t=><p key={t._id || "unknown"}>{t._id || "Unknown model"} · {t.runs} runs · {t.input} input tokens · {t.output} output tokens</p>)}</section>}
    {policy && <form className="space-y-3 rounded border p-4" onSubmit={save}>
      <label className="block">Monthly credits per workspace<input type="number" min="0" max="1000000" required className="block rounded border p-2"
        value={policy.monthlyLimit} onChange={e=>setPolicy({...policy,monthlyLimit:Number(e.target.value)})}/></label>
      <div className="grid gap-3 sm:grid-cols-2">{Object.entries(AGENTS).map(([k,label])=><label key={k}>{label}
        <input type="number" min="1" max="1000" required className="block rounded border p-2" value={policy.costs[k]}
          onChange={e=>setPolicy({...policy,costs:{...policy.costs,[k]:Number(e.target.value)}})}/></label>)}</div>
      <button disabled={busy} className="rounded bg-indigo-600 px-4 py-2 text-white">Save policy</button>
    </form>}
  </main>;
}
