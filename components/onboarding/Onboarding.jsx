"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";

const endpoints = { me: "/api/auth/me", profile: "/api/marketing/profile", accounts: "/api/accounts",
  progress: "/api/onboarding" };
const freshCheck = check => {
  const age = Date.now() - new Date(check?.checkedAt).getTime();
  return Boolean(check && age >= 0 && age < 86400000);
};

export default function Onboarding() {
  const [data, setData] = useState({});
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [checks, setChecks] = useState({});
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.allSettled(Object.entries(endpoints).map(async ([key, path]) => {
      const r = await fetch(path, { cache: "no-store", signal: controller.signal });
      if (!r.ok) throw new Error("Could not load " + key + " (HTTP " + r.status + ").");
      return [key, await r.json()];
    })).then(results => {
      if (controller.signal.aborted) return;
      const loaded = {}, failures = {};
      results.forEach((result, i) => {
        const key = Object.keys(endpoints)[i];
        if (result.status === "fulfilled") loaded[key] = result.value[1];
        else failures[key] = result.reason.message || "Request failed.";
      });
      setData(loaded); setErrors(failures);
      setChecks(Object.fromEntries((loaded.progress?.connectionChecks || [])
        .filter(freshCheck).map(c => [c.accountId, c])));
      setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  const accounts = data.accounts?.accounts || [];
  const progress = data.progress || {};
  async function update(body) {
    const r = await fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || "Could not save setup progress.");
    return result;
  }
  async function skipAI() {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const skipped = !(progress.skipped || []).includes("aiProviders");
      await update({ step: "aiProviders", skipped });
      setData(d => ({ ...d, progress: { ...d.progress, skipped: skipped ? ["aiProviders"] : [] } }));
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  }
  async function test() {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      for (const account of accounts) {
        try {
          const { check } = await update({ step: "checkConnection", accountId: String(account._id) });
          setChecks(old => ({ ...old, [account._id]: check }));
        } catch (e) { setMessage(e.message); }
      }
    } finally { setBusy(false); }
  }

  const skipped = (progress.skipped || []).includes("aiProviders");
  const verified = accounts.length > 0 && accounts.every(a => freshCheck(checks[a._id]) &&
    checks[a._id].status === "reachable" && checks[a._id].canPublish === true);
  const steps = [
    ["Account and workspace", "Review your workspace or create another in Team.", "/team", Boolean(data.me?.organization)],
    ["Business profile", "Add industry, audience, language, timezone and brand voice. Approve the profile for AI agents.", "/business-profile", Boolean(data.profile?.profile?.approved)],
    ["Connect channels", "Connect and select your social accounts.", "/accounts", accounts.length > 0],
    ["AI providers", skipped ? "Skipped · resume anytime" : "Optionally configure your own provider in Settings → API & AI.", "/settings", Boolean(progress.aiConfigured) || skipped],
    ["Test connections", "Check each account and its publishing permission.", null, verified],
    ["First post", "Open the composer or review your saved posts.", "/publisher", Boolean(progress.hasPosts)]
  ];
  const completed = steps.filter(s => s[3]).length;
  const next = steps.find(s => !s[3]);
  return <div className="mx-auto max-w-3xl space-y-5">
    <header><p className="pf-eyebrow">Workspace setup</p><h1 className="text-3xl font-bold text-slate-950">Get started with Postflyr</h1>
      <p className="mt-1 text-sm text-slate-600">Resume setup anytime. Optional steps can be skipped.</p></header>
    {message && <p role="alert" className="text-red-700">{message}</p>}
    {Object.keys(errors).length > 0 && <section role="alert" className="pf-panel space-y-2">
      {Object.values(errors).map(e => <p key={e} className="text-sm text-red-700">{e}</p>)}
      <button className="pf-button pf-secondary" disabled={busy || loading} onClick={() => setRevision(r => r + 1)}>Retry loading</button>
    </section>}
    {loading ? <p role="status">Loading setup…</p> : <>
      <section className="pf-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Setup progress</h2>
          <span className="text-sm text-slate-600">{completed} of {steps.length} steps</span>
        </div>
        <progress aria-label="Setup progress" className="w-full accent-blue-700" value={completed} max={steps.length}/>
        {next ? <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-700">Next step · {next[0]}</p>
          {next[2] ? <Link href={next[2]} className="pf-button pf-primary">Continue <ArrowRight size={15}/></Link> :
            <button className="pf-button pf-primary" disabled={busy || !accounts.length} onClick={test}>Test connections</button>}
        </div> : <Link href="/publisher" className="pf-text-link">Open composer <ArrowRight size={15}/></Link>}
      </section>
      <ol className="space-y-3">{steps.map(([title, detail, href, done], i) =>
        <li key={title} className="pf-panel flex flex-wrap items-center gap-3">
          {done ? <CheckCircle2 className="text-emerald-700"/> : <Circle className="text-slate-400"/>}
          <div className="min-w-0 flex-1"><h2 className="font-semibold">{i + 1}. {title}</h2><p className="text-sm text-slate-600">{detail}</p></div>
          {title === "AI providers" && (!progress.aiConfigured || skipped) && <button className="pf-button pf-secondary" disabled={busy} onClick={skipAI}>
            {skipped ? "Resume" : "Skip"}</button>}
          {href ? <Link className="pf-button pf-secondary" href={href}>Open <ArrowRight size={15}/></Link> :
            <button className="pf-button pf-secondary" disabled={busy || !accounts.length} onClick={test}>{busy ? "Testing…" : "Test"}</button>}
        </li>)}</ol>
      {accounts.some(a => checks[a._id]) && <ul role="status" className="pf-panel space-y-2 text-sm">{accounts.map(a => {
        const c = checks[a._id];
        return <li key={a._id}>{a.name || a.platform} · {c ? c.status : "Not tested"}
          {c && c.canPublish !== true && " · Publishing permission unconfirmed"}
          {c?.reason && <p className="text-slate-600">{c.reason}</p>}</li>;
      })}</ul>}
    </>}
    <Link className="pf-text-link" href="/dashboard">Return to dashboard <ArrowRight size={15}/></Link>
  </div>;
}
