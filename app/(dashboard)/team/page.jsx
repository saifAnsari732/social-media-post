"use client";
import { useEffect, useState } from "react";
const roles=["org_admin","manager","editor","viewer"];
const field="rounded-lg border border-slate-300 px-3 py-2 text-sm";
async function call(action,body) {
  const res=await fetch("/api/workspace-team/"+action,body ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)} : {cache:"no-store"});
  const data=await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}
export default function TeamPage() {
  const [members,setMembers]=useState([]);
  const [invites,setInvites]=useState([]);
  const [workspaces,setWorkspaces]=useState([]);
  const [current,setCurrent]=useState("");
  const [email,setEmail]=useState("");
  const [role,setRole]=useState("editor");
  const [message,setMessage]=useState("");
  async function load() {
    const w=await call("workspaces"); setWorkspaces(w.items); setCurrent(w.current);
    try { const m=await call("members"); setMembers(m.members); setInvites(m.invites); } catch { setMembers([]); }
  }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
  async function invite(e) {
    e.preventDefault();
    try { await call("invite",{email,role}); setEmail(""); setMessage("Invitation sent."); await load(); }
    catch(e) {setMessage(e.message);}
  }
  async function change(id) {
    try { await call("switch",{organizationId:id}); window.location.assign("/dashboard"); }
    catch(e) {setMessage(e.message);}
  }
  return <main className="mx-auto max-w-4xl space-y-5 p-6">
    <h1 className="text-2xl font-bold">Team and workspaces</h1>
    {message && <p role="status" className="rounded bg-indigo-50 p-3">{message}</p>}
    <label className="block">Current workspace
      <select className={field+" ml-3"} value={current} onChange={e=>change(e.target.value)}>
        {workspaces.map(w=><option key={w.organizationId} value={w.organizationId}>{w.name}</option>)}
      </select>
    </label>
    <form className="flex flex-wrap gap-3 rounded-xl border bg-white p-4" onSubmit={invite}>
      <input className={field} type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="Member email"/>
      <select className={field} value={role} onChange={e=>setRole(e.target.value)}>{roles.map(r=><option key={r}>{r}</option>)}</select>
      <button className="rounded-lg bg-indigo-600 px-4 text-white">Send invitation</button>
    </form>
    <section className="space-y-2 rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Members</h2>
      {members.map(m=><p key={m.userId}>{m.user?.name} · {m.user?.email} · {m.role}</p>)}
      {!members.length && <p className="text-sm text-slate-500">Member management requires workspace permission.</p>}
      <h2 className="font-semibold">Pending invitations</h2>
      {invites.map((i,n)=><p key={n}>{i.email} · {i.role} · expires {new Date(i.expiresAt).toLocaleDateString()}</p>)}
    </section>
  </main>;
}
