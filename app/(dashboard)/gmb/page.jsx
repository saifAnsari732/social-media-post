"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Building2,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Globe,
  HelpCircle,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  Phone,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Star,
  Unlink,
  Users
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbConfirmModal, GmbEmptyState, GmbSkeleton, GmbStatusBadge } from "@/components/gmb/GmbStatusBadge";
import GmbCreateWizard from "@/components/gmb/GmbCreateWizard";
import { GmbProfileEditorPanel, GmbVerificationPanel } from "@/components/gmb/GmbProfileEditor";
import { GmbPostsPanel, GmbReviewsPanel } from "@/components/gmb/GmbPostsReviews";
import {
  GmbAssistantPanel,
  GmbPerformancePanel,
  GmbSettingsPanel,
  GmbSyncLogsPanel
} from "@/components/gmb/GmbPerformanceAssistant";
import GmbGrowthSuite from "@/components/gmb/GmbGrowthSuite";

const NAV_SCREENS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "accounts", label: "Google Accounts", icon: Users },
  { id: "locations", label: "Locations", icon: MapPin },
  { id: "create", label: "Create Business Profile", icon: PlusCircle },
  { id: "verification", label: "Verification", icon: ShieldCheck },
  { id: "editor", label: "Profile Editor", icon: Edit3 },
  { id: "posts", label: "Posts", icon: Send },
  { id: "reviews", label: "Reviews", icon: MessageSquare },
  { id: "growth", label: "Growth & Q&A", icon: HelpCircle },
  { id: "performance", label: "Performance", icon: BarChart3 },
  { id: "assistant", label: "AI Assistant", icon: Bot },
  { id: "sync", label: "Sync Logs", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings }
];

export default function GoogleBusinessProfilePage() {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [workspace, setWorkspace] = useState(null);
  const [accountsMeta, setAccountsMeta] = useState(null);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [locationSearch, setLocationSearch] = useState("");
  const [locationStatusFilter, setLocationStatusFilter] = useState("all");
  const [disconnectTarget, setDisconnectTarget] = useState(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const loadWorkspace = useCallback(async (liveRefresh = false) => {
    setLoading(true);
    setLoadError("");
    try {
      const [wsRes, accRes] = await Promise.all([
        fetch("/api/gmb", { cache: "no-store" }),
        fetch(`/api/gmb/accounts${liveRefresh ? "?refresh=true" : ""}`, { cache: "no-store" })
      ]);
      const wsData = await wsRes.json();
      const accData = await accRes.json();
      if (!wsRes.ok) throw new Error(wsData.error || "Could not load Google Business Profile workspace.");
      setWorkspace(wsData);
      if (accRes.ok) setAccountsMeta(accData);
      const locs = wsData.locations || accData.locations || [];
      setSelectedLocationId((prev) => prev || locs[0]?.locationId || "");
    } catch (err) {
      setLoadError(err.message || "Failed to load GBP data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace(false);
  }, [loadWorkspace]);

  // Handle OAuth return params & deep links (?tab=reviews&location=...)
  useEffect(() => {
    const tabParam = searchParams?.get("tab");
    const locParam = searchParams?.get("location");
    const connected = searchParams?.get("connected");
    const oauthErr = searchParams?.get("error");
    const statusParam = searchParams?.get("status");

    if (tabParam && NAV_SCREENS.some((s) => s.id === tabParam)) {
      setActiveTab(tabParam);
    }
    if (locParam) {
      setSelectedLocationId(locParam);
    }
    if (connected === "true") {
      if (statusParam === "no_profiles") {
        toast("Google account connected. No locations are visible. Check your account and manager access before creating a profile.");
      } else if (statusParam === "permission_denied") {
        toast.error("Google denied access to Business Profiles. Check your permissions and reconnect.");
      } else if (statusParam === "sync_pending") {
        toast("Google account connected. Location discovery is incomplete. Retry sync from Google Accounts.");
      } else if (statusParam === "approval_required") {
        toast("Google account connected, but Google Business API access approval is required in Cloud Console.");
      } else {
        toast.success("Google Business Profile account connected.");
      }
    }
    if (oauthErr) {
      toast.error(oauthErr);
    }
  }, [searchParams]);

  async function handleSyncWorkspace(accountDbId = null) {
    setSyncing(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_workspace",
          ...(accountDbId ? { accountDbId } : {})
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed.");
      const results = data.results || [];
      const failed = results.filter((r) => r.status === "failed");
      const partial = results.filter((r) => r.status === "partial");
      if (failed.length && failed.length === results.length) {
        toast.error(failed[0]?.error || "Google Business sync failed.");
      } else if (partial.length || failed.length) {
        toast("Sync finished with partial warnings. Check Sync Logs for details.");
      } else {
        toast.success("Google Business Profile data synced.");
      }
      await loadWorkspace(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleConfirmDisconnect() {
    if (!disconnectTarget) return;
    setDisconnecting(true);
    try {
      const res = await fetch("/api/gmb/accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dbId: disconnectTarget.id, revokeAtGoogle: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not disconnect Google account.");
      toast.success("Google account disconnected. Ownership and historical audit records were preserved.");
      setDisconnectTarget(null);
      await loadWorkspace(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDisconnecting(false);
    }
  }

  const accounts = accountsMeta?.accounts || workspace?.accounts || [];
  const locations = workspace?.locations || accountsMeta?.locations || [];
  const overview = workspace?.overview || {};
  const officialSetupUrl = workspace?.apiMetadata?.officialSetupUrl || "https://business.google.com/create";
  const officialManageUrl = workspace?.apiMetadata?.officialManageUrl || "https://business.google.com/locations";

  const filteredLocations = locations.filter((loc) => {
    const q = locationSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      String(loc.title || "").toLowerCase().includes(q) ||
      String(loc.formattedAddress || loc.address || "").toLowerCase().includes(q) ||
      String(loc.primaryCategory || loc.category || "").toLowerCase().includes(q) ||
      String(loc.googleEmail || "").toLowerCase().includes(q);
    const matchesStatus = locationStatusFilter === "all" || loc.status === locationStatusFilter;
    return matchesQuery && matchesStatus;
  });

  function openLocationScreen(locationId, tabId) {
    setSelectedLocationId(locationId);
    setActiveTab(tabId);
  }

  return (
    <div className="max-w-[1600px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 space-y-5 font-sans">
      {/* Compact White Header (Blue-700/800 Postflyr Design System) */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Google Business Profile
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Multi-tenant local business profiles, Google verification, reviews, posts, performance analytics, and AI local marketing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleSyncWorkspace()}
            disabled={syncing || accounts.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync Now"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("create")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            Create Profile
          </button>
          <a
            href="/api/auth/connect/gmb?returnTo=/gmb"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            <Globe className="w-4 h-4" />
            Connect Google Business
          </a>
        </div>
      </div>

      {/* 12-Screen Responsive Tab Bar */}
      <nav
        aria-label="Google Business Profile sections"
        className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto"
      >
        {NAV_SCREENS.map((screen) => {
          const Icon = screen.icon;
          const active = activeTab === screen.id;
          return (
            <button
              key={screen.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(screen.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? "bg-blue-700 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{screen.label}</span>
              {screen.id === "reviews" && overview.unansweredReviews > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${active ? "bg-white/20 text-white" : "bg-blue-100 text-blue-800"}`}>
                  {overview.unansweredReviews}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Global Error Recovery Banner */}
      {loadError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-sm text-red-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadWorkspace(false)}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {loading && !workspace ? (
        <GmbSkeleton rows={4} />
      ) : (
        <>
          {/* 1. OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-slate-500">Connected Google Accounts</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">{overview.connectedAccounts || 0}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Encrypted OAuth tokens at rest</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-slate-500">Managed Locations</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">{overview.totalLocations || 0}</p>
                  <p className="text-[11px] text-emerald-700 font-medium mt-1">
                    {overview.verifiedLocations || 0} verified · {overview.verificationNeeded || 0} need verification
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-slate-500">Reviews & Rating</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1 flex items-center gap-1.5">
                    {overview.averageRating ?? "—"}
                    <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
                  </p>
                  <p className="text-[11px] text-blue-700 font-medium mt-1">
                    {overview.unansweredReviews || 0} unanswered · {overview.flaggedReviews || 0} flagged
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-slate-500">30-Day Local Reach</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">
                    {overview.performance30d ? Number(overview.performance30d.totalImpressions || 0).toLocaleString() : "—"}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {overview.performance30d
                      ? `${overview.performance30d.websiteClicks} site · ${overview.performance30d.callClicks} calls · ${overview.performance30d.directionRequests} directions`
                      : "Sync live performance metrics"}
                  </p>
                </div>
              </div>

              {accounts.length === 0 ? (
                <GmbEmptyState
                  icon={Building2}
                  title="Connect Your Google Business Profile Account"
                  description="Authorize Postflyr with the official business.manage OAuth scope to discover your business locations, verify new profiles, manage reviews, publish Google posts, and track real Search & Maps performance."
                  actionLabel="Connect Google Business Account"
                  onAction={() => { window.location.href = "/api/auth/connect/gmb?returnTo=/gmb"; }}
                  secondaryHref={officialSetupUrl}
                  secondaryLabel="Create New Listing on Google"
                />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-slate-900">Locations Overview</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("locations")}
                        className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        View all ({locations.length})
                      </button>
                    </div>
                    {locations.length === 0 ? (
                      <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-2">
                        <p className="text-sm font-semibold text-slate-900">No Business Profile Locations Discovered Yet</p>
                        <p className="text-xs text-slate-600">
                          Your Google account is connected. Launch the guided wizard to create a legitimate Business Profile, or check Google Accounts if API approval is pending.
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab("create")}
                          className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                        >
                          Launch Create Business Profile Wizard
                        </button>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {locations.slice(0, 6).map((loc) => (
                          <div key={loc.locationId} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <p className="font-semibold text-sm text-slate-900">{loc.title}</p>
                                <GmbStatusBadge status={loc.status} label={loc.statusLabel} />
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {loc.primaryCategory || loc.category || "Uncategorized"}
                                {loc.formattedAddress || loc.address ? ` · ${loc.formattedAddress || loc.address}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "editor")}
                                className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "reviews")}
                                className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Reviews
                              </button>
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "posts")}
                                className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                              >
                                Post
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <h2 className="text-base font-bold text-slate-900">Quick Actions</h2>
                    <div className="space-y-2">
                      {[
                        { label: "Create New Business Profile", tab: "create", desc: "7-step guided wizard with duplicate check" },
                        { label: "Manage Unanswered Reviews", tab: "reviews", desc: "AI-assisted drafts with human approval" },
                        { label: "Compose Local Post / Offer", tab: "posts", desc: "Publish or schedule via Postflyr worker" },
                        { label: "Open Multi-Channel Composer", href: "/publisher", desc: "Cross-post to GBP + Instagram + Facebook" },
                        { label: "Run AI Local Marketing Assistant", tab: "assistant", desc: "Keywords, descriptions & monthly calendar" }
                      ].map((act, idx) =>
                        act.href ? (
                          <Link
                            key={idx}
                            href={act.href}
                            className="block p-3 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
                          >
                            <p className="text-xs font-bold text-slate-900">{act.label}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{act.desc}</p>
                          </Link>
                        ) : (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setActiveTab(act.tab)}
                            className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer"
                          >
                            <p className="text-xs font-bold text-slate-900">{act.label}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{act.desc}</p>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. GOOGLE ACCOUNTS */}
          {activeTab === "accounts" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Connected Google Business Accounts ({accounts.length})</h2>
                  <p className="text-xs text-slate-500">
                    Connect multiple Google accounts per workspace. Disconnecting revokes tokens safely while preserving ownership and audit history.
                  </p>
                </div>
                <a
                  href="/api/auth/connect/gmb?returnTo=/gmb"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                >
                  <PlusCircle className="w-4 h-4" />
                  Connect Another Google Account
                </a>
              </div>

              {accounts.length === 0 ? (
                <GmbEmptyState
                  icon={Users}
                  title="No Google Accounts Connected"
                  description="Google login to Postflyr does not grant Business Profile access. Connect your Google account explicitly with the business.manage scope."
                  actionLabel="Connect Google Business"
                  onAction={() => { window.location.href = "/api/auth/connect/gmb?returnTo=/gmb"; }}
                />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {accounts.map((acc) => (
                    <div key={acc.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {acc.picture ? (
                            <img src={acc.picture} alt={acc.displayName || acc.email} className="w-10 h-10 rounded-full border border-slate-200" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center">
                              {(acc.email || "G")[0].toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-bold text-sm text-slate-900">{acc.displayName || acc.email}</p>
                            <p className="text-xs text-slate-500">{acc.email}</p>
                          </div>
                        </div>
                        <GmbStatusBadge status={acc.connectionStatus} />
                      </div>

                      {acc.syncError && (
                        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          {acc.syncError}
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <span className="text-slate-500">Business Accounts</span>
                          <p className="font-bold text-slate-900 mt-0.5">{acc.googleBusinessAccounts?.length || 0}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <span className="text-slate-500">Locations</span>
                          <p className="font-bold text-slate-900 mt-0.5">{acc.locationCount || 0}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <span className="text-slate-500">Refresh Token</span>
                          <p className="font-bold text-slate-900 mt-0.5">{acc.hasRefreshToken ? "Active" : "Missing"}</p>
                        </div>
                      </div>

                      {acc.googleBusinessAccounts?.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-slate-500 uppercase">Accessible Business Groups</p>
                          {acc.googleBusinessAccounts.map((g) => (
                            <div key={g.name} className="text-xs flex items-center justify-between py-1 px-2.5 rounded bg-slate-50">
                              <span className="font-medium text-slate-800">{g.accountName}</span>
                              <span className="text-[11px] text-slate-500">{g.role} · {g.type}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                        <span className="text-slate-500">
                          Last synced: {acc.lastSyncedAt ? new Date(acc.lastSyncedAt).toLocaleString() : "Never"}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSyncWorkspace(acc.id)}
                            disabled={syncing}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                          >
                            Sync
                          </button>
                          <a
                            href="/api/auth/connect/gmb?returnTo=/gmb"
                            className="px-3 py-1.5 rounded-lg border border-blue-700 text-blue-700 font-semibold hover:bg-blue-50"
                          >
                            Reconnect
                          </a>
                          <button
                            type="button"
                            onClick={() => setDisconnectTarget(acc)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                            Disconnect
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 3. LOCATIONS */}
          {activeTab === "locations" && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={locationSearch}
                    onChange={(e) => setLocationSearch(e.target.value)}
                    placeholder="Search locations by name, city, category, or Google account..."
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={locationStatusFilter}
                    onChange={(e) => setLocationStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  >
                    <option value="all">All Statuses</option>
                    <option value="verified">Verified</option>
                    <option value="verification_required">Verification Required</option>
                    <option value="verification_pending">Verification Pending</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="duplicate">Duplicate</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setActiveTab("create")}
                    className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    New Profile
                  </button>
                </div>
              </div>

              {filteredLocations.length === 0 ? (
                <GmbEmptyState
                  icon={MapPin}
                  title="No Business Locations Found"
                  description="Sync a connected Google account or launch the Create Business Profile wizard to add a legitimate location."
                  actionLabel="Create Business Profile"
                  onAction={() => setActiveTab("create")}
                  secondaryHref={officialManageUrl}
                  secondaryLabel="Open Google Business Manager"
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Business</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Completeness</th>
                        <th className="px-4 py-3">Contact</th>
                        <th className="px-4 py-3">Google Account</th>
                        <th className="px-4 py-3 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLocations.map((loc) => (
                        <tr key={loc.locationId} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-bold text-slate-900 text-sm">{loc.title}</p>
                            <p className="text-slate-500 mt-0.5">{loc.primaryCategory || loc.category || "—"}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{loc.formattedAddress || loc.address || "Service-area business"}</p>
                          </td>
                          <td className="px-4 py-3">
                            <GmbStatusBadge status={loc.status} label={loc.statusLabel} />
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-bold text-blue-700">{loc.completenessScore ?? "—"}%</span>
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {loc.primaryPhone || loc.phone ? (
                              <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{loc.primaryPhone || loc.phone}</span>
                            ) : "—"}
                            {loc.mapsUrl && (
                              <a href={loc.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline mt-0.5">
                                Maps <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            <p>{loc.googleEmail}</p>
                            <p className="text-[11px] text-slate-400">{loc.accountRole || "Member"}</p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {!loc.verified && (
                                <button
                                  type="button"
                                  onClick={() => openLocationScreen(loc.locationId, "verification")}
                                  className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold cursor-pointer"
                                >
                                  Verify
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "editor")}
                                className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "reviews")}
                                className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
                              >
                                Reviews
                              </button>
                              <button
                                type="button"
                                onClick={() => openLocationScreen(loc.locationId, "performance")}
                                className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 cursor-pointer"
                              >
                                Stats
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 4. CREATE BUSINESS PROFILE */}
          {activeTab === "create" && (
            <GmbCreateWizard
              accounts={accounts}
              officialSetupUrl={officialSetupUrl}
              officialManageUrl={officialManageUrl}
              onCreated={() => loadWorkspace(false)}
              onSwitchTab={setActiveTab}
            />
          )}

          {/* 5. VERIFICATION */}
          {activeTab === "verification" && (
            <GmbVerificationPanel
              locations={locations}
              selectedLocationId={selectedLocationId}
              onSelectLocation={setSelectedLocationId}
              officialManageUrl={officialManageUrl}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {/* 6. PROFILE EDITOR */}
          {activeTab === "editor" && (
            <GmbProfileEditorPanel
              locations={locations}
              selectedLocationId={selectedLocationId}
              onSelectLocation={setSelectedLocationId}
              onUpdated={() => loadWorkspace(false)}
            />
          )}

          {/* 7. POSTS */}
          {activeTab === "posts" && (
            <GmbPostsPanel locations={locations} selectedLocationId={selectedLocationId} />
          )}

          {/* 8. REVIEWS */}
          {activeTab === "reviews" && (
            <GmbReviewsPanel locations={locations} selectedLocationId={selectedLocationId} />
          )}

          {/* 8B. GROWTH SUITE (Local SEO Audit, Google Q&A, Action Links, Bulk Multi-Location Post) */}
          {activeTab === "growth" && (
            <GmbGrowthSuite
              locations={locations}
              selectedLocationId={selectedLocationId}
              onSelectLocation={setSelectedLocationId}
              onNavigateTab={setActiveTab}
              onRefreshWorkspace={() => loadWorkspace(false)}
            />
          )}

          {/* 9. PERFORMANCE */}
          {activeTab === "performance" && (
            <GmbPerformancePanel
              locations={locations}
              selectedLocationId={selectedLocationId}
              onSelectLocation={setSelectedLocationId}
            />
          )}

          {/* 10. AI ASSISTANT */}
          {activeTab === "assistant" && (
            <GmbAssistantPanel
              locations={locations}
              selectedLocationId={selectedLocationId}
              aiProvider={workspace?.aiProvider}
            />
          )}

          {/* 11. SYNC LOGS */}
          {activeTab === "sync" && (
            <GmbSyncLogsPanel
              syncJobs={workspace?.syncJobs || []}
              auditLogs={workspace?.auditLogs || []}
              onSyncNow={() => handleSyncWorkspace()}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {/* 12. SETTINGS */}
          {activeTab === "settings" && (
            <GmbSettingsPanel
              settings={workspace?.settings}
              accounts={accounts}
              scopeSeparation={accountsMeta?.scopeSeparation}
              onSaved={() => loadWorkspace(false)}
            />
          )}
        </>
      )}

      <GmbConfirmModal
        open={Boolean(disconnectTarget)}
        title="Disconnect Google Business Account"
        description={`Disconnect ${disconnectTarget?.email}? Postflyr will clear stored OAuth tokens and revoke upstream authorization when safe, while preserving your location ownership records and audit history so you can reconnect cleanly later.`}
        confirmLabel="Disconnect Account"
        danger
        busy={disconnecting}
        onCancel={() => setDisconnectTarget(null)}
        onConfirm={handleConfirmDisconnect}
      />
    </div>
  );
}
