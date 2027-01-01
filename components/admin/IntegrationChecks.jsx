import { useEffect, useState } from "react";

export default function IntegrationChecks() {
  const [revision, refresh] = useState(0);
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/super-admin/integrations", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if ([401, 403].includes(response.status)) throw Error("Sign in with a super admin account.");
        if (!response.ok) throw Error("Unable to check settings. Try again.");
        const rows = await response.json();
        if (!Array.isArray(rows)) throw Error("Unexpected response. Please sign in again.");
        if (!controller.signal.aborted) setState({ rows });
      }).catch(error => {
        if (!controller.signal.aborted) setState({ error: error.message });
      });
    return () => controller.abort();
  }, [revision]);
  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between gap-3">
      <h2 className="text-xl font-semibold">Integration settings</h2>
      <button type="button" disabled={state.loading} onClick={() => { setState({ loading: true }); refresh(n => n + 1); }}
        className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-60">Check again</button>
    </div>
    <p className="text-sm">Checks server settings only. Provider approval, account permissions and delivery require live tests. URLs show default paths on this domain.</p>
    <div role="status">{state.loading ? "Checking settings…" : state.error}</div>
    <div className="grid gap-4 lg:grid-cols-2">{state.rows?.map(row =>
      <article key={row.name} className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 text-slate-900">
        <h3 className="font-semibold">{row.name}</h3>
        <p className={row.missing.length ? "text-amber-800 break-words" : "text-emerald-800"}>
          {row.missing.length ? "Check " + row.missing.join(", ") : "Settings present"}
        </p>
        {row.path && <code className="text-xs break-all">{window.location.origin}{row.path}</code>}
      </article>)}</div>
  </section>;
}
