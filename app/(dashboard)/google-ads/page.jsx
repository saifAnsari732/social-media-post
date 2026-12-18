"use client";
import { useEffect,useState } from "react";

async function get(path,signal) {
  const response = await fetch(`/api/google-ads/${path}`,{signal,cache:"no-store"});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Google Ads request failed.");
  return data;
}

export default function GoogleAdsPage() {
  const [accounts,setAccounts] = useState(null);
  const [selected,setSelected] = useState("");
  const [campaigns,setCampaigns] = useState([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [writing,setWriting] = useState(false);
  const [revision,setRevision] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    setNotice(new URLSearchParams(window.location.search).get("message") || "");
    get("accounts",controller.signal).then(data=>setAccounts(data))
      .catch(error=>{if (!controller.signal.aborted) setError(error.message);})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{
    if (!selected) return;
    const controller = new AbortController();
    setLoading(true);setCampaigns([]);setError("");
    get(`campaigns?customer=${encodeURIComponent(selected)}`,controller.signal).then(data=>setCampaigns(data.items))
      .catch(error=>{if (!controller.signal.aborted) setError(error.message);})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[selected,revision]);

  async function write(action,fields = {}) {
    setWriting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/google-ads/${action}`,{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({customer:selected,...fields})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Google Ads request failed.");
      if (action === "create-campaign") {
        setNotice("Paused Search campaign created.");
        setRevision(value => value + 1);
      } else {
        setNotice(`Imported ${data.imported} new lead form submissions.`);
      }
      return true;
    } catch (error) {
      setError(error.message);
      return false;
    } finally {
      setWriting(false);
    }
  }
  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Google Ads</h1><p className="text-sm text-slate-600">Campaign performance for the last 30 days</p></div>
      {accounts?.mode === "service_account"
        ? <span className="rounded-lg bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-800">Service account connected</span>
        : <a className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white" href="/api/google-ads/connect">{accounts?.connected ? "Reconnect Google Ads" : "Connect Google Ads"}</a>}
    </header>
    {notice && <p role="status">{notice}</p>}
    <a href="/ad-leads" className="text-indigo-700 underline">Manage ad lead forms and submissions</a>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {accounts?.connected && <label className="block text-sm">Google Ads customer
      <select className="ml-3 rounded-lg border p-2" value={selected} disabled={writing} onChange={e=>setSelected(e.target.value)}>
        <option value="">Select an account</option>
        {accounts.items.map(({id,name,manager}) => <option key={id} value={id} disabled={manager}>
          {name ? `${name} (${id})` : id}{manager ? " · Manager" : ""}
        </option>)}
      </select>
    </label>}
    {selected && <section className="space-y-4 rounded-lg border p-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (await write("create-campaign",{
          name:fields.get("name"),dailyBudget:fields.get("dailyBudget"),
          creative:{headlines:String(fields.get("headlines")).split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
            descriptions:String(fields.get("descriptions")).split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
            keywords:String(fields.get("keywords")).split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
            finalUrl:fields.get("finalUrl"),maxCpc:fields.get("maxCpc")},
          confirmNonPolitical:fields.has("confirmNonPolitical")
        })) form.reset();
      }}>
        <label className="text-sm">Search campaign name
          <input className="block rounded border p-2" name="name" maxLength={128} required />
        </label>
        <label className="text-sm">Daily budget in account currency
          <input className="block rounded border p-2" name="dailyBudget" inputMode="decimal" required />
        </label>
        <label className="text-sm">Maximum CPC in account currency
          <input className="block rounded border p-2" name="maxCpc" inputMode="decimal" required />
        </label>
        <label className="text-sm">HTTPS landing page
          <input className="block rounded border p-2" name="finalUrl" type="url" required />
        </label>
        <label className="text-sm">Headlines, 3–15, one per line
          <textarea className="block rounded border p-2" name="headlines" required />
        </label>
        <label className="text-sm">Descriptions, 2–4, one per line
          <textarea className="block rounded border p-2" name="descriptions" required />
        </label>
        <label className="text-sm">Phrase keywords, one per line
          <textarea className="block rounded border p-2" name="keywords" required />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="confirmNonPolitical" required /> No EU political advertising
        </label>
        <button type="submit" className="rounded border px-3 py-2" disabled={writing}>Create paused campaign</button>
      </form>
      <button type="button" className="rounded border px-3 py-2" disabled={writing}
        onClick={()=>write("sync-leads")}>Import lead form submissions</button>
    </section>}
    {loading && <p role="status">Loading Google Ads…</p>}
    {!loading && !error && selected && !campaigns.length && <p>No campaigns returned for this period.</p>}
    {selected && !!campaigns.length && <div className="overflow-auto rounded-lg border bg-white"><table className="w-full text-left text-sm">
      <thead><tr>{["Campaign","Status","Impressions","Clicks","Spend"].map(label=><th className="p-3" key={label}>{label}</th>)}</tr></thead>
      <tbody>{campaigns.map(row=><tr key={row.campaign.id} className="border-t">
        <td className="p-3">{row.campaign.name}</td><td className="p-3">{row.campaign.status}</td>
        <td className="p-3">{Number(row.metrics?.impressions || 0).toLocaleString()}</td>
        <td className="p-3">{Number(row.metrics?.clicks || 0).toLocaleString()}</td>
        <td className="p-3">{(Number(row.metrics?.costMicros || 0)/1000000).toLocaleString(undefined,{maximumFractionDigits:2})} {row.customer?.currencyCode}</td>
      </tr>)}</tbody>
    </table></div>}
  </main>;
}
