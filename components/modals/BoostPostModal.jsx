"use client";

import { useEffect, useState } from "react";
import { Rocket, X, Loader2, CheckCircle2, AlertCircle } from "lucide-react";

export default function BoostPostModal({ isOpen, onClose, post }) {
  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [platform, setPlatform] = useState("facebook");
  const [postId, setPostId] = useState("");
  const [objective, setObjective] = useState("OUTCOME_ENGAGEMENT");
  const [dailyBudget, setDailyBudget] = useState("300");
  const [durationDays, setDurationDays] = useState("7");
  const [countries, setCountries] = useState("IN");
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [confirmSpend, setConfirmSpend] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setResult(null);
    setConfirmSpend(false);
    setActivateImmediately(false);

    if (post) {
      const p = String(post.platform || "facebook").toLowerCase();
      setPlatform(p === "instagram" ? "instagram" : "facebook");
      setPostId(String(post.providerId || post.platformPostId || post.postId || post.id || ""));
    }

    let cancelled = false;
    setLoadingAccounts(true);
    fetch("/api/ads/accounts", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.accounts) ? data.accounts : [];
        setAccounts(list);
        if (list.length > 0) setAccountId(list[0].accountId || list[0].id || "");
      })
      .catch(() => {
        if (!cancelled) setError("Could not load connected Meta Ad Accounts.");
      })
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, post]);

  if (!isOpen) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    if (!accountId) {
      setError("Please select a Meta Ad Account.");
      return;
    }
    if (!postId.trim()) {
      setError("Post ID is required.");
      return;
    }
    if (activateImmediately && !confirmSpend) {
      setError("Please confirm ad spend before launching an ACTIVE campaign.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/ads/boost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          platform,
          postId: postId.trim(),
          name: post?.caption ? post.caption.slice(0, 60) : `Boost ${platform} post`,
          objective,
          dailyBudget: Number(dailyBudget),
          durationDays: Number(durationDays),
          countries: countries.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean),
          activateImmediately,
          confirmSpend,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || "Boost failed. Check Meta Ads permissions.");
      } else {
        setResult(data);
      }
    } catch {
      setError("Network error while contacting Meta Boost API.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-700 text-white">
              <Rocket className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Boost Post on Meta</h2>
              <p className="text-xs text-slate-500">Launch a real Facebook / Instagram ad via Meta Marketing API</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">Boost campaign created ({result.status})</p>
                <p className="mt-0.5 text-emerald-700">Campaign ID: {result.campaignId} · Ad ID: {result.adId || "created"}</p>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Meta Ad Account</label>
            {loadingAccounts ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading connected ad accounts...
              </div>
            ) : accounts.length === 0 ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                No connected Meta Ad Accounts found. Connect one in Meta Ads Manager first.
              </p>
            ) : (
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              >
                {accounts.map((a) => (
                  <option key={a.id || a.accountId} value={a.accountId || a.id}>
                    {a.name} ({a.accountId || a.id})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Platform</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                <option value="facebook">Facebook Post</option>
                <option value="instagram">Instagram Media</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Objective</label>
              <select
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                <option value="OUTCOME_ENGAGEMENT">Engagement (Likes/Comments)</option>
                <option value="OUTCOME_TRAFFIC">Traffic (Clicks)</option>
                <option value="OUTCOME_AWARENESS">Awareness (Reach)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              {platform === "instagram" ? "Instagram Media ID" : "Facebook Post ID (pageId_postId)"}
            </label>
            <input
              type="text"
              value={postId}
              onChange={(e) => setPostId(e.target.value)}
              placeholder={platform === "instagram" ? "1799..." : "123456789_987654321"}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Daily Budget</label>
              <input
                type="number"
                min="100"
                step="50"
                value={dailyBudget}
                onChange={(e) => setDailyBudget(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Days</label>
              <input
                type="number"
                min="1"
                max="90"
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Countries</label>
              <input
                type="text"
                value={countries}
                onChange={(e) => setCountries(e.target.value)}
                placeholder="IN,US"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={activateImmediately}
              onChange={(e) => {
                setActivateImmediately(e.target.checked);
                if (!e.target.checked) setConfirmSpend(false);
              }}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span>
              Launch immediately as <strong>ACTIVE</strong> (otherwise created safely as <strong>PAUSED</strong> in Meta Ads Manager).
            </span>
          </label>

          {activateImmediately && (
            <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <input
                type="checkbox"
                checked={confirmSpend}
                onChange={(e) => setConfirmSpend(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-400 text-blue-700 focus:ring-blue-700"
              />
              <span>
                I authorize spending up to ~{Number(dailyBudget || 0) * Number(durationDays || 1)} in my ad account currency on this Meta boost campaign.
              </span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || accounts.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
              {activateImmediately ? "Launch Boost Ad" : "Create Boost (Paused)"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
