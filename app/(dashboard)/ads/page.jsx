"use client";
import { useEffect, useState } from "react";
import MetaLeadAdBuilder from "@/components/marketing/MetaLeadAdBuilder";

export default function MetaAdsPage() {
  const [accounts, setAccounts] = useState([]);
  const [selected, setSelected] = useState("");
  const [campaigns, setCampaigns] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/ads/accounts", { cache: "no-store" }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setAccounts(data.accounts || []);
    }).catch(error => setMessage(error.message));
    setMessage(new URLSearchParams(window.location.search).get("error") || "");
  }, []);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    fetch(`/api/ads/campaigns?accountId=${encodeURIComponent(selected)}`, { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setCampaigns(data.campaigns || []);
      }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [selected]);

  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/ads/campaigns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: selected, name: fields.get("name"), objective: fields.get("objective"),
          specialAdCategories: [fields.get("category")]
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setCampaigns(current => [data.campaign, ...current.filter(item => item.id !== data.campaign.id)]);
      setMessage("Paused Meta campaign created.");
      form.reset();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">Meta Ads</h1>
      <a href="/api/auth/connect/meta_ads?returnTo=/ads" className="rounded bg-indigo-600 px-4 py-2 text-white">Connect Meta Ads</a>
    </header>
    {message && <p role="status">{message}</p>}
    <label>Ad account
      <select className="ml-3 rounded border p-2" value={selected} disabled={busy} onChange={event => {
        setSelected(event.target.value); setCampaigns([]); setMessage("");
      }}>
        <option value="">Select an account</option>
        {accounts.map(account => <option key={account.id} value={account.id}>{account.name} ({account.id})</option>)}
      </select>
    </label>
    {selected && <form onSubmit={create} className="flex flex-wrap items-end gap-3 rounded border p-4">
      <label>Campaign name<input className="block rounded border p-2" name="name" required /></label>
      <label>Objective<select className="block rounded border p-2" name="objective">
        {["Awareness", "Traffic", "Engagement", "Leads", "App promotion", "Sales"].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Special ad category<select className="block rounded border p-2" name="category" required defaultValue="">
        <option value="">Select category</option>
        {["NONE", "CREDIT", "EMPLOYMENT", "HOUSING", "ISSUES_ELECTIONS_POLITICS", "FINANCIAL_PRODUCTS_SERVICES"].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <button disabled={busy} className="rounded border px-3 py-2">Create paused campaign</button>
    </form>}
    <a className="text-indigo-700 underline" href="/ad-leads">Ad leads</a>
    {selected && <MetaLeadAdBuilder key={selected} accountId={selected} campaigns={campaigns}/>}
    <ul className="divide-y">{campaigns.map(campaign => <li key={campaign.id} className="py-3">
      {campaign.name} · {campaign.status} · {campaign.objective}
    </li>)}</ul>
  </main>;
}
