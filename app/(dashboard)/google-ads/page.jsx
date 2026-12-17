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
  },[selected]);
  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Google Ads</h1><p className="text-sm text-slate-600">Campaign performance for the last 30 days</p></div>
      <a className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white" href="/api/google-ads/connect">{accounts?.connected ? "Reconnect Google Ads" : "Connect Google Ads"}</a>
    </header>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {accounts?.connected && <label className="block text-sm">Google Ads customer
      <select className="ml-3 rounded-lg border p-2" value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">Select an account</option>
        {accounts.items.map(({id,name,manager}) => <option key={id} value={id} disabled={manager}>
          {name ? `${name} (${id})` : id}{manager ? " · Manager" : ""}
        </option>)}
      </select>
    </label>}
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
