"use client";
import { FileTerminal, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export default function WebhookLogsPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [channel, setChannel] = useState("");
  const active = useRef(null);

  const refresh = useCallback(async () => {
    if (active.current || document.hidden) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    try {
      const res = await fetch("/api/webhook-logs", { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw new Error(res.status === 403 ? "Administrator access is required." :
        res.status === 401 ? "Sign in to view webhook activity." : "Could not load webhook activity.");
      const data = await res.json();
      setLogs(data.logs || []);
      setUpdated(new Date().toLocaleTimeString());
      setError("");
    } catch (err) {
      if (!controller.signal.aborted) {
        setLogs([]);
        setError(err.message || "Could not load webhook activity.");
      }
    } finally {
      if (active.current === controller) {
        setLoading(false);
        active.current = null;
      }
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      active.current?.abort();
      active.current = null;
    };
  }, [refresh]);

  const items = logs.filter(log => !channel || log.platform === channel);
  return <div className="mx-auto max-w-5xl space-y-6 py-6">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Webhook logs</h1>
        <p className="mt-1 text-sm text-slate-600">Last 50 Meta inbox and comment events across workspaces</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <select value={channel} onChange={event => setChannel(event.target.value)} aria-label="Filter webhook channel"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
          <option value="">Both channels</option><option value="facebook">Facebook</option><option value="instagram">Instagram</option>
        </select>
        <button type="button" disabled={loading} onClick={refresh}
          className="flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          <RefreshCw aria-hidden="true" size={16} className={loading ? "motion-safe:animate-spin" : ""} />Refresh
        </button>
      </div>
    </header>
    <section aria-busy={loading} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-4 text-sm text-slate-600">
        <span className="flex items-center gap-2"><FileTerminal size={18} aria-hidden="true" />Checks every 15 seconds while visible</span>
        {updated && !error && <span>Last checked {updated}</span>}
      </div>
      {error ? <p role="alert" className="p-5 text-red-700">{error}</p> :
        !items.length ? <p role="status" className="p-8 text-center text-slate-600">{loading ? "Checking for events…" : "No matching events in recent activity."}</p> :
        <ul className="divide-y divide-slate-100">{items.map(log => <li key={log._id}
          className="grid gap-2 break-all px-5 py-4 text-sm text-slate-600 md:grid-cols-[1fr_2fr_1fr]">
          <div><span className="font-semibold capitalize text-slate-900">{log.platform}</span>
            <p>{log.eventType === "dm" ? "Direct message" : "Comment"}</p></div>
          <div><p>Account {log.account}</p><p>Workspace {log.organizationId || "Legacy"}</p></div>
          <time dateTime={log.receivedAt}>{new Date(log.receivedAt).toLocaleString()}</time>
        </li>)}</ul>}
    </section>
  </div>;
}
