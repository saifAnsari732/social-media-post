"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";

export default function Onboarding() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ skipped: [], aiConfigured: false });
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(["/api/auth/me", "/api/marketing/profile", "/api/accounts", "/api/post", "/api/onboarding"].map(async path => {
      const r = await fetch(path, { cache: "no-store", signal: controller.signal });
      if (!r.ok) throw new Error("Setup status could not be loaded.");
      return r.json();
    })).then(([me, profile, accounts, posts, progress]) => {
      setState({ me, profile: profile.profile, accounts: accounts.accounts || [], posts: posts.posts || [] });
      setProgress(progress);
    })
      .catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, []);
  async function skipAI() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const skipped = !progress.skipped.includes("aiProviders");
      const r = await fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "aiProviders", skipped }) });
      if (!r.ok) throw new Error("Could not save setup progress.");
      setProgress(p => ({ ...p, skipped: skipped ? ["aiProviders"] : [] }));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function test() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      for (const account of state.accounts) {
        const r = await fetch("/api/accounts/check", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: account._id }) });
        const d = await r.json();
        setChecks(old => ({ ...old, [account._id]: r.ok ? d.status : "unavailable" }));
      }
    } catch { setError("Connection check failed. Try again."); } finally { setBusy(false); }
  }
  const steps = [
    ["Account and workspace", "Your signed-in workspace", "/profile", Boolean(state?.me?.organization)],
    ["Business profile", "Add your industry, audience, timezone and brand voice", "/business-profile", Boolean(state?.profile?.approved)],
    ["Connect channels", "Connect and select your social accounts", "/accounts", Boolean(state?.accounts.length)],
    ["AI providers", progress.skipped.includes("aiProviders") ? "Skipped · resume anytime" : "Optionally configure your own provider key", "/settings", progress.aiConfigured],
    ["Test connections", "Verify each connected account with its provider", null, Boolean(state?.accounts.length && state.accounts.every(a => checks[a._id] === "reachable"))],
    ["First post", "Open the composer or review your saved posts", "/publisher", Boolean(state?.posts.length)]
  ];
  const completed = steps.filter(step => step[3] || (step[0] === "AI providers" && progress.skipped.includes("aiProviders"))).length;
  const next = steps.find(step => !step[3] && !(step[0] === "AI providers" && progress.skipped.includes("aiProviders")));
  return <div className="mx-auto max-w-3xl space-y-5">
    <header><p className="pf-eyebrow">Workspace setup</p><h1 className="text-3xl font-bold text-slate-950">Get started with Postflyr</h1>
      <p className="mt-1 text-sm text-slate-600">Resume setup anytime. Optional steps can be skipped.</p></header>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {state && <section className="pf-panel space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Setup progress</h2>
        <span className="text-sm text-slate-600">{completed} of {steps.length} steps</span>
      </div>
      <progress aria-label="Setup progress" className="w-full accent-blue-700" value={completed} max={steps.length}/>
      {next ? <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700">Next step · {next[0]}</p>
        {next[2] ? <Link href={next[2]} className="pf-button pf-primary">Continue <ArrowRight size={15}/></Link> :
          <button className="pf-button pf-primary" disabled={busy || !state.accounts.length} onClick={test}>Test connections</button>}
      </div> : <Link href="/publisher" className="pf-text-link">Open composer <ArrowRight size={15}/></Link>}
    </section>}
    {!state ? <p role="status">Loading setup…</p> : <ol className="space-y-3">{steps.map(([title, detail, href, done], i) =>
      <li key={title} className="pf-panel flex flex-wrap items-center gap-3">
        {done ? <CheckCircle2 className="text-emerald-700"/> : <Circle className="text-slate-400"/>}
        <div className="min-w-0 flex-1"><h2 className="font-semibold">{i + 1}. {title}</h2><p className="text-sm text-slate-600">{detail}</p></div>
        {title === "AI providers" && !done && <button className="pf-button pf-secondary" disabled={busy} onClick={skipAI}>
          {progress.skipped.includes("aiProviders") ? "Resume" : "Skip"}</button>}
        {href ? <Link className="pf-button pf-secondary" href={href}>Open <ArrowRight size={15}/></Link> :
          <button className="pf-button pf-secondary" disabled={busy || !state.accounts.length} onClick={test}>{busy ? "Testing…" : "Test"}</button>}
      </li>)}</ol>}
    {Object.keys(checks).length > 0 && <ul role="status" className="pf-panel text-sm">{state.accounts.map(a =>
      <li key={a._id}>{a.name || a.platform} · {checks[a._id] || "Not tested"}</li>)}</ul>}
    <Link className="pf-text-link" href="/dashboard">Return to dashboard <ArrowRight size={15}/></Link>
  </div>;
}
