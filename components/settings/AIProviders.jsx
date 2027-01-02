"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, ShieldCheck, Sliders, Sparkles, Trash2, Zap } from "lucide-react";

export default function AIProviders() {
  const [data, setData] = useState(null);
  const [provider, setProvider] = useState("gemini");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [mode, setMode] = useState("platform");
  const [enabled, setEnabled] = useState(false);
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feature, setFeature] = useState("composer");
  const [featureMode, setFeatureMode] = useState("default");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [fallbackConsent, setFallbackConsent] = useState(false);

  async function refresh() {
    const r = await fetch("/api/ai-providers", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Unable to load AI providers.");
    setData(d);
    return d;
  }

  useEffect(() => {
    refresh()
      .then((d) => {
        const activeProv = d.settings.provider || "gemini";
        setProvider(activeProv);
        setModel(d.settings.providers?.[activeProv]?.model || d.settings.model || "");
        setBaseUrl(d.settings.providers?.custom?.baseUrl || "");
        setMode(d.settings.mode || "platform");
        setEnabled(Boolean(d.settings.providers?.[activeProv]?.enabled));
        setMonthlyLimit(d.settings.monthlyRequestLimit == null ? "" : String(d.settings.monthlyRequestLimit));
      })
      .catch((e) => {
        setIsError(true);
        setMessage(e.message);
      });
  }, []);

  function selectProvider(p) {
    setFallbackConsent(false);
    setProvider(p);
    const entry = data?.settings?.providers?.[p];
    setModel(entry?.model || data?.catalog?.[p]?.models?.[0] || "");
    if (p === "custom") setBaseUrl(entry?.baseUrl || "");
    setEnabled(Boolean(entry?.enabled));
    setKey("");
    setMessage("");
    setIsError(false);
  }

  async function action(kind) {
    if (busy) return;
    if (kind === "remove" && !window.confirm(`Remove the saved API key for ${data?.catalog?.[provider]?.label || provider}?`)) return;
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const r = await fetch("/api/ai-providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: kind,
          provider,
          model,
          mode,
          enabled,
          ...(provider === "custom" ? { baseUrl } : {}),
          ...(key ? { key } : {})
        })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Request failed.");
      setKey("");
      setMessage(kind === "test" ? "Connection test passed." : kind === "remove" ? "API key removed." : "Provider settings saved.");
      const updated = await refresh();
      if (kind === "remove") {
        setEnabled(false);
        setMode(updated.settings.mode);
      }
    } catch (e) {
      setIsError(true);
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveFeature() {
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const r = await fetch("/api/ai-providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "feature", feature, mode: featureMode, provider, model })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not save task provider selection.");
      await refresh();
      setMessage("Per-task AI provider routing saved.");
    } catch (e) {
      setIsError(true);
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveBudget() {
    if (busy) return;
    const limit = monthlyLimit.trim() === "" ? null : Number(monthlyLimit);
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000000)) {
      setIsError(true);
      setMessage("Enter a whole number from 0 to 1,000,000 or leave blank.");
      return;
    }
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const r = await fetch("/api/ai-providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "budget", provider, monthlyRequestLimit: limit })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not save monthly limit.");
      await refresh();
      setMessage("Managed AI monthly limit saved.");
    } catch (e) {
      setIsError(true);
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveFallback(consent) {
    if (busy || (consent && !fallbackConsent)) return;
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const r = await fetch("/api/ai-providers", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fallback", provider, model, consent }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not save fallback settings.");
      await refresh();
      setFallbackConsent(false);
      setMessage(consent ? "Fallback consent saved." : "Fallback disabled.");
    } catch (e) { setIsError(true); setMessage(e.message); }
    finally { setBusy(false); }
  }

  if (!data) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-white animate-pulse text-sm text-slate-600" role="status">
        {message || "Loading AI Provider Manager…"}
      </div>
    );
  }

  const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none";
  const entry = data.settings.providers[provider] || {};
  const tasks = data.tasks || { composer: "Post composer", marketing: "Marketing agents", stream: "Streaming API" };
  const byokDisabledByAdmin = data.policy?.byokEnabled === false;

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-700 shrink-0" />
            <span>AI Providers &amp; BYOK Keys</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            All keys are encrypted at rest on the server and never exposed to browsers. Customer BYOK requests do not deduct Postflyr managed AI credits.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800 shrink-0 self-start">
          <ShieldCheck className="w-3.5 h-3.5" />
          AES-256-GCM Encrypted
        </span>
      </div>

      {/* Separate Managed AI vs BYOK Usage Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
          <p className="text-xs font-semibold text-slate-500">Postflyr Managed AI ({data.usage.period})</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{data.usage.platformRequests ?? data.usage.requests ?? 0} requests</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Deducts from monthly Postflyr allocation</p>
        </div>
        <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50">
          <p className="text-xs font-semibold text-blue-800">Customer BYOK Usage ({data.usage.period})</p>
          <p className="text-xl font-bold text-blue-900 mt-1">{data.usage.byokRequests ?? 0} requests</p>
          <p className="text-[11px] text-blue-700 mt-0.5">0 Postflyr AI credits deducted</p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
          <p className="text-xs font-semibold text-slate-500">Active Default Mode</p>
          <p className="text-base font-bold text-slate-900 mt-1 capitalize">
            {data.settings.mode === "workspace" ? `BYOK · ${data.catalog?.[data.settings.provider]?.label || data.settings.provider}` : "Postflyr Managed Gemini"}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">{data.settings.model}</p>
        </div>
      </div>

      {byokDisabledByAdmin && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Bring Your Own Key (BYOK) is currently disabled by your platform Super Admin. Requests will use Postflyr Managed AI.
        </div>
      )}

      {/* Provider Selector Pills (no truncation) */}
      <div className="flex flex-wrap gap-2">
        {Object.entries(data.catalog).map(([p, meta]) => {
          const item = data.settings.providers?.[p] || {};
          const selected = provider === p;
          const restricted = data.policy?.allowedProviders && !data.policy.allowedProviders.includes(p);
          return (
            <button
              key={p}
              type="button"
              onClick={() => selectProvider(p)}
              className={`min-w-[128px] flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                selected
                  ? "border-blue-700 bg-blue-50/70 ring-1 ring-blue-700 shadow-sm"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <p className="text-xs font-bold text-slate-900 whitespace-nowrap">{meta.label}</p>
              <p className="text-[11px] mt-0.5 font-semibold whitespace-nowrap">
                {restricted ? (
                  <span className="text-red-600">Restricted</span>
                ) : item.enabled && item.hasKey ? (
                  <span className="text-emerald-700">● Active</span>
                ) : item.hasKey ? (
                  <span className="text-amber-700">Saved (Off)</span>
                ) : (
                  <span className="text-slate-400">Not set</span>
                )}
              </p>
            </button>
          );
        })}
      </div>

      {/* Main Configuration Form */}
      <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            Billing Mode
            <select className={field} value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="platform">Postflyr Managed AI (Gemini)</option>
              <option value="workspace" disabled={byokDisabledByAdmin}>
                Customer BYOK (Workspace API Key — 0 credits deducted)
              </option>
              {mode === "unconfigured" && <option value="unconfigured">Unconfigured</option>}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            AI Provider
            <select className={field} value={provider} onChange={(e) => selectProvider(e.target.value)}>
              {Object.entries(data.catalog).map(([p, v]) => (
                <option key={p} value={p}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          {provider === "custom" ? (
            <>
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                Custom OpenAI-Compatible Base URL (HTTPS)
                <input
                  className={field}
                  type="url"
                  value={baseUrl}
                  placeholder="https://api.your-llm-gateway.com/v1"
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
                <span className="block text-xs font-normal text-slate-600">Enter a base URL approved by the platform administrator.</span>
              </label>
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                Custom Model Identifier
                <input
                  className={field}
                  type="text"
                  value={model}
                  placeholder="e.g. llama-3.3-70b-instruct"
                  onChange={(e) => setModel(e.target.value)}
                />
              </label>
            </>
          ) : (
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              AI Model
              <select className={field} value={model} onChange={(e) => setModel(e.target.value)}>
                {(data.catalog[provider]?.models || []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            API Key {entry.hasKey && <span className="text-emerald-700 font-mono font-normal">({entry.keyHint || "Saved"})</span>}
            <input
              className={field}
              type="password"
              autoComplete="new-password"
              value={key}
              placeholder={entry.hasKey ? "Enter new key to rotate saved secret" : "Paste provider API key"}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="rounded border-slate-300 text-blue-700"
          />
          Enable {data.catalog[provider]?.label} for this workspace
        </label>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => action("save")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Save Settings
          </button>
          <button
            type="button"
            disabled={busy || (!key && !entry.hasKey)}
            onClick={() => action("test")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            Test Connection
          </button>
          <button
            type="button"
            disabled={busy || !entry.hasKey}
            onClick={() => action("remove")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Key
          </button>
        </div>

        {entry.lastTestAt && (
          <p className="text-xs text-slate-600">
            Last connection test: {new Date(entry.lastTestAt).toLocaleString()} ·{" "}
            <strong className={entry.lastTestStatus === "passed" ? "text-emerald-700" : "text-red-600"}>
              {entry.lastTestStatus}
            </strong>
          </p>
        )}
      </div>

      {/* Per-Task AI Provider Routing */}
      <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-blue-700" />
            Per-Task Provider Routing
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Assign different AI providers or models to specific Postflyr tasks (uses the provider &amp; model selected above).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            AI Task
            <select
              className={field}
              value={feature}
              onChange={(e) => {
                setFeature(e.target.value);
                setFeatureMode(data.settings.features?.[e.target.value]?.mode || "default");
              }}
            >
              {Object.entries(tasks).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            Routing Mode
            <select className={field} value={featureMode} onChange={(e) => setFeatureMode(e.target.value)}>
              <option value="default">Inherit workspace default</option>
              <option value="platform">Postflyr Managed Gemini</option>
              <option value="workspace">Selected BYOK ({data.catalog[provider]?.label})</option>
            </select>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={saveFeature}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer h-[38px]"
          >
            Save Task Routing
          </button>
        </div>

        {Object.keys(data.settings.features || {}).length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {Object.entries(data.settings.features).map(([k, cfg]) => (
              <span key={k} className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <strong>{tasks[k] || k}:</strong> {cfg.mode === "platform" ? "Managed Gemini" : `${cfg.provider} (${cfg.model})`}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Optional provider fallback</h3>
        <p className="text-xs text-slate-600">For non-streaming workspace-key requests, a gateway failure may send the same content to the selected backup provider. This can incur additional provider charges. Grounded research continues to use Gemini.</p>
        <p className="text-xs text-slate-600">{data.settings.fallback ? `Current backup: ${data.settings.fallback.provider} (${data.settings.fallback.model})` : "Fallback is disabled."}</p>
        <label className="flex items-start gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={fallbackConsent} onChange={e => setFallbackConsent(e.target.checked)} />
          I consent to sending content to the provider and model selected above as a backup.
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !fallbackConsent || !entry.enabled || !entry.hasKey || byokDisabledByAdmin}
            onClick={() => saveFallback(true)} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Save backup provider</button>
          <button type="button" disabled={busy || !data.settings.fallback} onClick={() => saveFallback(false)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50">Disable fallback</button>
        </div>
      </div>

      {/* Managed AI Monthly Limit */}
      <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-blue-700" />
          Monthly Managed AI Request Cap
        </h3>
        <p className="text-xs text-slate-600">
          Caps Postflyr Managed AI requests per month (UTC). Customer BYOK requests are tracked separately and do not consume this cap.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block space-y-1 text-xs font-semibold text-slate-700 max-w-xs w-full">
            Maximum Managed Requests (blank = unlimited)
            <input
              className={field}
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={monthlyLimit}
              onChange={(e) => setMonthlyLimit(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={saveBudget}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer h-[38px]"
          >
            Save Limit
          </button>
        </div>
      </div>

      {message && (
        <p
          role="status"
          className={`p-3 rounded-xl text-xs font-semibold border ${
            isError ? "bg-red-50 border-red-200 text-red-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          {message}
        </p>
      )}
    </section>
  );
}
