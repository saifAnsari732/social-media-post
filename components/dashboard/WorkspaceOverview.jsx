"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, CalendarClock, CheckCircle2, CircleAlert, FileText, Link2, Plus, RefreshCw, Send, Sparkles } from "lucide-react";
import DashboardInsights from "@/components/marketing/DashboardInsights";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { useRouter } from "next/navigation";

export default function WorkspaceOverview({ user }) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState("30");
  const [idea, setIdea] = useState("");
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState("");
  const load = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all(["/api/accounts", "/api/post?fresh=1", "/api/analytics?days=" + days].map(async path => {
        const res = await fetch(path, { cache: "no-store", signal });
        if (!res.ok) throw new Error("Workspace data could not be loaded.");
        return res.json();
      }));
      setData({ accounts: results[0].accounts || [], posts: results[1].posts || [], analytics: results[2] });
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [days]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const posts = data?.posts || [];
  const status = p => String(p.status || "").toLowerCase();
  const scheduled = posts.filter(p => status(p) === "scheduled");
  const failed = posts.filter(p => ["failed", "partial", "partially published"].includes(status(p)));
  const published = posts.filter(p => status(p) === "published");
  const cards = [
    ["Connected channels", data?.accounts.length, Link2, "/accounts"],
    ["Scheduled posts", scheduled.length, CalendarClock, "/calendar"],
    ["Published posts", published.length, CheckCircle2, "/posts"],
    ["Publication issues", failed.length, CircleAlert, "/posts"]
  ];
  async function generate(e) {
    e.preventDefault();
    if (!idea.trim() || generating) return;
    setGenerating(true);
    setAiError("");
    try {
      const res = await fetch("/api/generate-content", { method: "POST", headers: { "Content-Type": "application/json", "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ topic: idea.trim(), platform: "instagram" }) });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Content generation failed.");
      router.push("/publisher?idea=" + encodeURIComponent(result.description || result.title || idea));
    } catch (e) { setAiError(e.message); } finally { setGenerating(false); }
  }
  return <div className="overview-page mx-auto max-w-[1440px] space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="pf-eyebrow">Workspace overview</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">Welcome back, {(user?.name || "there").split(" ")[0]}!</h1>
        <p className="mt-1 text-sm text-slate-600">Your publishing activity and marketing workspace at a glance.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="pf-button pf-secondary" disabled={loading} onClick={() => load()}><RefreshCw size={16} className={loading ? "animate-spin" : ""}/> Refresh</button>
        <Link className="pf-button pf-primary" href="/publisher"><Plus size={17}/> Create post</Link>
      </div>
    </header>
    {error && <div role="alert" className="pf-panel flex flex-wrap items-center justify-between gap-3 text-sm text-red-800">
      <span>{error}</span><button className="pf-button pf-secondary" onClick={() => load()}>Try again</button>
    </div>}
    <section aria-label="Publishing summary" aria-busy={loading} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(([label, value, Icon, href]) => <Link key={label} href={href} className="pf-panel pf-metric">
        <span className="pf-icon"><Icon size={19}/></span>
        <span className="min-w-0"><span className="block text-sm font-medium text-slate-600">{label}</span>
          <strong className="block text-2xl text-slate-950">{data ? value : "—"}</strong></span>
        <ArrowRight size={15} className="ml-auto text-slate-400"/>
      </Link>)}
    </section>
    <section className="pf-panel space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pf-section-title">Performance</h2>
        <select aria-label="Performance date range" value={days} onChange={e => setDays(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          {["7", "30", "90"].map(d => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[["Reach", "totalReach"], ["Engagement", "totalEngagement"], ["Followers", "totalFollowers"]].map(([label, key]) =>
          <div key={key} className="rounded-xl bg-slate-50 p-3"><p className="text-sm text-slate-600">{label}</p>
            <strong className="text-lg text-slate-900">{data?.analytics?.stats?.[key] || "Unavailable"}</strong></div>)}
      </div>
      <Link href="/analytics" className="pf-text-link">Open analytics <ArrowRight size={15}/></Link>
    </section>
    <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
      <section className="pf-panel space-y-4">
        <div className="flex items-center justify-between gap-2"><h2 className="pf-section-title">Publishing activity</h2>
          <Link href="/posts" className="pf-text-link">All posts <ArrowRight size={15}/></Link></div>
        {!data && error ? <p className="text-sm text-slate-600">Activity unavailable.</p> :
          !data && loading ? <p role="status" className="text-sm text-slate-600">Loading activity…</p> :
          !posts.length ? <div className="pf-empty"><FileText size={23}/><p className="font-semibold">No posts yet</p>
            <p className="text-sm text-slate-600">Create your first post to start tracking publishing activity.</p>
            <Link href="/publisher" className="pf-text-link">Create a post <ArrowRight size={15}/></Link></div> :
          <ul className="divide-y divide-slate-100">{posts.slice(0, 5).map((p, i) => <li key={p._id || p.id || i} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0 truncate text-sm font-medium">{p.title || p.description || "Untitled post"}</span>
            <span className="pf-badge">{p.status || "Draft"}</span></li>)}</ul>}
        {failed.length > 0 && <p role="status" className="text-sm text-amber-800">{failed.length} posts need attention. Review their status in Posts.</p>}
      </section>
      <section className="pf-panel space-y-4">
        <div className="flex items-center justify-between gap-2"><h2 className="pf-section-title">Channel connections</h2>
          <Link href="/accounts" className="pf-text-link">Manage <ArrowRight size={15}/></Link></div>
        {!data && error ? <p className="text-sm text-slate-600">Channel status unavailable.</p> :
          !data && loading ? <p role="status" className="text-sm text-slate-600">Loading channels…</p> :
          !data?.accounts.length ? <div className="pf-empty"><Link2 size={23}/><p className="font-semibold">No connected channels</p>
            <Link href="/accounts" className="pf-text-link">Connect a channel <ArrowRight size={15}/></Link></div> :
          <ul className="divide-y divide-slate-100">{data.accounts.map(a => <li key={a._id || a.providerAccountId} className="flex items-center gap-3 py-3">
            <PlatformIcon platform={a.platform} className="h-5 w-5 shrink-0"/>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.name || a.platform}</span>
            <span className="pf-badge">{a.tokenStatus || "Status unknown"}</span></li>)}</ul>}
        <p className="text-xs text-slate-600">Connection status reflects the last recorded token state.</p>
      </section>
    </div>
    <DashboardInsights/>
    <section className="pf-panel space-y-3">
      <h2 className="pf-section-title">Quick AI draft</h2>
      <form onSubmit={generate} className="flex flex-wrap gap-2">
        <input aria-label="Content idea" required value={idea} onChange={e => setIdea(e.target.value)} placeholder="Describe your content idea"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"/>
        <button type="submit" disabled={generating || !idea.trim()} className="pf-button pf-primary"><Sparkles size={16}/> {generating ? "Generating…" : "Generate draft"}</button>
      </form>
      {aiError && <p role="alert" className="text-sm text-red-700">{aiError}</p>}
    </section>
    <section className="pf-panel">
      <h2 className="pf-section-title">Quick actions</h2>
      <div className="mt-3 flex flex-wrap gap-2">{[["Workspace setup", "/onboarding", Link2], ["AI marketing", "/ai-marketing", Sparkles], ["Social inbox", "/inbox", Send], ["Analytics", "/analytics", Activity]].map(([label, href, Icon]) =>
        <Link key={href} href={href} className="pf-button pf-secondary"><Icon size={16}/>{label}</Link>)}</div>
    </section>
  </div>;
}
