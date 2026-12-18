"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Contact, CalendarClock, BadgeCheck, Sparkles } from "lucide-react";
export default function DashboardInsights() {
  const [range,setRange]=useState("30");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [data,setData]=useState(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(range==="custom" && (!start || !end)) return;
    const controller=new AbortController();
    const query=range==="custom" ? new URLSearchParams({start,end}) : new URLSearchParams({days:range});
    setData(null); setError("");
    fetch("/api/marketing/overview?"+query,{signal:controller.signal,cache:"no-store"})
      .then(async r=>{const d=await r.json(); if(!r.ok) throw new Error(d.error || "Overview unavailable."); return d;})
      .then(setData).catch(e=>{if(e.name!=="AbortError") setError(e.message);});
    return ()=>controller.abort();
  },[range,start,end]);
  const cards=data ? [
    ["Leads generated",data.leads,"/crm",Contact,"indigo"],
    ["Follow-ups due",data.followUpsDue,"/crm/follow-ups",CalendarClock,"amber"],
    ["Converted leads",data.converted,"/crm",BadgeCheck,"emerald"],
    ["AI credits remaining",Math.max(0,data.credits.limit-data.credits.used),"/ai-marketing",Sparkles,"violet"]
  ] : [];
  return <section id="marketing-overview" className="scroll-mt-28 space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Marketing overview</h2>
      <select aria-label="Overview date range" value={range} onChange={e=>setRange(e.target.value)} className="rounded border p-2 text-sm">
        {[["7","Last 7 days"],["30","Last 30 days"],["90","Last 90 days"],["365","Last year"],["custom","Custom range"]]
          .map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select>
      {range==="custom" && <div className="flex gap-2"><input aria-label="Start date" type="date" value={start} onChange={e=>setStart(e.target.value)}/>
        <input aria-label="End date" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></div>}
    </div>
    {error ? <p role="status">{error}</p> : !data ? <p>Loading overview…</p> :
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label,value,href,Icon,tone])=>
        <Link key={label} href={href} className={`insight-card insight-${tone} flex items-center gap-3 rounded-xl border p-4`}>
          <span className="insight-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Icon className="h-5 w-5"/></span>
          <span><span className="block text-sm text-slate-600">{label}</span>
          <strong className="block text-xl text-slate-900">{value}</strong></span></Link>)}</div>}
    {data && <p className="text-sm text-slate-600">Previous period leads · {data.previousLeads} ·
      {" "}<Link className="text-indigo-700 underline" href="/ai-marketing/daily-research">Latest research</Link>
      {data.research && <> · {new Date(data.research.createdAt).toLocaleDateString()}</>}</p>}
  </section>;
}
