"use client";
import { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import { ListSkeleton } from "@/components/ui/Skeletons";
import styles from "./social.module.css";

const tabs = ["Accounts","Posts","Comments","Inbox","Team","Sync logs","Settings","Activity"];
const routes = ["accounts","posts","comments","inbox","team","logs","accounts","activity"];
const key = x => `${x.platform}:${x.account || x.id}:${x.id}`;
async function api(path, body) {
  const res = await fetch("/api/social/"+path,body ? { method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body) } : { cache:"no-store" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}
export default function SocialWorkspace() {
  const [tab,setTab] = useState(0), [items,setItems] = useState([]), [loading,setLoading] = useState(true);
  const [error,setError] = useState(""), [search,setSearch] = useState(""), [platform,setPlatform] = useState("");
  const [status,setStatus] = useState(""), [offset,setOffset] = useState(0), [next,setNext] = useState(null);
  const [selected,setSelected] = useState(null), [messages,setMessages] = useState([]), [text,setText] = useState("");
  const [ticket,setTicket] = useState(""), [choices,setChoices] = useState([]), [checked,setChecked] = useState([]);
  const [team,setTeam] = useState([]), [detail,setDetail] = useState(null), [busy,setBusy] = useState(false);
  const [note,setNote] = useState(""), [tags,setTags] = useState("");
  const [localItems,setLocalItems] = useState([]), [from,setFrom] = useState(""), [to,setTo] = useState("");
  const [attachmentUrl,setAttachmentUrl] = useState(""), [attachmentType,setAttachmentType] = useState("image");
  const [inboxView,setInboxView] = useState("");
  const [responseTime,setResponseTime] = useState(null);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ q:search,platform,status,offset:String(offset),from,to,
        mine:inboxView==="mine"?"1":"",unassigned:inboxView==="unassigned"?"1":"" });
      if (tab===1 && ["Draft","Scheduled","Failed","Partial"].includes(status)) {
        const d = await api("local-posts?"+params);
        setItems([]);setLocalItems(d.items);setNext(d.next ?? null);return;
      }
      const d = await api(routes[tab]+"?"+params);
      setItems(d.items || []); setNext(d.next ?? null);
      if (tab===1 && !status && !platform && !search && !from && !to && !offset) {
        const local = await api("local-posts");setLocalItems(local.items);
      } else setLocalItems([]);
    } catch (e) { setError(e.message); setItems([]); }
    finally { setLoading(false); }
  },[tab,search,platform,status,offset,from,to,inboxView]);
  useEffect(()=>{ const t = setTimeout(load,200); return ()=>clearTimeout(t); },[load]);
  useEffect(()=>{
    const t = new URLSearchParams(window.location.search).get("ticket");
    if (t) api("selection?ticket="+encodeURIComponent(t)).then(d=>{ setTicket(t);setChoices(d.accounts); }).catch(e=>toast.error(e.message));
    api("team").then(d=>setTeam(d.items)).catch(()=>{});
  },[]);
  async function act(path,body,refresh=true) {
    setBusy(true);
    try { const d = await api(path,body); if (refresh) { toast.success("Operation completed"); await load(); } return d; }
    catch(e) { toast.error(e.message); return null; } finally { setBusy(false); }
  }
  function changeTab(n) {
    setTab(n);setSearch("");setPlatform("");setStatus("");setOffset(0);setSelected(null);setDetail(null);setText("");setFrom("");setTo("");setLocalItems([]);setInboxView("");
  }
  async function conversation(c) {
    setSelected(c);setText("");setNote("");setTags((c.data.tags || []).join(", "));setMessages([]);
    try {
      const p = new URLSearchParams({ platform:c.platform,account:c.account,id:c.id });
      const d = await api("messages?"+p); setMessages(d.items);setResponseTime(d.averageResponseSeconds);
    } catch(e) { toast.error(e.message); }
  }
  async function send() {
    if (!selected || (!text.trim() && !attachmentUrl.trim())) return;
    const d = await act("send",{ platform:selected.platform,account:selected.account,id:selected.id,text,
      attachment:attachmentUrl.trim()?{type:attachmentType,url:attachmentUrl.trim()}:null },false);
    if (d) { setText("");setAttachmentUrl(""); await conversation(selected); toast.success("Message sent"); }
  }
  async function assignment(changes) {
    const d = await act("assignment",{ platform:selected.platform,account:selected.account,id:selected.id,changes },false);
    if (d) { setSelected({ ...selected,data:{ ...selected.data,...changes } });setNote("");toast.success("Conversation updated");await load(); }
  }
  const accountAction = (path,a)=>act(path,{ platform:a.platform,account:a.id });
  return <main className={styles.shell}>
    <header className={styles.header}><div><div className={styles.eyebrow}>POSTFLYR WORKSPACE</div><h1>Social management</h1><p>Manage your Meta channels from one workspace.</p></div>
      <a className={styles.primary} href="/api/social/oauth/start">Connect Meta account</a></header>
    <nav className={styles.tabs}>{tabs.map((t,i)=><button key={t} className={tab===i?styles.active:""} onClick={()=>changeTab(i)}>{t}</button>)}</nav>
    {ticket && <section className={styles.card}><h2>Select accounts to connect</h2>
      {choices.length===0 && <p>No eligible Pages or linked Instagram Professional accounts were returned.</p>}
      {choices.map(c=>{const v=c.platform+":"+c.id;return <label className={styles.choice} key={v}><input type="checkbox" checked={checked.includes(v)} onChange={e=>setChecked(e.target.checked?[...checked,v]:checked.filter(x=>x!==v))}/> {c.name} · {c.platform}</label>;})}
      <button className={styles.primary} disabled={!checked.length||busy} onClick={async()=>{if(await act("select",{ticket,selected:checked})){setTicket("");window.history.replaceState({},"","/social");changeTab(0);}}}>Connect selected</button>
      <button onClick={()=>setTicket("")}>Cancel</button></section>}
    {![0,4,5,6].includes(tab) && <div className={styles.filters}>
      <input placeholder="Search…" value={search} onChange={e=>{setSearch(e.target.value);setOffset(0);}}/>
      <select value={platform} onChange={e=>{setPlatform(e.target.value);setOffset(0);}}><option value="">All platforms</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>
      <select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}><option value="">All statuses</option>
        {(tab===1?["Published","Draft","Scheduled","Failed","Partial"]:tab===2?["replied","unreplied"]:tab===5?["pending","processing","done","dead"]:["open","closed"]).map(x=><option key={x}>{x}</option>)}</select>
      {tab===1 && <><input aria-label="From date" type="date" value={from} onChange={e=>{setFrom(e.target.value);setOffset(0);}}/>
        <input aria-label="To date" type="date" value={to} onChange={e=>{setTo(e.target.value);setOffset(0);}}/></>}
      {tab===3 && <select aria-label="Inbox view" value={inboxView} onChange={e=>{setInboxView(e.target.value);setOffset(0);}}>
        <option value="">Team conversations</option><option value="mine">My conversations</option><option value="unassigned">Unassigned</option></select>}
    </div>}
    {error && <div role="alert" className={styles.card}>{error} <button onClick={load}>Retry</button></div>}
    {tab===6 && <section className={styles.card}><h2>Integration settings</h2>
      <p>Connections use Facebook Login for Business accounts with a linked Instagram Professional account.</p>
      <p>Configure the Meta app’s Page and Instagram webhook fields to point to the social webhook endpoint. App Review and the required permissions apply.</p>
    </section>}
    {loading ? <div className={styles.card} aria-busy="true"><ListSkeleton rows={3} /></div> :
      !error && items.length===0 ? <div className={styles.card}><h2>Nothing here yet</h2><p>{tab===0||tab===6?"Connect a Meta account to get started.":"Connect an account and run a sync, or adjust your filters."}</p></div> :
      tab===3 ? <div className={styles.inbox}>
        <section className={styles.card}><h2>Conversations</h2>{items.map(c=><button className={styles.row} key={key(c)} onClick={()=>conversation(c)}>{c.data.name || c.recipient}<small>{c.platform} · {c.data.status || "open"}</small></button>)}</section>
        <section className={styles.card}><h2>{selected?.data.name || "Conversation"}</h2>
          {selected ? <><div className={styles.history}>{messages.map(m=><div key={m.id} className={m.data.incoming?styles.incoming:styles.outgoing}>
            {m.data.message || "Media attachment"}{m.data.attachments && <small>Attachment included</small>}<small>{new Date(m.created_at).toLocaleString()}</small></div>)}</div>
            <textarea placeholder="Write a reply" value={text} onChange={e=>setText(e.target.value)}/>
            <details><summary>Attach media</summary><select value={attachmentType} onChange={e=>setAttachmentType(e.target.value)}>{["image","video","audio","file"].map(x=><option key={x}>{x}</option>)}</select>
              <input placeholder="HTTPS media URL" value={attachmentUrl} onChange={e=>setAttachmentUrl(e.target.value)}/></details>
            <button className={styles.primary} disabled={busy||(!text.trim()&&!attachmentUrl.trim())} onClick={send}>Send reply</button></> : <p>Select a conversation.</p>}</section>
        <section className={styles.card}><h2>Conversation details</h2>{selected && <>
          <p>Average response time {responseTime===null?"—":responseTime+" seconds"}</p>
          <label>Assignee<select value={selected.data.assignedTo || ""} onChange={e=>assignment({assignedTo:e.target.value||null})}><option value="">Unassigned</option>{team.map(u=><option key={u.userId} value={u.userId}>{u.name}</option>)}</select></label>
          <label>Priority<select value={selected.data.priority||"normal"} onChange={e=>assignment({priority:e.target.value})}>{["low","normal","high"].map(x=><option key={x}>{x}</option>)}</select></label>
          <button onClick={()=>assignment({status:selected.data.status==="closed"?"open":"closed"})}>{selected.data.status==="closed"?"Reopen":"Close"} conversation</button>
          <label>Labels<input value={tags} onChange={e=>setTags(e.target.value)} placeholder="Comma separated"/></label>
          <button onClick={()=>assignment({tags:tags.split(",").map(x=>x.trim()).filter(Boolean)})}>Save labels</button>
          <label>Internal note<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
          <button disabled={!note.trim()} onClick={()=>assignment({note})}>Save note</button>
          {(selected.data.notes||[]).map((n,i)=><p key={i}>{n.text}<small> · {new Date(n.at).toLocaleString()}</small></p>)}</>}</section>
      </div> : <div className={styles.grid}>
        {items.map((a,i)=> tab===0||tab===6 ? <article className={styles.card} key={a.platform+a.id}><div className={styles.badge}>{a.platform}</div><h2>{a.name}</h2>
          <p>{a.status} · {a.metadata?.lastSyncAt ? "Synced "+new Date(a.metadata.lastSyncAt).toLocaleString() : "Awaiting sync"}</p>
          {a.metadata?.syncError && <p role="alert">{a.metadata.syncError}</p>}
          {tab===6 && <p>Granted permissions: {(a.metadata?.granted || []).join(", ") || "Unavailable"}</p>}
          <div className={styles.actions}><button onClick={()=>accountAction("sync",a)}>Sync</button><button onClick={()=>accountAction("subscribe",a)}>Subscribe webhooks</button>
          <button onClick={()=>{if(window.confirm("Disconnect this account?")) accountAction("disconnect",a);}}>Disconnect</button></div></article>
        : tab===1 ? <article className={styles.card} key={key(a)}><div className={styles.badge}>{a.platform} · Published</div>
          {(a.data.thumbnail_url || a.data.media_url || a.data.attachments?.data?.[0]?.media?.image?.src) && <img className={styles.thumb} alt="Post preview" src={a.data.thumbnail_url || a.data.media_url || a.data.attachments?.data?.[0]?.media?.image?.src}/>}
          <p>{a.data.caption || a.data.message || "Untitled post"}</p><small>{a.published_at && new Date(a.published_at).toLocaleString()}</small>
          <button onClick={()=>setDetail(a)}>Post details</button></article>
        : tab===2 ? <article className={styles.card} key={key(a)}><div className={styles.badge}>{a.platform} · {a.replied?"Replied":"Unreplied"}</div>
          <h2>{a.data.username || a.data.from?.name || "Comment"}</h2><p>{a.data.text || a.data.message}</p>
          <small>{new Date(a.created_at).toLocaleString()}</small>
          <button onClick={()=>{setDetail(a);setText("");}}>Manage comment</button></article>
        : <article className={styles.card} key={a.userId || a.id || i}><h2>{a.name || a.kind || a.data?.type}</h2><p>{a.status || a.userId || a.platform}</p>{a.error && <p>{a.error}</p>}
          {tab===7 && <pre>{JSON.stringify(a.data,null,2)}</pre>}
          {tab===5 && a.status==="dead" && <button onClick={()=>act("retry",{id:a.id})}>Retry job</button>}</article>)}
      </div>}
    {tab===1 && localItems.length>0 && <section className={styles.card}><h2>Publishing queue and drafts</h2>
      {localItems.map((p,i)=><div key={p.id||i}><strong>{p.title || "Untitled"}</strong> · {p.status}<p>{p.description}</p></div>)}
      <a href="/posts">Open publishing history</a></section>}
    {detail && <div className={styles.overlay} onClick={()=>setDetail(null)}><section className={styles.card} onClick={e=>e.stopPropagation()}>
      <button onClick={()=>setDetail(null)}>Close</button><h2>{tab===1?"Post details":"Manage comment"}</h2>
      <p>{detail.data.caption || detail.data.text || detail.data.message}</p>
      {tab===1 ? <><p>Likes {detail.data.like_count ?? detail.data.likes?.summary?.total_count ?? "—"} · Comments {detail.data.comments_count ?? detail.data.comments?.summary?.total_count ?? "—"}</p>
        {detail.data.permalink || detail.data.permalink_url ? <a href={detail.data.permalink || detail.data.permalink_url} target="_blank" rel="noreferrer">Open on platform</a> : null}</>
      : <><textarea placeholder="Reply to comment" value={text} onChange={e=>setText(e.target.value)}/>
        <div className={styles.actions}>{["reply","hide","delete"].map(action=><button key={action} disabled={busy||(action==="reply"&&!text.trim())} onClick={async()=>{
          if(action==="delete"&&!window.confirm("Delete this comment on the platform?"))return;
          if(await act("comment",{platform:detail.platform,account:detail.account,id:detail.id,action,text}))setDetail(null);
        }}>{action}</button>)}</div></>}</section></div>}
    {![0,4,6].includes(tab) && <footer className={styles.actions}><button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-50))}>Previous</button><button disabled={next===null} onClick={()=>setOffset(next)}>Next</button><button onClick={load}>Refresh</button></footer>}
  </main>;
}
