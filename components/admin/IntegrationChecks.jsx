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
  return <section className="admin-management-page">
    <div className="admin-management-heading">
      <div><span className="admin-eyebrow">CONNECTED SERVICES</span><h1>Integrations</h1><p>Review required application settings and callback paths.</p></div>
      <button type="button" disabled={state.loading} onClick={() => { setState({ loading: true }); refresh(n => n + 1); }}
        className="admin-refresh">Check again</button>
    </div>
    <p className="admin-integration-note">These checks verify setting presence. Provider approval and live account access require separate tests.</p>
    <div role="status">{state.loading ? "Checking settings…" : state.error}</div>
    <div className="admin-integration-grid">{state.rows?.map(row =>
      <article key={row.name} className="admin-integration-card">
        <div className="admin-integration-title"><h2>{row.name}</h2><span className={`admin-state-pill ${row.missing.length ? "is-warning" : "is-active"}`}><i />{row.missing.length ? "Needs setup" : "Settings present"}</span></div>
        <p className={row.missing.length ? "text-amber-800 break-words" : "text-emerald-800"}>
          {row.missing.length ? "Check " + row.missing.join(", ") : "Settings present"}
        </p>
        {row.path && <code className="text-xs break-all">{window.location.origin}{row.path}</code>}
      </article>)}</div>
  </section>;
}
