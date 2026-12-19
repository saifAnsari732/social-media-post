"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Save,
  User,
  Building,
  Bell,
  Shield,
  Cpu,
  Globe,
  Download,
  Laptop,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  ArrowRight,
  CreditCard,
  Loader2,
  KeyRound
} from "lucide-react";
import toast from "react-hot-toast";
import { getCsrfToken, getStoredUser } from "@/lib/user";
import { ListSkeleton } from "@/components/ui/Skeletons";

export default function SettingsPage() {
  const [activeSection, setActiveSection] = useState("API & AI");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [notifications, setNotifications] = useState({
    emailAlerts: true,
    leadAlerts: true,
    failedPostAlerts: true,
    weeklyDigest: false
  });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [meData, setMeData] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [revokingId, setRevokingId] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadAll() {
      try {
        const stored = getStoredUser();
        const [setRes, meRes, sessRes, accRes] = await Promise.all([
          fetch("/api/settings", {
            credentials: "include",
            headers: { "x-user-id": stored?.userId || "" }
          }).catch(() => null),
          fetch("/api/auth/me", { credentials: "include" }).catch(() => null),
          fetch("/api/auth/sessions", { credentials: "include" }).catch(() => null),
          fetch("/api/accounts", { credentials: "include" }).catch(() => null)
        ]);
        if (!active) return;

        if (setRes?.ok) {
          const data = await setRes.json();
          if (data.settings?.geminiApiKey) setApiKey(data.settings.geminiApiKey);
          if (data.settings?.notifications) {
            setNotifications((prev) => ({ ...prev, ...data.settings.notifications }));
          }
        }
        if (meRes?.ok) {
          setMeData(await meRes.json());
        }
        if (sessRes?.ok) {
          const s = await sessRes.json();
          setSessions(s.sessions || []);
        }
        if (accRes?.ok) {
          const a = await accRes.json();
          setAccounts(a.accounts || []);
        }
      } catch {
        if (active) toast.error("Failed to load settings");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadAll();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSettings = async (payload, successMsg = "Settings saved successfully!") => {
    setSaving(true);
    try {
      const user = getStoredUser();
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken(),
          "x-user-id": user?.userId || ""
        },
        credentials: "include",
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error("Failed to save settings");
      toast.success(successMsg);
    } catch (err) {
      toast.error(err.message || "An error occurred while saving");
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId, allOthers = false) => {
    setRevokingId(allOthers ? "all" : sessionId);
    try {
      const res = await fetch("/api/auth/sessions", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken()
        },
        credentials: "include",
        body: JSON.stringify(allOthers ? { allOthers: true } : { sessionId })
      });
      if (!res.ok) throw new Error("Could not revoke session");
      if (allOthers) {
        setSessions((prev) => prev.filter((s) => s.isCurrent));
        toast.success("Signed out all other active devices");
      } else {
        setSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
        toast.success("Session revoked");
      }
    } catch (err) {
      toast.error(err.message || "Session revocation failed");
    } finally {
      setRevokingId("");
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/tenant/export", { credentials: "include" });
      const data = await res.json();
      if (!res.ok || !data.export) throw new Error(data.error || "Export failed");
      const blob = new Blob([JSON.stringify(data.export, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `postflyr_workspace_export_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Workspace data exported successfully!");
    } catch (err) {
      toast.error(err.message || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const navSections = [
    { name: "API & AI", icon: Cpu, desc: "Gemini AI Engine key" },
    { name: "Account Profile", icon: User, desc: "Identity & subscription" },
    { name: "Workspace", icon: Building, desc: "Tenant limits & export" },
    { name: "Notifications", icon: Bell, desc: "Alerts & digests" },
    { name: "Security & Keys", icon: Shield, desc: "Active sessions & MFA" },
    { name: "Integrations", icon: Globe, desc: "Connected channels" }
  ];

  const user = meData?.user || getStoredUser();
  const org = meData?.organization;
  const limits = org?.limits || {};

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Workspace Settings
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5 truncate">
              Configure your AI engine, alerts, device sessions, connected accounts, and data exports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/profile"
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-700 no-underline transition-colors"
          >
            <User className="w-4 h-4 text-slate-500" />
            <span>View Profile</span>
          </Link>
          <Link
            href="/billing"
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-[13px] font-semibold text-white shadow-2xs no-underline transition-colors"
          >
            <CreditCard className="w-4 h-4" />
            <span>Plan &amp; Billing</span>
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left Settings Sub-Nav */}
        <div className="md:col-span-4 bg-white rounded-2xl border border-[#E9EAF3] p-3 shadow-2xs space-y-1">
          {navSections.map((item) => {
            const active = activeSection === item.name;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => setActiveSection(item.name)}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-left transition-all cursor-pointer ${
                  active
                    ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#DCE4F0]"
                    : "text-[#667085] hover:bg-[#F7F8FC] hover:text-[#17172E] border border-transparent"
                }`}
              >
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                    active ? "bg-[#1D4ED8] text-white" : "bg-[#F7F8FC] text-[#667085]"
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold truncate">{item.name}</p>
                  <p className="text-[11px] text-[#98A2B3] truncate">{item.desc}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Settings Content Area */}
        <div className="md:col-span-8 bg-white rounded-2xl border border-[#E9EAF3] p-6 sm:p-7 shadow-2xs">
          {loading ? (
            <ListSkeleton rows={3} />
          ) : (
            <>
              {activeSection === "API & AI" && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#17172E]">
                      Gemini AI Engine Configuration
                    </h2>
                    <p className="text-xs text-[#667085] mt-1">
                      Configure your Google Gemini API key to power caption generation, hashtag ideas, and auto-reply assistance.
                    </p>
                  </div>

                  <div className="space-y-4 max-w-xl">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#667085] uppercase tracking-wider mb-2">
                        Gemini API Key
                      </label>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex-1">
                          <input
                            type={showKey ? "text" : "password"}
                            placeholder="AIzaSy..."
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                            className="w-full border border-[#DCE4F0] bg-[#F7F8FC] rounded-xl pl-4 pr-10 py-2.5 text-xs text-[#17172E] font-mono focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((s) => !s)}
                            aria-label={showKey ? "Hide API key" : "Show API key"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98A2B3] hover:text-[#17172E] cursor-pointer"
                          >
                            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSaveSettings({ geminiApiKey: apiKey }, "Gemini API key saved!")}
                          disabled={saving}
                          className="bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2.5 rounded-xl font-semibold text-[13px] shadow-xs transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <Save className="w-4 h-4" /> {saving ? "Saving..." : "Save Key"}
                        </button>
                      </div>
                      <p className="text-[11px] text-[#98A2B3] mt-2">
                        Stored securely inside your tenant workspace settings in MongoDB.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeSection === "Account Profile" && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#17172E]">Account Profile</h2>
                    <p className="text-xs text-[#667085] mt-1">
                      Your authenticated identity and current SaaS subscription tier.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3]">Full Name</span>
                      <p className="mt-1 text-sm font-semibold text-[#17172E]">{user?.name || "Workspace User"}</p>
                    </div>
                    <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3]">Email Address</span>
                      <p className="mt-1 text-sm font-semibold text-[#17172E] truncate">{user?.email || "—"}</p>
                    </div>
                    <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3]">Workspace Role</span>
                      <p className="mt-1 text-sm font-semibold text-[#1D4ED8] uppercase">{meData?.orgRole || user?.role || "org_owner"}</p>
                    </div>
                    <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3]">Subscription Plan</span>
                      <p className="mt-1 text-sm font-semibold text-emerald-700">{org?.plan || user?.plan || "5-Day Trial"}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-2">
                    <Link
                      href="/profile"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-xs font-semibold text-white no-underline transition-all"
                    >
                      Open Full Profile <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href="/team"
                      className="inline-flex items-center gap-2 rounded-xl border border-[#DCE4F0] bg-[#EFF6FF] hover:bg-[#DBEAFE] px-4 py-2.5 text-xs font-semibold text-[#1D4ED8] no-underline transition-all"
                    >
                      Manage Team &amp; Workspaces
                    </Link>
                  </div>
                </div>
              )}

              {activeSection === "Workspace" && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#17172E]">Workspace Quotas &amp; Data Ownership</h2>
                    <p className="text-xs text-[#667085] mt-1">
                      Review multi-tenant workspace limits and export your organization&apos;s data anytime.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Max Members", val: limits.maxUsers ?? 10 },
                      { label: "Social Channels", val: limits.maxSocialAccounts ?? 25 },
                      { label: "Monthly Posts", val: limits.maxMonthlyPosts ?? 1000 },
                      { label: "Storage Limit", val: `${limits.maxStorageMb ?? 2048} MB` }
                    ].map((q) => (
                      <div key={q.label} className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3] block">{q.label}</span>
                        <span className="mt-1 text-lg font-bold text-[#17172E] block">{q.val}</span>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#17172E]">Self-Service Organization Data Export</p>
                      <p className="text-xs text-[#667085] mt-0.5">
                        Download your workspace posts, social channel metadata, rules, and activity logs as JSON.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportData}
                      disabled={exporting}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      {exporting ? "Exporting..." : "Export JSON"}
                    </button>
                  </div>
                </div>
              )}

              {activeSection === "Notifications" && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#17172E]">Notification Preferences</h2>
                    <p className="text-xs text-[#667085] mt-1">
                      Control which operational and lead events trigger workspace notifications.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {[
                      ["emailAlerts", "Account & Security Emails", "Login alerts, billing invoices, and token expiration notices."],
                      ["leadAlerts", "Instant Lead Capture Alerts", "Notify workspace admins when Meta or Google Ads leads arrive."],
                      ["failedPostAlerts", "Publishing Failure Alerts", "Alert immediately if a scheduled channel dispatch fails."],
                      ["weeklyDigest", "Weekly Performance Digest", "Send weekly engagement & growth summaries every Monday."]
                    ].map(([key, title, desc]) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-4 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4 cursor-pointer hover:border-[#1D4ED8]/40 transition-colors"
                      >
                        <div>
                          <p className="text-[13px] font-semibold text-[#17172E]">{title}</p>
                          <p className="text-xs text-[#667085] mt-0.5">{desc}</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(notifications[key])}
                          onChange={(e) =>
                            setNotifications((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#1D4ED8] rounded cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveSettings({ notifications }, "Notification preferences saved!")}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? "Saving..." : "Save Notification Preferences"}
                  </button>
                </div>
              )}

              {activeSection === "Security & Keys" && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[18px] font-semibold text-[#17172E]">Active Sessions &amp; MFA</h2>
                      <p className="text-xs text-[#667085] mt-1">
                        Monitor signed-in devices and revoke untrusted sessions anytime.
                      </p>
                    </div>
                    {sessions.filter((s) => !s.isCurrent).length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(null, true)}
                        disabled={revokingId === "all"}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Sign Out Other Devices
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[13px] font-semibold text-[#17172E]">Two-Factor Authentication (TOTP)</p>
                        <p className="text-xs text-[#667085]">
                          {user?.mfaEnabled ? "MFA protection is currently active on your account." : "Enable authenticator MFA from Account Profile."}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        user?.mfaEnabled
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-[#667085]"
                      }`}
                    >
                      {user?.mfaEnabled ? "Enabled" : "Not Enabled"}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                      Active Device Sessions ({sessions.length})
                    </h3>
                    {sessions.length === 0 ? (
                      <p className="text-xs text-[#667085]">No active sessions returned.</p>
                    ) : (
                      sessions.map((s) => (
                        <div
                          key={s.sessionId}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-white p-3.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Laptop className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold text-[#17172E] flex items-center gap-2">
                                <span className="truncate">{s.deviceLabel || "Browser Session"}</span>
                                {s.isCurrent && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-[10px] font-bold">
                                    Current
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-[#667085]">
                                IP: {s.ip || "Unknown"} · Last active{" "}
                                {s.lastSeenAt ? new Date(s.lastSeenAt).toLocaleString() : "Recently"}
                              </p>
                            </div>
                          </div>
                          {!s.isCurrent && (
                            <button
                              type="button"
                              onClick={() => handleRevokeSession(s.sessionId, false)}
                              disabled={revokingId === s.sessionId}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                            >
                              {revokingId === s.sessionId ? "Revoking..." : "Revoke"}
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeSection === "Integrations" && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[18px] font-semibold text-[#17172E]">Connected Integrations</h2>
                      <p className="text-xs text-[#667085] mt-1">
                        OAuth channels currently linked to your workspace.
                      </p>
                    </div>
                    <Link
                      href="/accounts"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-xs font-semibold text-white no-underline"
                    >
                      Manage Channels <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>

                  {accounts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#DCE4F0] bg-[#F7F8FC] p-8 text-center">
                      <p className="text-sm font-semibold text-[#17172E]">No social channels connected yet</p>
                      <p className="text-xs text-[#667085] mt-1">
                        Connect Instagram, Facebook, YouTube, LinkedIn, Threads, X, or Pinterest to start scheduling.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {accounts.map((acc) => (
                        <div
                          key={acc._id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-3.5"
                        >
                          <div>
                            <p className="text-[13px] font-semibold text-[#17172E]">
                              {acc.name || acc.accountName}
                            </p>
                            <p className="text-[11px] text-[#667085] capitalize">
                              {acc.platform} · {acc.handle || acc.username}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Connected
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
