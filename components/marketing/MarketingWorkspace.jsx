"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ListSkeleton } from "@/components/ui/Skeletons";
import { AGENTS, LEAD_STATUSES } from "@/lib/marketingConstants.mjs";
import { parseLeadCsv } from "@/lib/leadCsv.mjs";
import StreamingAssistant from "@/components/marketing/StreamingAssistant";

const fields = [
  ["name","Business name"],["description","Business description"],["industry","Industry"],
  ["category","Business category"],["website","Website"],["location","Location"],["markets","Target markets"],["language","Preferred language"],
  ["contact","Contact information"],["products","Products, prices, benefits and target customers"],
  ["logoUrl","Brand logo HTTPS URL"],["primaryColor","Primary color, hex"],["secondaryColor","Secondary color, hex"],
  ["typography","Typography"],["contentPreferences","Content preferences"],
  ["brandVoice","Brand voice and tone"],["visualGuidelines","Visual guidelines"],
  ["avoidClaims","Words and claims to avoid"],["goals","Marketing goals"],["competitors","Known competitors"],
  ["audiencePersonas","Audience personas"],["preferredPhrases","Preferred phrases"],
  ["approvedClaims","Approved factual claims"],["defaultCta","Default call to action"],
  ["referenceImages","Approved reference image HTTPS URLs, one per line"],
  ["timezone","IANA timezone"]
];
const panel = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const button = "rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800";
async function request(action, body) {
  const res = await fetch("/api/marketing/" + action, body === undefined ? {cache:"no-store"} : {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function Notice({message}) {
  return message ? <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{message}</p> : null;
}
function Profile() {
  const [profile,setProfile] = useState({timezone:"Asia/Kolkata"});
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(()=>{ request("profile").then(d=>setProfile(d.profile || {timezone:"Asia/Kolkata"})).catch(e=>setMessage(e.message)); },[]);
  function change(key,value) { setProfile(p=>({...p,[key]:value,approved:false})); }
  async function save(e) {
    e.preventDefault(); setBusy(true);
    try { await request("profile",profile); setMessage("Business profile saved."); }
    catch(e) { setMessage(e.message); } finally { setBusy(false); }
  }
  return <form onSubmit={save} className={panel + " space-y-4"}>
    <div className="grid gap-4 md:grid-cols-2">{fields.map(([key,label])=><label key={key} className="space-y-1 text-sm font-medium">
      <span>{label}</span>{key === "referenceImages" ? <textarea className={input} rows={3} value={profile[key] || ""}
        onChange={e=>change(key,e.target.value)} maxLength={4000}/> : <input className={input} value={profile[key] || ""} required={key==="name" || key==="timezone"}
        onChange={e=>change(key,e.target.value)} maxLength={4000}/>}
    </label>)}</div>
    <section className="space-y-3">
      <h2 className="font-semibold">Products and services</h2>
      {(profile.productList || []).map((product,index)=><div key={index} className="grid gap-2 rounded border p-3 md:grid-cols-2">
        {[["name","Name"],["description","Description"],["price","Price"],["imageUrl","Image HTTPS URL"],
          ["category","Category"],["usp","Unique selling point"],["benefits","Benefits"],["audience","Target customers"]]
          .map(([key,label])=><label key={key} className="text-sm">{label}<input className={input} required={key==="name"}
            value={product[key] || ""} onChange={e=>change("productList",profile.productList.map((p,i)=>i===index?{...p,[key]:e.target.value}:p))}/></label>)}
        <button type="button" className={secondary} onClick={()=>change("productList",profile.productList.filter((_,i)=>i!==index))}>Remove product</button>
      </div>)}
      <button type="button" className={secondary} disabled={(profile.productList || []).length>=50}
        onClick={()=>change("productList",[...(profile.productList || []),{name:""}])}>Add product</button>
    </section>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(profile.approved)}
      onChange={e=>setProfile(p=>({...p,approved:e.target.checked}))}/> Approve this profile for AI agents</label>
    <button type="submit" className={button} disabled={busy}>Save profile</button><Notice message={message}/>
  </form>;
}
const planFields=[["title","Title"],["description","Description"],["objective","Objective"],["audience","Audience"],
  ["budgetEstimate","Estimated budget"],["duration","Duration"],["recommendation","Recommendation"]];
function CampaignPlans({revision}) {
  const [plans,setPlans]=useState([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function load() { const d=await request("plans"); setPlans(d.items); }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[revision]);
  function change(id,key,value) {setPlans(old=>old.map(p=>p._id===id?{...p,[key]:value}:p));}
  async function save(plan,status) {
    setBusy(true);
    try {await request("plans",{...plan,id:plan._id,status}); await load(); setMessage(status==="approved"?"Plan approved.":"Draft saved.");}
    catch(e) {setMessage(e.message);} finally {setBusy(false);}
  }
  return <section className={panel+" space-y-3"}>
    <h2 className="font-semibold">Saved campaign plans</h2><Notice message={message}/>
    {!plans.length && <p className="text-sm text-slate-500">Save a recommendation from the campaign planner to review it here.</p>}
    {plans.map(plan=><article key={plan._id} className="space-y-3 rounded-xl border border-slate-200 p-4">
      <p className="text-sm font-semibold text-blue-700">{plan.status==="approved"?"Approved":"Draft"}</p>
      <div className="grid gap-3 md:grid-cols-2">{planFields.map(([key,label])=><label key={key} className="space-y-1 text-sm">
        <span>{label}</span><textarea className={input} rows={2} maxLength={2000} value={plan[key] || ""}
          onChange={e=>change(plan._id,key,e.target.value)}/></label>)}</div>
      <div className="flex flex-wrap gap-2">
        <button className={secondary} disabled={busy} onClick={()=>save(plan,"draft")}>Save draft</button>
        <button className={button} disabled={busy} onClick={()=>save(plan,"approved")}>Approve plan</button>
      </div>
    </article>)}
  </section>;
}
function AIWorkspace() {
  const path = usePathname();
  const [data,setData] = useState(null);
  const [agent,setAgent] = useState("market");
  const [question,setQuestion] = useState("");
  const [result,setResult] = useState(null);
  const [runId,setRunId]=useState("");
  const [planRevision,setPlanRevision]=useState(0);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [enabled,setEnabled] = useState(Object.keys(AGENTS));
  const [daily,setDaily] = useState(false);
  async function load() {
    const d = await request("agents"); setData(d);
    setEnabled(d.controls.enabled || Object.keys(AGENTS)); setDaily(Boolean(d.controls.dailyEnabled));
  }
  useEffect(()=>{ load().catch(e=>setMessage(e.message)); },[]);
  useEffect(()=>{
    const section = path.split("/")[2];
    const map = {"daily-research":"market",competitors:"competitors",audience:"audience",festivals:"festivals",
      "campaign-planner":"campaign",assistant:"assistant","performance-coach":"performance"};
    if (map[section]) setAgent(map[section]);
  },[path]);
  async function run(e) {
    e.preventDefault(); setBusy(true); setMessage(""); setResult(null);
    try { const d=await request("run",{agent,question}); setResult(d.result); setRunId(d.runId); await load(); }
    catch(e) { setMessage(e.message); } finally { setBusy(false); }
  }
  async function savePlan(index) {
    setBusy(true);
    try {await request("plans",{runId,itemIndex:index}); setPlanRevision(n=>n+1); setMessage("Campaign plan saved for review.");}
    catch(e) {setMessage(e.message);} finally {setBusy(false);}
  }
  async function controls() {
    setBusy(true);
    try { await request("controls",{enabled,dailyEnabled:daily}); setMessage("Agent settings saved."); await load(); }
    catch(e) { setMessage(e.message); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <div className={panel + " space-y-3"}>
      <p className="text-sm text-slate-600">AI recommendations require review. Campaigns are never published or funded automatically.</p>
      {data && !data.profileReady && <Link className="text-blue-700 underline" href="/business-profile">Approve your business profile first</Link>}
      <p className="text-sm">Credits used this month · {data?.used ?? "…"}</p>
      <form onSubmit={run} className="space-y-3">
        <label className="block text-sm">Agent<select className={input} value={agent} onChange={e=>setAgent(e.target.value)}>
          {Object.entries(AGENTS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label className="block text-sm">Request<textarea className={input} value={question} maxLength={4000}
          onChange={e=>setQuestion(e.target.value)} placeholder="Describe the market or campaign question"/></label>
        <button type="submit" className={button} disabled={busy || !data?.profileReady || !enabled.includes(agent)}>{busy?"Working…":"Run agent"}</button>
      </form>
      <Notice message={message}/>
    </div>
    {result && <section className={panel + " space-y-3"}>
      <h2 className="font-semibold">Recommendations</h2><p className="whitespace-pre-wrap text-sm">{result.summary}</p>
      {result.items.map((item,i)=><article key={i} className="rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">{item.title}</h3><p>{item.description}</p><p>{item.recommendation}</p>
        {item.objective && <p>Objective · {item.objective}</p>}
        {item.budgetEstimate && <p>Estimated budget · {item.budgetEstimate}</p>}
        {runId && data?.history?.find(r=>r.runId===runId)?.agent==="campaign" &&
          <button className={secondary+" mr-3"} disabled={busy} onClick={()=>savePlan(i)}>Save plan</button>}
        <Link className="text-blue-700 underline" href={"/publisher?idea="+encodeURIComponent(item.title+"\n"+item.recommendation)}>Open in composer</Link>
      </article>)}
      {result.sources.map((s,i)=><a key={i} className="block text-sm text-blue-700 underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a>)}
      {!result.sources.length && <p className="text-xs text-slate-500">No verified source links returned.</p>}
    </section>}
    {path.startsWith("/ai-marketing/campaign-planner") && <CampaignPlans revision={planRevision}/>}
    <section className={panel + " space-y-3"}>
      <h2 className="font-semibold">Agent controls</h2>
      <div className="grid gap-2 sm:grid-cols-2">{Object.entries(AGENTS).map(([k,v])=><label key={k} className="flex gap-2 text-sm">
        <input type="checkbox" checked={enabled.includes(k)} onChange={e=>setEnabled(old=>e.target.checked?[...old,k]:old.filter(x=>x!==k))}/>{v}
      </label>)}</div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={daily} onChange={e=>setDaily(e.target.checked)}/> Run research on the first scheduler check after 10 AM local time</label>
      <button className={secondary} disabled={busy} onClick={controls}>Save controls</button>
    </section>
    <section className={panel}><h2 className="mb-3 font-semibold">Run history</h2>
      {!data?.history?.length && <p className="text-sm text-slate-500">No runs yet.</p>}
      {data?.history?.map(r=><details key={r.runId} className="border-b py-2 text-sm"><summary className="cursor-pointer">{AGENTS[r.agent]} · {r.status} · {new Date(r.createdAt).toLocaleString()}</summary>
        <p className="whitespace-pre-wrap">{r.result?.summary || r.error || ""}</p>
        {r.result?.items?.map((i,n)=><p key={n}>{i.title} · {i.recommendation}</p>)}
      </details>)}
    </section>
  </div>;
}
function CRM() {
  const path=usePathname();
  const dueOnly=path==="/crm/follow-ups";
  const [owner,setOwner]=useState("");
  const [source,setSource]=useState("");
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState([]);
  const [target,setTarget]=useState("");
  const [report,setReport]=useState({counts:{},total:0,employees:[],campaigns:[]});
  const sequence=useRef(0);
  const [items,setItems]=useState([]);
  const [members,setMembers]=useState([]);
  const [message,setMessage]=useState("");
  const [q,setQ]=useState("");
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const [csvRows,setCsvRows]=useState([]);
  const [revision,refresh]=useState(0);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{request("members").then(m=>setMembers(m.items)).catch(e=>setMessage(e.message));},[]);
  useEffect(()=>{
    const current=++sequence.current;
    setSelected([]); setLoading(true);
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({q,status,source,owner,due:dueOnly?"1":"0",offset:String(page*50)});
      request("leads?"+params).then(d=>{
        if(current!==sequence.current) return;
        if(page && !d.items.length) {setPage(0);return;}
        setItems(d.items); setReport(d);
      }).catch(e=>{if(current===sequence.current){setItems([]); setMessage(e.message);}})
        .finally(()=>{if(current===sequence.current) setLoading(false);});
    },180);
    return ()=>{clearTimeout(timer);sequence.current++;};
  },[q,status,source,owner,page,dueOnly,revision]);
  async function action(name,body) {
    setBusy(true); setMessage("");
    try { const d=await request(name,body); refresh(n=>n+1); setMessage(name==="assign" ? "Updated "+d.updated+" leads." : name.startsWith("import-") ? "Imported "+d.imported+" new leads." : "Lead saved."); return true; }
    catch(e) { setMessage(e.message); return false; } finally { setBusy(false); }
  }
  const counts=report.counts;
  return <div className="space-y-4">
    <div className={panel + " space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{dueOnly?"Due follow-ups":"Lead pipeline"} · {report.total}</h2>
        <Link className={secondary} href={dueOnly?"/crm":"/crm/follow-ups"}>{dueOnly?"All leads":"Due follow-ups"}</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{LEAD_STATUSES.map(s=><button key={s} aria-pressed={status===s} onClick={()=>{setPage(0);setStatus(status===s?"":s);}}
        className={status===s?button:secondary}>{s} · {counts[s] ?? "…"}</button>)}</div>
      <button className={secondary} disabled={busy} onClick={()=>action("import-leads",{})}>Import synced Meta and Google leads</button>
      <Link href="/lead-automation" className="text-blue-700 underline">Lead automation and notifications</Link>
      <div className="flex flex-wrap items-center gap-3">
        <a className={secondary} href="/api/marketing/export">Export CSV</a>
        <label className="text-sm">Import CSV <input type="file" accept=".csv,text/csv" onChange={async e=>{
          setCsvRows([]); const file=e.target.files?.[0]; if (!file) return;
          try { if (file.size>1000000) throw new Error("CSV exceeds 1 MB."); setCsvRows(parseLeadCsv(await file.text())); }
          catch(error) { setMessage(error.message); }
        }}/></label>
      </div>
      {csvRows.length>0 && <div className="space-y-2 rounded border p-3 text-sm">
        <p>Review {csvRows.length} rows before importing. Existing emails will be skipped.</p>
        {csvRows.slice(0,5).map((r,i)=><p key={i}>{r.name} · {r.email}</p>)}
        <button className={button} disabled={busy} onClick={async()=>{if(await action("import-csv",{rows:csvRows})) setCsvRows([]);}}>Confirm import</button>
        <button className={secondary} onClick={()=>setCsvRows([])}>Cancel</button>
      </div>}
      <form className="grid gap-2 sm:grid-cols-3" onSubmit={e=>{e.preventDefault(); const f=e.currentTarget; const d=Object.fromEntries(new FormData(f)); action("lead",d).then(ok=>{if(ok) f.reset();});}}>
        <input className={input} name="name" aria-label="Lead name" required placeholder="Lead name"/>
        <input className={input} name="email" aria-label="Lead email" type="email" placeholder="Email"/>
        <input className={input} name="phone" aria-label="Lead phone" placeholder="Phone"/>
        <button type="submit" className={button} disabled={busy}>Add lead</button>
      </form>
      <Notice message={message}/>
    </div>
    <div className={panel + " space-y-3"}>
      <div className="grid gap-3 md:grid-cols-3">
        <input className={input} aria-label="Search leads or campaigns" placeholder="Search leads or campaigns" value={q} onChange={e=>{setPage(0);setQ(e.target.value);}}/>
        <select aria-label="Filter by employee" className={input} value={owner} onChange={e=>{setPage(0);setOwner(e.target.value);}}>
          <option value="">All employees</option><option value="unassigned">Unassigned</option>
          {members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}
        </select>
        <select aria-label="Filter by source" className={input} value={source} onChange={e=>{setPage(0);setSource(e.target.value);}}>
          <option value="">All sources</option>{["Meta","Google Ads","Manual","CSV"].map(s=><option key={s}>{s}</option>)}
        </select>
      </div>
      <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-semibold">Employee and campaign performance</summary>
        <div className="grid gap-4 py-3 md:grid-cols-2">{["employees","campaigns"].map(group=><div key={group}>
          <h3 className="font-semibold capitalize">{group}</h3>
          {report[group].map(row=><div key={row.key} className="flex flex-wrap justify-between gap-2 border-b py-2">
            <span>{group==="employees"?members.find(m=>m.userId===row.key)?.name || (row.key==="unassigned"?"Unassigned":"Former member"):row.key}</span>
            <span>{row.converted} of {row.total} converted · {Math.round(row.converted*100/row.total)}%</span>
          </div>)}
        </div>)}</div>
      </details>
      {selected.length>0 && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 p-3">
        <select aria-label="Assign selected leads" className={input+" max-w-xs"} value={target} onChange={e=>setTarget(e.target.value)}>
          <option value="">Unassign</option>{members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}
        </select>
        <button disabled={busy || loading} className={button} onClick={()=>action("assign",{ids:selected,assignee:target})}>Update {selected.length} selected</button>
      </div>}
      {status && <button className={secondary} onClick={()=>setStatus("")}>Clear {status} filter</button>}
      {loading?<div><span role="status" className="sr-only">Loading leads…</span><ListSkeleton rows={3}/></div>:!items.length?<p className="text-sm text-slate-500">{dueOnly?"No follow-ups due.":"No matching leads."}</p>:
        items.map(lead=><div key={lead.id+":"+lead.updatedAt} className="flex items-start gap-3">
          <input className="mt-4 h-4 w-4 accent-indigo-600" aria-label={"Select "+lead.name} type="checkbox" checked={selected.includes(lead.id)}
            onChange={e=>setSelected(old=>e.target.checked?[...old,lead.id]:old.filter(id=>id!==lead.id))}/>
          <LeadEditor lead={lead} members={members} save={d=>action("lead",d)} busy={busy}/>
        </div>)}
      {report.total>50 && <div className="flex items-center justify-between">
        <button className={secondary} disabled={!page || loading} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(report.total/50)}</span>
        <button className={secondary} disabled={(page+1)*50>=report.total || loading} onClick={()=>setPage(page+1)}>Next</button>
      </div>}
    </div>
  </div>;
}
function LeadEditor({lead,members,save,busy}) {
  const [status,setStatus]=useState(lead.status);
  const [notes,setNotes]=useState(lead.notes || "");
  const [assignee,setAssignee]=useState(lead.assignee || "");
  const [followUpAt,setFollowUp]=useState(lead.followUpAt ? new Date(lead.followUpAt).toISOString().slice(0,16) : "");
  return <form className="space-y-2 border-b py-3" onSubmit={e=>{e.preventDefault();save({id:lead.id,status,notes,assignee,followUpAt:followUpAt?followUpAt+"Z":null});}}>
    <h3 className="font-semibold">{lead.name} · {lead.source}</h3><p className="text-sm text-slate-600">{lead.email} {lead.phone}</p>
    <div className="grid gap-2 sm:grid-cols-3">
      <select aria-label="Lead status" className={input} value={status} onChange={e=>setStatus(e.target.value)}>{LEAD_STATUSES.map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="Lead assignee" className={input} value={assignee} onChange={e=>setAssignee(e.target.value)}><option value="">Unassigned</option>
        {members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}</select>
      <label className="text-xs">Follow-up (UTC)<input className={input} type="datetime-local" value={followUpAt} onChange={e=>setFollowUp(e.target.value)}/></label>
    </div>
    <textarea aria-label="Lead notes" className={input} placeholder="Notes" maxLength={4000} value={notes} onChange={e=>setNotes(e.target.value)}/>
    <button type="submit" className={secondary} disabled={busy}>Save lead</button>
    <details className="text-xs text-slate-500"><summary>Activity history</summary>{lead.activity?.map((a,i)=><p key={i}>{a.type} · {new Date(a.at).toLocaleString()} {a.status}</p>)}</details>
  </form>;
}
export default function MarketingWorkspace({area}) {
  const pathname=usePathname();
  const title={profile:"Business Profile",ai:"AI Marketing Hub",crm:"Lead CRM"}[area];
  return <div className="mx-auto max-w-6xl space-y-5">
    <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
    <nav aria-label="Marketing tools" className="custom-scrollbar flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5">
      {[["Business profile","/business-profile"],["AI hub","/ai-marketing"],["Research","/ai-marketing/daily-research"],
        ["Competitors","/ai-marketing/competitors"],["Audience","/ai-marketing/audience"],["Events","/ai-marketing/festivals"],
        ["Campaign planner","/ai-marketing/campaign-planner"],["Assistant","/ai-marketing/assistant"],["Lead CRM","/crm"]]
        .map(([label,href])=><Link aria-current={pathname===href?"page":undefined} className={"shrink-0 rounded-xl px-3 py-2.5 text-sm font-semibold "+(pathname===href?"bg-blue-50 text-blue-800":"text-slate-600 hover:bg-slate-50")} key={href} href={href}>{label}</Link>)}
    </nav>
    {area==="ai" && pathname==="/ai-marketing/assistant" && <StreamingAssistant/>}
    {area==="profile"?<Profile/>:area==="ai"?<AIWorkspace/>:<CRM/>}
  </div>;
}
