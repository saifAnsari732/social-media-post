"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Clock, X } from "lucide-react";
import { localDay, localSlot, dateSpan, scheduleSlots } from "@/lib/calendar.mjs";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { CalendarSkeleton } from "@/components/ui/Skeletons";
import { getCsrfToken } from "@/lib/user";
import { useDialogFocus } from "@/components/ui/useDialogFocus";

const field="rounded-xl border border-[#E9EAF3] bg-white px-3 py-2 text-sm font-medium text-[#17172E] outline-none focus:border-[#1D4ED8]";
const primary="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50";
const editable=p=>["Draft","Scheduled"].includes(p.status);
const id=p=>String(p.id || p._id);
const dateFor=p=>new Date(p.publishedAt || p.scheduledAt || p.createdAt);
const label=p=>p.title || p.description || "Untitled post";
const campaign=p=>String(p.campaignName || p.campaignId || p.campaign?.name || (typeof p.campaign==="string"?p.campaign:""));
const colors={Published:"bg-emerald-50 text-emerald-800",Scheduled:"bg-blue-50 text-blue-800",Draft:"bg-slate-100 text-slate-700",Failed:"bg-rose-50 text-rose-800"};
const unique=values=>[...new Set(values.filter(Boolean))].sort();
const clock=d=>d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function CalendarPage(){
  const [anchor,setAnchor]=useState(()=>new Date());
  const [view,setView]=useState("Month");
  const [posts,setPosts]=useState([]);
  const [filters,setFilters]=useState({platform:"",status:"",campaign:""});
  const [selected,select]=useState([]);
  const [dialog,open]=useState([]);
  const [slot,setSlot]=useState("");
  const [minutes,setMinutes]=useState(60);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [drag,setDrag]=useState(null);
  const dialogRef=useDialogFocus(dialog.length>0,()=>{if(!busy){open([]);setError("");}});
  async function load(){
    setLoading(true);
    try{
      const res=await fetch("/api/post?fresh=1",{cache:"no-store",credentials:"include"});
      const data=await res.json();
      if(!res.ok || !Array.isArray(data.posts)) throw Error(data.error || "Calendar unavailable.");
      setPosts(data.posts.sort((a,b)=>dateFor(a)-dateFor(b)));
    }catch(e){setError(e.message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[]);
  const visible=posts.filter(p=>(!filters.platform || p.channelDetails?.some(c=>c.platform===filters.platform))
    && (!filters.status || p.status===filters.status) && (!filters.campaign || campaign(p)===filters.campaign));
  const days=dateSpan(anchor,view);
  const now=new Date();
  const heading=view==="Month"?anchor.toLocaleDateString(undefined,{month:"long",year:"numeric"}):
    view==="Week"?days[0].toLocaleDateString()+" – "+days[6].toLocaleDateString():anchor.toLocaleDateString(undefined,{dateStyle:"long"});
  function move(step){
    const day=new Date(anchor);
    if(view==="Month") day.setMonth(day.getMonth()+step,1);
    else day.setDate(day.getDate()+step*(view==="Week"?7:1));
    setAnchor(day);
  }
  function review(group,day){
    const first=group[0];
    if(!first || busy) return;
    const proposed=first.scheduledAt?new Date(first.scheduledAt):new Date(Date.now()+3600000);
    if(day) proposed.setFullYear(day.getFullYear(),day.getMonth(),day.getDate());
    setSlot(localSlot(proposed)); setError(""); setNotice(""); open(group);
  }
  async function save(e){
    e.preventDefault();
    if(busy) return;
    let times;
    try{times=scheduleSlots(slot,dialog.length,dialog.length===1?60:Number(minutes));}
    catch(e){setError(e.message);return;}
    setBusy(true);setError("");
    const failures=[];
    for(const [i,p] of dialog.entries()){
      try{
        const res=await fetch("/api/post",{method:"PUT",credentials:"include",headers:{"Content-Type":"application/json","X-CSRF-Token":getCsrfToken()},
          body:JSON.stringify({postId:id(p),action:"update_draft",status:"Scheduled",scheduledAt:times[i],expectedSchedule:p.scheduledAt ?? null})});
        const data=await res.json();
        if(!res.ok || !data.success || data.post?.status!=="Scheduled") throw Error(data.error || "Schedule was not confirmed.");
      }catch(e){failures.push({post:p,message:label(p)+" — "+e.message});}
    }
    const saved=dialog.length-failures.length;
    open([]);select(failures.map(f=>id(f.post)));setBusy(false);
    if(saved){setAnchor(new Date(slot));setNotice(saved+" scheduled. Times shown in "+timezone+".");}
    if(failures.length){setView("List");setError(failures.map(f=>f.message).join("\n"));}
    await load();
  }
  function card(p){
    return <button type="button" key={id(p)} title={label(p)} draggable={editable(p) && !busy}
      onDragStart={e=>{e.dataTransfer.setData("text/plain",id(p));setDrag(p);}} onDragEnd={()=>setDrag(null)}
      onClick={()=>review([p])} className={"flex w-full min-w-0 items-center gap-1.5 rounded-lg p-2 text-left text-xs "+(colors[p.status] || "bg-amber-50 text-amber-900")}>
      {p.channelDetails?.[0] && <PlatformIcon platform={p.channelDetails[0].platform} className="h-4 w-4 shrink-0"/>}
      <span className="min-w-0"><strong className="block truncate">{label(p)}</strong>
      <span className="block truncate">{p.status || "Unknown"} · {clock(dateFor(p))}</span></span>
    </button>;
  }
  return <div className="mx-auto max-w-7xl space-y-5 font-sans">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card">
      <div><h1 className="flex items-center gap-2.5 text-2xl font-bold text-[#17172E] tracking-tight"><CalendarDays className="text-[#1D4ED8]"/>Content Calendar</h1>
      <p className="mt-1 text-sm text-[#667085]">Drag a draft or scheduled post to a date, or click any post to reschedule. {timezone}</p></div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="hidden md:flex items-center gap-1.5 text-[11px] font-semibold">
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">Published</span>
          <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] text-[#1D4ED8]">Scheduled</span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">Draft</span>
          <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700">Failed</span>
        </div>
        <Link className={primary} href="/publisher"><Plus size={16}/>Create Post</Link>
      </div>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex rounded-xl border border-[#E9EAF3] bg-white p-1 shadow-2xs">{["Month","Week","Day","List"].map(mode=>
        <button key={mode} aria-pressed={view===mode} className={"rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer "+(view===mode?"bg-[#1D4ED8] text-white":"text-[#667085] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]")}
          onClick={()=>{setView(mode);select([]);}}>{mode}</button>)}</div>
      <div className="flex flex-wrap gap-2">{Object.entries({platform:unique(posts.flatMap(p=>p.channelDetails?.map(c=>c.platform) || [])),status:unique(posts.map(p=>p.status)),campaign:unique(posts.map(campaign))}).map(([key,options])=>
        <select key={key} className={field+" max-w-48"} aria-label={"Filter by "+key} value={filters[key]}
          onChange={e=>{setFilters({...filters,[key]:e.target.value});select([]);}}>
          <option value="">All {key==="status"?"statuses":key+"s"}</option>{options.map(name=><option key={name}>{name}</option>)}</select>)}</div>
    </div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
    {!dialog.length && error && <div role="alert" className="whitespace-pre-line rounded-xl bg-rose-50 p-3 text-rose-900">{error} <button className="underline" onClick={()=>{setError("");load();}}>Refresh</button></div>}
    {loading?<div><span role="status" className="sr-only">Loading calendar…</span><CalendarSkeleton/></div>:view==="List"?<section className="space-y-3 rounded-2xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{visible.length} posts</h2>
        <button className={primary} disabled={!selected.length} onClick={()=>review(selected.map(key=>posts.find(p=>id(p)===key)))}>Schedule selected ({selected.length})</button></div>
      {!visible.length && <p>No matching posts.</p>}
      {visible.map(p=><div key={id(p)} className="flex items-center gap-3 border-t pt-3">
        {editable(p) && <input type="checkbox" aria-label={"Select "+label(p)} checked={selected.includes(id(p))}
          disabled={selected.length>=25 && !selected.includes(id(p))} onChange={e=>select(e.target.checked?[...selected,id(p)]:selected.filter(k=>k!==id(p)))}/>}
        <span className="shrink-0 text-xs text-slate-600">{dateFor(p).toLocaleDateString()}</span>{card(p)}</div>)}
    </section>:<section className="overflow-hidden rounded-2xl border bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h2 className="font-bold">{heading}</h2>
        <div className="flex gap-2"><button className={field} onClick={()=>setAnchor(new Date())}>Today</button>
          {[-1,1].map(step=><button key={step} className={field} aria-label={(step<0?"Previous ":"Next ")+view} onClick={()=>move(step)}>
            {step<0?<ChevronLeft size={16}/>:<ChevronRight size={16}/>}</button>)}</div>
      </div>
      <div className="custom-scrollbar overflow-x-auto"><div className={view==="Day"?"":"grid min-w-[770px] grid-cols-7"}>
        {days.map(day=>{
          const key=localDay(day);
          const rows=visible.filter(p=>localDay(dateFor(p))===key);
          return <div key={key} data-date={key} onDragOver={e=>{if(drag)e.preventDefault();}}
            onDrop={e=>{e.preventDefault();if(drag)review([drag],day);setDrag(null);}}
            className={"min-h-28 min-w-0 space-y-2 border-r border-t border-slate-100 p-2 "+(key===localDay(now)?"bg-blue-50/60":view==="Month" && day.getMonth()!==anchor.getMonth()?"bg-slate-50":"bg-white")}>
            <div className="flex items-center justify-between">
              <button className="rounded-lg px-1 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-100" onClick={()=>{setAnchor(day);setView("Day");}}>
                {day.toLocaleDateString(undefined,{weekday:"short",day:"numeric"})}</button>
              {key>=localDay(now) && <Link aria-label={"Create post on "+key} href={"/publisher?date="+key} className="rounded-lg p-1 text-blue-700 hover:bg-blue-100"><Plus size={16}/></Link>}
            </div>
            {rows.map(card)}
            {view==="Day" && !rows.length && <p className="p-3 text-sm text-slate-500">No matching posts for this day.</p>}
          </div>;
        })}
      </div></div>
    </section>}
    {dialog.length>0 && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
      <form ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Post schedule" onSubmit={save} className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 font-bold"><Clock size={18}/>Post schedule</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={()=>{open([]);setError("");}}><X size={18}/></button></div>
        {dialog.map((p,i)=><div key={id(p)} className="rounded-xl bg-slate-50 p-3 text-sm">
          <strong>{i+1}. {label(p)}</strong><p>{p.status} · {dateFor(p).toLocaleString()}</p>
          <p>{p.channelDetails?.map(c=>c.name).join(", ") || "No target channels recorded"}</p>
          {dialog.length===1 && <p className="mt-2 whitespace-pre-wrap break-words">{p.description}</p>}
        </div>)}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        {editable(dialog[0]) && <>
          <label className="block text-sm">Start time · {timezone}<input className={field+" mt-1 block w-full"} required type="datetime-local" value={slot} onChange={e=>setSlot(e.target.value)}/></label>
          {dialog.length>1 && <label className="block text-sm">Minutes between posts in the order above<input type="number" min="1" max="10080" required className={field+" block w-full"} value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="submit" disabled={busy} className={primary}>{busy?"Saving…":"Confirm schedule"}</button>
            {dialog.length===1 && <Link href="/publisher" onClick={()=>{try{localStorage.setItem("edit_post",JSON.stringify(dialog[0]));}catch{}}} className="rounded-xl border border-[#DCE4F0] bg-white hover:bg-[#F7F8FC] px-4 py-2 text-sm font-semibold text-[#17172E]">Open in Composer</Link>}
          </div>
        </>}
        {!editable(dialog[0]) && dialog.length===1 && <div className="flex justify-end pt-1">
          <Link href="/posts" className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white">View in Content Library</Link>
        </div>}
      </form>
    </div>}
  </div>;
}
