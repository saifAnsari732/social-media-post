"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
export default function JoinTeam() {
  const [ready,setReady]=useState(null);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const token=window.location.hash.slice(1);
    if (/^[a-f0-9]{64}$/.test(token)) sessionStorage.setItem("postfly_invite",token);
    fetch("/api/auth/me").then(r=>setReady(r.ok)).catch(()=>setReady(false));
  },[]);
  async function accept() {
    try {
      const res=await fetch("/api/workspace-team/accept",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({token:sessionStorage.getItem("postfly_invite")})});
      const data=await res.json();
      if (!res.ok) throw new Error(data.error);
      sessionStorage.removeItem("postfly_invite"); window.location.assign("/dashboard");
    } catch(e) {setMessage(e.message);}
  }
  return <main className="mx-auto max-w-md space-y-4 p-8">
    <h1 className="text-2xl font-bold">Workspace invitation</h1>
    <p>Sign in with the invited email and verify it before accepting.</p>
    {ready === false ? <Link className="text-indigo-700 underline" href="/login">Sign in or register</Link> :
      ready && <button className="rounded bg-indigo-600 px-4 py-2 text-white" onClick={accept}>Accept invitation</button>}
    {message && <p role="status">{message}</p>}
  </main>;
}
