"use client";
import { useEffect, useState } from "react";

function LeadCard({ lead, onSave }) {
  return <li className="space-y-3 rounded border p-4">
    <h2 className="font-semibold">{lead.source} · {lead.submittedAt || "Submission"}</h2>
    <p>Campaign {lead.campaign || "Unavailable"}</p>
    <pre className="overflow-auto whitespace-pre-wrap text-sm">{JSON.stringify(lead.details, null, 2)}</pre>
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      onSave(lead, fields.get("status"), fields.get("notes"));
    }}>
      <label>Status
        <select name="status" defaultValue={lead.status} className="block rounded border p-2">
          {["New", "Contacted", "Qualified", "Won", "Lost"].map(status => <option key={status}>{status}</option>)}
        </select>
      </label>
      <label>Notes<textarea name="notes" defaultValue={lead.notes} maxLength={4000} className="block rounded border p-2" /></label>
      <button className="rounded border px-3 py-2">Save lead</button>
    </form>
  </li>;
}

export default function AdLeadsPage() {
  const [items, setItems] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [customer, setCustomer] = useState("");
  const [customers, setCustomers] = useState([]);
  const [source, setSource] = useState("");
  const [status, setStatus] = useState("");
  const [nextOffset, setNextOffset] = useState(null);
  const [pages, setPages] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [schedulerConfigured, setSchedulerConfigured] = useState(false);

  async function loadSchedules() {
    const response = await fetch("/api/ad-lead-schedules", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    setSchedules(data.jobs || []);
    setSchedulerConfigured(data.schedulerConfigured);
  }

  async function load(offset = 0, signal) {
    const params = new URLSearchParams({ offset: String(offset), source, status });
    const response = await fetch(`/api/ad-leads?${params}`, { cache: "no-store", signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    setItems(current => offset ? [...current, ...(data.items || [])] : data.items || []);
    setNextOffset(data.nextOffset);
  }

  useEffect(() => {
    loadSchedules().catch(() => {});
    const controller = new AbortController();
    load(0, controller.signal).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [source, status]);

  useEffect(() => {
    fetch("/api/google-ads/accounts", { cache: "no-store" }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      setCustomers((data.items || []).filter(account => !account.manager));
    }).catch(() => {});
    fetch("/api/meta-lead-forms", { cache: "no-store" }).then(async response => {
      if (response.ok) setPages((await response.json()).pages || []);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setCampaigns([]);
    if (!customer) return;
    const controller = new AbortController();
    fetch(`/api/google-ads/form-campaigns?customer=${encodeURIComponent(customer)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const data = await response.json();
        setCampaigns(data.items || []);
      }).catch(() => {});
    return () => controller.abort();
  }, [customer]);

  async function sync(source) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(source === "Meta" ? "/api/ad-leads" : "/api/google-ads/sync-leads", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customer })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await load();
      setMessage(`Imported ${data.imported} new ${source} leads.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function save(lead, status, notes) {
    try {
      const response = await fetch("/api/ad-leads", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: lead.id, source: lead.source, status, notes })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await load();
      setMessage("Lead updated.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function createForm(event, source) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(source === "Meta" ? "/api/meta-lead-forms" : "/api/google-ads/create-lead-form", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, customer })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setMessage(`${source} lead form created.`);
      form.reset();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function setSchedule(provider, enabled) {
    setBusy(true);
    try {
      const response = await fetch("/api/ad-lead-schedules", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, enabled, customer })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await loadSchedules();
      setMessage(enabled ? "Daily sync enabled." : "Daily sync disabled.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const metaSchedule = schedules.find(job => job.provider === "meta");
  const googleSchedule = schedules.find(job => job.provider === "google" && job.customer === customer);

  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Ad leads</h1>
    <div className="flex flex-wrap items-center gap-3">
      <button className="rounded border px-3 py-2" disabled={busy} onClick={() => sync("Meta")}>Sync Meta leads</button>
      <select className="rounded border p-2" value={customer} onChange={event => setCustomer(event.target.value)}>
        <option value="">Select Google Ads account</option>
        {customers.map(account => <option key={account.id} value={account.id}>{account.name || account.id}</option>)}
      </select>
      <button className="rounded border px-3 py-2" disabled={busy || !customer} onClick={() => sync("Google Ads")}>Sync Google leads</button>
    </div>
    <p><a className="underline" href="/ads">Meta Ads</a> · <a className="underline" href="/google-ads">Google Ads</a></p>
    <div className="flex gap-3">
      <label>Source <select className="rounded border p-2" value={source} onChange={event => setSource(event.target.value)}>
        <option value="">All</option><option>Meta</option><option>Google Ads</option>
      </select></label>
      <label>Status <select className="rounded border p-2" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All</option>{["New", "Contacted", "Qualified", "Won", "Lost"].map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    {message && <p role="status">{message}</p>}
    <section className="space-y-2 rounded border p-4">
      <h2 className="font-semibold">Daily automatic sync</h2>
      {!schedulerConfigured && <p>Automatic sync requires the server CRON_SECRET configuration.</p>}
      <div className="flex flex-wrap gap-3">
        <button className="rounded border px-3 py-2" disabled={busy || (!schedulerConfigured && !metaSchedule?.enabled)}
          onClick={() => setSchedule("meta", !metaSchedule?.enabled)}>
          {metaSchedule?.enabled ? "Disable" : "Enable"} Meta sync
        </button>
        <button className="rounded border px-3 py-2" disabled={busy || !customer || (!schedulerConfigured && !googleSchedule?.enabled)}
          onClick={() => setSchedule("google", !googleSchedule?.enabled)}>
          {googleSchedule?.enabled ? "Disable" : "Enable"} selected Google account sync
        </button>
      </div>
      {[metaSchedule, googleSchedule].filter(job => job?.lastRunAt).map(job =>
        <p key={job.provider} className="text-sm">
          {job.provider} last run {new Date(job.lastRunAt).toLocaleString()} · {job.lastResult?.success
            ? `${job.lastResult.imported} imported` : job.lastResult?.message}
        </p>)}
    </section>
    <details className="rounded border p-4">
      <summary className="cursor-pointer font-semibold">Create lead forms</summary>
      <div className="mt-4 grid gap-5 md:grid-cols-2">
        <form className="space-y-2" onSubmit={event => createForm(event, "Meta")}>
          <h2 className="font-semibold">Meta Page form</h2>
          <label className="block">Page
            <select name="page" required className="block w-full rounded border p-2">
              <option value="">Select Page</option>{pages.map(page => <option key={page.id} value={page.id}>{page.name || page.id}</option>)}
            </select>
          </label>
          <label className="block">Form name<input name="name" required maxLength={100} className="block w-full rounded border p-2" /></label>
          <label className="block">Privacy policy URL<input name="privacyUrl" type="url" required className="block w-full rounded border p-2" /></label>
          <p className="text-sm">Collects full name, email and phone.</p>
          <button disabled={busy || !pages.length} className="rounded border px-3 py-2">Create Meta form</button>
        </form>
        <form className="space-y-2" onSubmit={event => createForm(event, "Google Ads")}>
          <h2 className="font-semibold">Google Search campaign form</h2>
          <label className="block">Search campaign
            <select name="campaign" required className="block w-full rounded border p-2">
              <option value="">Select campaign</option>
              {campaigns.filter(row => row.campaign?.advertisingChannelType === "SEARCH").map(row =>
                <option key={row.campaign.id} value={row.campaign.id}>{row.campaign.name}</option>)}
            </select>
          </label>
          <label className="block">Business name<input name="businessName" required maxLength={25} className="block w-full rounded border p-2" /></label>
          <label className="block">Headline<input name="headline" required maxLength={30} className="block w-full rounded border p-2" /></label>
          <label className="block">Description<input name="description" required maxLength={200} className="block w-full rounded border p-2" /></label>
          <label className="block">Privacy policy URL<input name="privacyUrl" type="url" required className="block w-full rounded border p-2" /></label>
          <p className="text-sm">Attaches the form to the selected campaign and collects name, email and phone.</p>
          <button disabled={busy || !customer} className="rounded border px-3 py-2">Create Google form</button>
        </form>
      </div>
    </details>
    <ul className="space-y-3">{items.map(lead => <LeadCard key={lead.id} lead={lead} onSave={save} />)}</ul>
    {!items.length && <p>No imported leads yet.</p>}
    {nextOffset !== null && <button className="rounded border px-3 py-2" onClick={() => load(nextOffset).catch(error => setMessage(error.message))}>Load more</button>}
  </main>;
}
