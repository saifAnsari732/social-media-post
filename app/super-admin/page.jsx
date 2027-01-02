"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "./admin.css";
import IntegrationChecks from "@/components/admin/IntegrationChecks";
import DeleteClientDialog from "@/components/admin/DeleteClientDialog";
import BillingCenter from "@/components/admin/BillingCenter";
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  LayoutDashboard,
  CreditCard,
  Share2,
  FileClock,
  BarChart3,
  LifeBuoy,
  Settings2,
  Bell,
  Send,
  ChevronDown,
  TicketPercent
} from "lucide-react";

const TABS = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "organizations", label: "Organizations", icon: Building2 },
  { id: "users", label: "Users", icon: Users },
  { id: "subscriptions", label: "Subscriptions", icon: CreditCard },
  { id: "social", label: "Social accounts", icon: Share2 },
  { id: "posts", label: "Posts & schedules", icon: FileClock },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "billing", label: "Billing & payments", icon: CreditCard },
  { id: "coupons", label: "Coupons & offers", icon: TicketPercent },
  { id: "support", label: "Support tickets", icon: LifeBuoy },
  { id: "health", label: "System health", icon: Activity },
  { id: "integrations", label: "Integrations", icon: Server },
  { id: "security", label: "Security & logs", icon: ShieldAlert },
  { id: "settings", label: "Settings", icon: Settings2 }
];

const compactNumber = (value) => Number(value || 0).toLocaleString("en-IN");

function GrowthChart({ points = [] }) {
  const width = 620;
  const height = 200;
  const max = Math.max(1, ...points.flatMap((point) => [point.users, point.organizations]));
  const line = (key) => points.map((point, index) => `${index ? "L" : "M"} ${20 + index * (width - 40) / Math.max(1, points.length - 1)} ${height - 20 - Number(point[key] || 0) * (height - 45) / max}`).join(" ");
  return <div className="admin-chart-wrap"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="User and organization registrations over the last 30 days" preserveAspectRatio="none">
    {[0, 1, 2, 3].map((index) => <line key={index} x1="20" x2={width - 20} y1={30 + index * 45} y2={30 + index * 45} stroke="#e9e6f1" />)}
    <path d={line("users")} fill="none" stroke="#743bf2" strokeWidth="3" vectorEffect="non-scaling-stroke" />
    <path d={line("organizations")} fill="none" stroke="#c6a9ff" strokeWidth="3" vectorEffect="non-scaling-stroke" />
  </svg><div className="admin-chart-axis"><span>30 days ago</span><span>Today</span></div></div>;
}

export default function SuperAdminControlPanel() {
  const router = useRouter();
  const [authState, setAuthState] = useState({ loading: true, authorized: false, mfaRequired: false, user: null, role: null });
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some((tab) => tab.id === requestedTab)) setActiveTab(requestedTab);
  }, []);
  const [globalSearch, setGlobalSearch] = useState("");
  const [toast, setToast] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Tab data states
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState("");
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [usersData, setUsersData] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("ALL");
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);

  const [orgsData, setOrgsData] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [orgsError, setOrgsError] = useState("");
  const [orgSearch, setOrgSearch] = useState("");
  const [orgStatusFilter, setOrgStatusFilter] = useState("ALL");
  const [selectedOrgDetail, setSelectedOrgDetail] = useState(null);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgPlan, setNewOrgPlan] = useState("Pro Unlimited");

  const [securityData, setSecurityData] = useState(null);
  const [blockIpInput, setBlockIpInput] = useState("");
  const [blockIpReason, setBlockIpReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [firebaseCheck, setFirebaseCheck] = useState(null);

  const checkFirebase = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/super-admin/firebase-database", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Firebase check failed.");
      setFirebaseCheck(data);
    } catch (err) {
      setFirebaseCheck({ status: "unavailable", error: err.message });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!authState.authorized || authState.role !== "super_admin" || !["overview", "health"].includes(activeTab)) return;
    let cancelled = false;
    fetch("/api/super-admin/firebase-database", { credentials: "include", cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!cancelled) setFirebaseCheck(res.ok ? { status: "readable", ...data } : { status: "unavailable", error: data.error });
      })
      .catch(() => {
        if (!cancelled) setFirebaseCheck({ status: "unavailable", error: "Realtime Database is unavailable." });
      });
    return () => { cancelled = true; };
  }, [authState.authorized, authState.role, activeTab]);

  const notify = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { credentials: "include" });
      if (!res.ok) {
        setAuthState({ loading: false, authorized: false, mfaRequired: false, user: null, role: null });
        return;
      }
      const data = await res.json();
      if (!data.isPlatformAdmin) {
        setAuthState({ loading: false, authorized: false, mfaRequired: false, user: data.user, role: data.role });
        return;
      }
      setAuthState({
        loading: false,
        authorized: !data.mfaRequired,
        mfaRequired: Boolean(data.mfaRequired),
        user: data.user,
        role: data.role
      });
    } catch {
      setAuthState({ loading: false, authorized: false, mfaRequired: false, user: null, role: null });
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError("");
    try {
      const res = await fetch("/api/super-admin/overview", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Overview request failed (${res.status}).`);
      setOverview(data);
    } catch (error) {
      setOverviewError(error.message || "Unable to load platform overview.");
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError("");
    const qs = new URLSearchParams();
    if (userSearch) qs.set("q", userSearch);
    if (userStatusFilter !== "ALL") qs.set("status", userStatusFilter);
    try {
      const res = await fetch(`/api/super-admin/users?${qs.toString()}`, { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load users.");
      setUsersData(data.users || []);
    } catch (error) { setUsersError(error.message || "Unable to load users."); }
    finally { setUsersLoading(false); }
  }, [userSearch, userStatusFilter]);

  const loadOrganizations = useCallback(async () => {
    setOrgsLoading(true);
    setOrgsError("");
    try {
      const res = await fetch("/api/super-admin/organizations", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load organizations.");
      setOrgsData(data.organizations || []);
    } catch (error) { setOrgsError(error.message || "Unable to load organizations."); }
    finally { setOrgsLoading(false); }
  }, []);

  const loadSecurity = useCallback(async () => {
    const res = await fetch("/api/super-admin/security", { credentials: "include" });
    if (res.ok) setSecurityData(await res.json());
  }, []);

  useEffect(() => {
    if (!authState.authorized) return;
    if (["overview", "subscriptions", "social", "posts", "analytics", "billing", "support", "health", "settings"].includes(activeTab)) loadOverview();
    if (activeTab === "users") loadUsers();
    if (activeTab === "organizations") loadOrganizations();
    if (activeTab === "security") loadSecurity();
  }, [authState.authorized, activeTab, loadOverview, loadUsers, loadOrganizations, loadSecurity]);

  const handleVerifyMfa = async (e) => {
    e.preventDefault();
    setMfaError("");
    const res = await fetch("/api/auth/mfa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action: "verify_challenge", code: mfaCode })
    });
    const data = await res.json();
    if (!res.ok) {
      setMfaError(data.error || "Invalid MFA code");
      return;
    }
    setMfaCode("");
    checkAuth();
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ allDevices: false })
      });
    } catch {}
    try {
      localStorage.removeItem("socialflow_user");
      localStorage.removeItem("yt_user");
      document.cookie = "postfly_uid=; path=/; max-age=0; SameSite=Lax";
    } catch {}
    router.replace("/login");
  };

  const inspectUser = async (userId) => {
    const res = await fetch(`/api/super-admin/users?userId=${encodeURIComponent(userId)}`, { credentials: "include" });
    if (res.ok) setSelectedUserDetail(await res.json());
  };


  const handleUserAction = async (targetUserId, action) => {
    setBusy(true);
    try {
      const res = await fetch("/api/super-admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ targetUserId, action })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      notify(`User action "${action}" completed.`);
      await loadUsers();
      if (selectedUserDetail?.user?.userId === targetUserId) {
        await inspectUser(targetUserId);
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrg = async (e) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/super-admin/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: newOrgName.trim(), plan: newOrgPlan })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create organization");
      setNewOrgName("");
      notify(`Organization "${data.organization.name}" created.`);
      await loadOrganizations();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const inspectOrg = async (organizationId) => {
    const res = await fetch(`/api/super-admin/organizations?organizationId=${encodeURIComponent(organizationId)}`, {
      credentials: "include"
    });
    if (res.ok) setSelectedOrgDetail(await res.json());
  };

  const handleOrgAction = async (organizationId, action, extra = {}) => {
    setBusy(true);
    try {
      const res = await fetch("/api/super-admin/organizations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ organizationId, action, ...extra })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Organization action failed");

      if (action === "export_data" && data.export) {
        const blob = new Blob([JSON.stringify(data.export, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `postflyr-org-export-${organizationId}.json`;
        a.click();
        URL.revokeObjectURL(url);
        notify("Authorized tenant data export downloaded.");
      } else {
        notify(`Organization action "${action}" completed.`);
      }

      await loadOrganizations();
      if (action === "delete_organization") {
        setSelectedOrgDetail(null);
      } else if (selectedOrgDetail?.organization?.organizationId === organizationId) {
        await inspectOrg(organizationId);
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleIpRule = async (action, ipVal) => {
    const targetIp = ipVal || blockIpInput.trim();
    if (!targetIp) return;
    setBusy(true);
    try {
      const res = await fetch("/api/super-admin/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, ip: targetIp, reason: blockIpReason || "Blocked via Security Center" })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Security action failed");
      setBlockIpInput("");
      setBlockIpReason("");
      notify(action === "block_ip" ? `Blocked IP ${targetIp}` : `Unblocked IP ${targetIp}`);
      await loadSecurity();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (authState.loading) {
    return (
      <div className="admin-shell min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-xs rounded-2xl border border-slate-800 bg-slate-900/90 p-7 text-center space-y-4 shadow-2xl">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700/15 border border-blue-700/30">
            <ShieldAlert className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="mx-auto w-40 h-1.5 bg-slate-800 rounded-full overflow-hidden relative">
            <div className="absolute top-0 bottom-0 left-0 w-20 bg-gradient-to-r from-blue-800 to-blue-700 rounded-full animate-progress-shimmer" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">Super Admin Control</p>
            <p className="text-xs text-slate-400">Verifying security clearance...</p>
          </div>
        </div>
      </div>
    );
  }

  if (authState.mfaRequired) {
    return (
      <div className="admin-shell min-h-screen flex items-center justify-center p-6">
        <form onSubmit={handleVerifyMfa} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-700/15 text-indigo-400">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">Super Admin MFA Verification</h1>
              <p className="text-xs text-slate-400">Enter your 6-digit TOTP authenticator code to continue.</p>
            </div>
          </div>
          {mfaError && <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{mfaError}</div>}
          <input
            type="text"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
            placeholder="000000"
            maxLength={6}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white tracking-widest text-center text-lg font-mono"
            required
          />
          <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-700 hover:bg-blue-700 text-white font-medium text-sm">
            Verify & Enter Control Panel
          </button>
        </form>
      </div>
    );
  }

  if (!authState.authorized) {
    return (
      <div className="admin-shell min-h-screen flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-slate-900 border border-red-500/30 rounded-2xl p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-semibold text-white">Restricted Super Admin Zone</h1>
          <p className="text-sm text-slate-400">
            This control panel is restricted to explicitly authorized Postflyr platform administrators with a verified HttpOnly session.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link href="/login" className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-700 text-white text-sm font-medium">
              Admin Sign In
            </Link>
            <Link href="/dashboard" className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm">
              Return to App
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-shell admin-workspace min-h-screen">
      {deleteTarget && <DeleteClientDialog user={deleteTarget} onClose={() => setDeleteTarget(null)} onDeleted={() => {
        setDeleteTarget(null); setSelectedUserDetail(null); notify("Client account deleted."); loadUsers(); loadOrganizations();
      }} />}
      <header className="admin-header z-30 border-b px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
        <div className="admin-global-search"><Search className="w-4 h-4" /><input aria-label="Search users" value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} placeholder="Search users by name, email or ID..." onKeyDown={(event) => { if (event.key === "Enter" && globalSearch.trim()) { setUserSearch(globalSearch.trim()); setActiveTab("users"); } }} /></div>
        <div className="admin-header-actions">
          <button type="button" className="admin-icon-button" title="Security events" aria-label="Security events" onClick={() => setActiveTab("security")}><Bell className="w-5 h-5" />{overview?.metrics?.securityAlertsCount > 0 && <i />}</button>
          <button type="button" className="admin-icon-button" title="System health" aria-label="System health" onClick={() => setActiveTab("health")}><LifeBuoy className="w-5 h-5" /></button>
          <Link href="/dashboard" className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">
            Tenant App
          </Link>
          <div className="admin-profile"><span className="admin-avatar">{String(authState.user?.name || authState.user?.email || "A").charAt(0).toUpperCase()}</span><span><strong>Super Admin</strong><small>{authState.user?.email}</small></span><ChevronDown className="w-4 h-4" /></div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <nav aria-label="Super Admin navigation" className="admin-sidebar">
        <div className="admin-sidebar-brand"><span className="admin-sidebar-mark"><Send className="w-5 h-5" /></span><span><strong>Postflyr</strong><small>Social media management</small></span></div>
        <div className="admin-persona"><span className="admin-crown">♛</span><span><strong>Super Admin</strong><small>Platform control</small></span></div>
        <div className="admin-nav-heading">PLATFORM MANAGEMENT</div>
        {TABS.map((tab) => {
          if (tab.id === "integrations" && authState.role !== "super_admin") return null;
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? "page" : undefined}
              className={`admin-nav-item flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? "border-blue-700 text-white"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
        <div className="admin-nav-heading admin-nav-secondary">POLICIES</div>
        <Link href="/super-admin/ai-credits" className="admin-nav-item flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap">
          <Database className="w-4 h-4" /> AI Credit Policy
        </Link>
        <div className="admin-sidebar-status"><span className={`admin-status-dot ${overview?.systemHealth?.status === "ATTENTION" || overviewError ? "attention" : ""}`} /><span><strong>Platform status</strong><small>{overviewError ? "Status unavailable" : overview?.systemHealth?.status === "CORE_RESPONDING" ? "Core API responding" : overview?.systemHealth?.status === "ATTENTION" ? "Needs attention" : "Checking status"}</small></span></div>
      </nav>

      {toast && (
        <div className="admin-toast px-6 pt-4" role="status">
          <div
            className={`px-4 py-2.5 rounded-xl text-sm border ${
              toast.type === "error"
                ? "bg-red-500/10 border-red-500/30 text-red-300"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      <main className="admin-main p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto space-y-6">
        {/* PAGE 1: ADMIN OVERVIEW */}
        {activeTab === "integrations" && authState.role === "super_admin" && <IntegrationChecks />}
        {activeTab === "billing" && <BillingCenter mode="billing" estimatedMrr={overview?.metrics?.monthlyRecurringRevenue || 0} onManagePlans={() => setActiveTab("organizations")} />}
        {activeTab === "coupons" && <BillingCenter mode="coupons" />}
        {["subscriptions", "social", "posts", "analytics", "support", "health", "settings"].includes(activeTab) && (
          <section className="admin-detail-section">
            <div className="admin-detail-heading"><div><h1>{TABS.find((item) => item.id === activeTab)?.label}</h1><p>Platform-wide information and controls</p></div><button className="admin-refresh" onClick={loadOverview}><RefreshCw className="w-4 h-4" /> Refresh</button></div>
            {overviewError && <div className="admin-fetch-error" role="alert">{overviewError} <button onClick={loadOverview}>Retry</button></div>}
            {overview ? <>
              {activeTab === "subscriptions" && <div className="admin-panel"><h2>Subscription overview</h2><strong className="admin-feature-number">{compactNumber(overview.metrics.activeSubscriptions)}</strong><p>Active paid subscriptions</p><p>Estimated recurring revenue ₹{compactNumber(overview.metrics.monthlyRecurringRevenue)} per month</p><button className="admin-text-link" onClick={() => setActiveTab("organizations")}>Manage organization plans →</button></div>}
              {activeTab === "social" && <div className="admin-panel"><h2>Connected channels</h2><strong className="admin-feature-number">{compactNumber(overview.metrics.totalSocialConnections)}</strong>{overview.dashboard?.socialByPlatform?.map((item) => <div className="admin-health-row" key={item.platform}><span>{item.platform}</span><strong>{compactNumber(item.count)}</strong></div>)}<button className="admin-text-link" onClick={() => setActiveTab("integrations")}>Check integration health →</button></div>}
              {activeTab === "posts" && <div className="admin-panel"><h2>Publishing activity</h2><div className="admin-detail-stats"><span><strong>{compactNumber(overview.metrics.totalPosts)}</strong>Total posts</span><span><strong>{compactNumber(overview.metrics.totalPublishedPosts)}</strong>Published posts</span><span><strong>{compactNumber(overview.metrics.failedJobs)}</strong>Failed jobs</span></div><p>Use the tenant app to review individual posts and schedules.</p><Link className="admin-text-link" href="/dashboard">Open tenant app →</Link></div>}
              {activeTab === "analytics" && <div className="admin-panel"><h2>Registration trend · last 30 days</h2><GrowthChart points={overview.dashboard?.registrationTrend} /><div className="admin-detail-stats"><span><strong>{compactNumber(overview.metrics.totalRegisteredUsers)}</strong>Users</span><span><strong>{compactNumber(overview.metrics.totalOrganizations)}</strong>Organizations</span><span><strong>{compactNumber(overview.metrics.apiRequests)}</strong>API requests</span></div></div>}
              {activeTab === "support" && <div className="admin-panel"><h2>Support tickets</h2><p>Ticket management is not configured in this application yet. No ticket count is shown until a ticket store and workflow are connected.</p></div>}
              {activeTab === "health" && <><div className="admin-panel"><h2>Service health</h2><div className="admin-health-row"><span>Overall</span><strong>{overview.systemHealth.status}</strong></div><div className="admin-health-row"><span>Database</span><strong>{overview.systemHealth.databaseMode}</strong></div><div className="admin-health-row"><span>Node runtime</span><strong>{overview.systemHealth.nodeVersion}</strong></div><div className="admin-health-row"><span>Uptime</span><strong>{overview.systemHealth.uptimeSeconds}s</strong></div><div className="admin-health-row"><span>Memory</span><strong>{overview.systemHealth.memoryRssMb} MB</strong></div><div className="admin-health-row"><span>Encryption</span><strong>{overview.systemHealth.encryption?.algorithm || "Unavailable"}</strong></div><button className="admin-text-link" onClick={() => setActiveTab("integrations")}>Inspect integrations →</button></div>{authState.role === "super_admin" && <div className="admin-panel"><h2>Firebase Realtime Database</h2><p>{firebaseCheck?.error || (firebaseCheck?.status === "connected" ? "Read and write verified." : firebaseCheck?.status === "readable" ? "Read access verified." : "Checking connection…")}</p><button disabled={busy} className="admin-primary-button" onClick={checkFirebase}>Sync & test</button></div>}</>}
              {activeTab === "settings" && <div className="admin-panel"><h2>Platform settings</h2><p>Manage access, integration health and AI credit policy from the existing controls.</p><div className="admin-overview-actions"><button onClick={() => setActiveTab("security")}>Security center</button><button onClick={() => setActiveTab("integrations")}>Integrations</button><Link href="/super-admin/ai-credits">AI credit policy</Link></div></div>}
            </> : !overviewError && <div className="admin-panel admin-loading" role="status">Loading platform data…</div>}
          </section>
        )}
        {activeTab === "overview" && (
          <section className="admin-dashboard">
            <div className="admin-dashboard-intro"><div><h1>👋 Welcome, Super Admin</h1><p>Here is what is happening across your platform today.</p></div><button disabled={overviewLoading} onClick={loadOverview} className="admin-refresh"><RefreshCw className="w-4 h-4" /> {overviewLoading ? "Refreshing…" : "Refresh"}</button></div>
            {overviewError && <div className="admin-fetch-error" role="alert">{overviewError} <button onClick={loadOverview}>Retry</button></div>}
            {overview ? <>
              <div className="admin-kpis">
                {[
                  { label: "Total users", value: compactNumber(overview.metrics.totalRegisteredUsers), icon: Users, tone: "purple", tab: "users" },
                  { label: "Organizations", value: compactNumber(overview.metrics.totalOrganizations), icon: Building2, tone: "blue", tab: "organizations" },
                  { label: "Active subscriptions", value: compactNumber(overview.metrics.activeSubscriptions), icon: CreditCard, tone: "violet", tab: "subscriptions" },
                  { label: "Estimated MRR", value: `₹${compactNumber(overview.metrics.monthlyRecurringRevenue)}`, icon: BarChart3, tone: "pink", tab: "billing" }
                ].map((metric) => <button key={metric.label} className="admin-kpi" onClick={() => setActiveTab(metric.tab)}><span className={`admin-kpi-icon ${metric.tone}`}><metric.icon className="w-6 h-6" /></span><span><span className="admin-kpi-label">{metric.label}</span><strong>{metric.value}</strong><small>Current platform total</small></span></button>)}
              </div>
              <div className="admin-dashboard-grid">
                <article className="admin-panel admin-growth"><div className="admin-panel-heading"><h2><BarChart3 /> Platform growth</h2><span className="admin-legend"><i /> Users <i /> Organizations</span></div><GrowthChart points={overview.dashboard?.registrationTrend} /></article>
                <article className="admin-panel admin-social"><div className="admin-panel-heading"><h2><Share2 /> Connected social accounts</h2><button onClick={() => setActiveTab("social")}>View all →</button></div>{overview.dashboard?.socialByPlatform?.length ? overview.dashboard.socialByPlatform.map((item) => <div className="admin-social-row" key={item.platform}><span className="admin-platform-symbol">{item.platform.charAt(0).toUpperCase()}</span><strong>{item.platform}</strong><span>{compactNumber(item.count)} accounts</span></div>) : <p className="admin-empty">No connected accounts yet.</p>}</article>
                <article className="admin-panel admin-plans"><div className="admin-panel-heading"><h2><CreditCard /> Plan distribution</h2></div><div className="admin-plan-total"><strong>{compactNumber(overview.metrics.totalOrganizations)}</strong><small>Organizations</small></div>{overview.dashboard?.plans?.length ? overview.dashboard.plans.map((item) => <div className="admin-plan-row" key={item.plan}><span>{item.plan}</span><strong>{item.count}</strong></div>) : <p className="admin-empty">No organizations yet.</p>}</article>
                <article className="admin-panel admin-recent"><div className="admin-panel-heading"><h2><Building2 /> Recent organizations</h2><button onClick={() => setActiveTab("organizations")}>View all →</button></div><div className="admin-table-scroll"><table><thead><tr><th>Organization</th><th>Plan</th><th>Joined</th></tr></thead><tbody>{overview.dashboard?.recentOrganizations?.length ? overview.dashboard.recentOrganizations.map((org) => <tr key={org.organizationId}><td>{org.name}</td><td>{org.plan || "Unassigned"}</td><td>{org.createdAt ? new Date(org.createdAt).toLocaleDateString() : "—"}</td></tr>) : <tr><td colSpan="3">No organizations yet.</td></tr>}</tbody></table></div></article>
                <article className="admin-panel admin-publishing"><div className="admin-panel-heading"><h2><Send /> Post publishing overview</h2><button onClick={() => setActiveTab("posts")}>View details →</button></div><strong className="admin-feature-number">{compactNumber(overview.metrics.totalPublishedPosts)}</strong><p>Published posts across all organizations</p><div className="admin-mini-stats"><span>{compactNumber(overview.metrics.totalPosts)} total posts</span><span>{compactNumber(overview.metrics.failedJobs)} failed jobs</span></div></article>
                <article className="admin-panel admin-health"><div className="admin-panel-heading"><h2><Activity /> System health</h2><button className="admin-health-pill" onClick={() => setActiveTab("health")}>{overview.systemHealth.status}</button></div><div className="admin-health-row"><span>Database</span><strong>{overview.systemHealth.databaseMode}</strong></div><div className="admin-health-row"><span>Encryption</span><strong>{overview.systemHealth.encryption?.algorithm || "Unavailable"}</strong></div><div className="admin-health-row"><span>Active sessions</span><strong>{compactNumber(overview.metrics.activeSessions)}</strong></div></article>
              </div>
            </> : !overviewError && <div className="admin-panel admin-loading" role="status">Loading platform metrics…</div>}
          </section>
        )}
        {/* PAGE 2: USER MANAGEMENT */}
        {activeTab === "users" && (
          <section className="admin-management-page">
            <div className="admin-management-heading">
              <div><span className="admin-eyebrow">PEOPLE & ACCESS</span><h1>Clients & users</h1><p>Review accounts, sessions and access from one place.</p></div>
              <button type="button" className="admin-refresh" onClick={loadUsers}><RefreshCw className="w-4 h-4" /> Refresh users</button>
            </div>
            <div className="admin-summary-grid">
              <div className="admin-summary-card"><span>Total accounts</span><strong>{compactNumber(usersData.length)}</strong><small>Current view</small></div>
              <div className="admin-summary-card"><span>Active</span><strong>{compactNumber(usersData.filter((u) => /^active$/i.test(u.status || "Active")).length)}</strong><small>Available accounts</small></div>
              <div className="admin-summary-card"><span>Platform admins</span><strong>{compactNumber(usersData.filter((u) => ["admin", "super_admin", "platform_security_admin", "support_admin", "billing_admin"].includes(String(u.role || "").toLowerCase())).length)}</strong><small>Protected accounts</small></div>
              <div className="admin-summary-card"><span>Sessions</span><strong>{compactNumber(usersData.reduce((sum, u) => sum + Number(u.activeSessionsCount || 0), 0))}</strong><small>Active in current view</small></div>
            </div>
            <div className="admin-directory-toolbar">
              <div className="admin-directory-title"><strong>Account directory</strong><span>{compactNumber(usersData.length)} results</span></div>
              <div className="admin-directory-filters"><label className="admin-filter-search"><Search className="w-4 h-4" /><input aria-label="Search users by name, email or ID" type="search" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Search name, email or ID" /></label><select aria-label="Filter users by status" value={userStatusFilter} onChange={(e) => setUserStatusFilter(e.target.value)}><option value="ALL">All statuses</option><option value="Active">Active</option><option value="Suspended">Suspended</option><option value="Blocked">Blocked</option></select></div>
            </div>
            {usersError && <div className="admin-fetch-error" role="alert">{usersError}<button onClick={loadUsers}>Retry</button></div>}
            {usersLoading && <div className="admin-loading-line" role="status">Loading accounts…</div>}

            <div className="admin-directory-surface">
              <table className="admin-directory-table">
                <thead>
                  <tr>
                    <th className="p-3.5">User</th>
                    <th className="p-3.5">Role & Plan</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">MFA / Sessions</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {!usersLoading && !usersError && usersData.length === 0 && <tr><td colSpan={5} className="admin-directory-empty">No accounts match this view. Try another search or status.</td></tr>}
                  {usersData.map((u) => (
                    <tr key={u.userId}>
                      <td>
                        <div className="admin-person-cell"><span className="admin-person-initial" aria-hidden="true">{String(u.name || u.email || "U").charAt(0).toUpperCase()}</span><span><strong>{u.name || "Unnamed user"}</strong><small>{u.email}</small></span></div>
                      </td>
                      <td>
                        <span className={`admin-role-badge ${["admin", "super_admin"].includes(String(u.role || "").toLowerCase()) ? "is-admin" : ""}`}>{String(u.role || "user").replaceAll("_", " ")}</span>
                        <small className="admin-cell-subtext">{u.plan || "No plan"}</small>
                      </td>
                      <td><span className={`admin-state-pill ${/^active$/i.test(u.status || "Active") ? "is-active" : "is-warning"}`}><i />{u.status || "Active"}</span></td>
                      <td><span className="admin-session-text">{u.mfaEnabled ? "MFA on" : "MFA off"}<small>{compactNumber(u.activeSessionsCount)} active sessions</small></span></td>
                      <td className="admin-directory-actions">
                        <div className="admin-row-controls"><button className="admin-row-inspect" onClick={() => inspectUser(u.userId)}>Inspect</button><details className="admin-row-actions"><summary>Manage <ChevronDown className="w-3.5 h-3.5" /></summary><div className="admin-row-actions-list">
                          {!/^active$/i.test(u.status || "Active") && <button disabled={busy} onClick={() => handleUserAction(u.userId, "activate")}><UserCheck className="w-4 h-4" /> Activate account</button>}
                          {!/^suspended$/i.test(u.status || "") && <button disabled={busy} onClick={() => handleUserAction(u.userId, "suspend")}>Suspend account</button>}
                          {!/^blocked$/i.test(u.status || "") && <button disabled={busy} onClick={() => handleUserAction(u.userId, "block")}><UserX className="w-4 h-4" /> Block account</button>}
                          <button disabled={busy} onClick={() => handleUserAction(u.userId, "revoke_sessions")}>Revoke sessions</button>
                          {authState.role === "super_admin" && u.userId !== authState.user?.userId && !["admin", "super_admin", "platform_security_admin", "support_admin", "billing_admin"].includes(String(u.role || "").toLowerCase()) && <button disabled={busy} className="is-danger" onClick={() => setDeleteTarget(u)}><Trash2 className="w-4 h-4" /> {u.deletionPending ? "Retry deletion" : "Delete client"}</button>}
                        </div></details></div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedUserDetail && (
              <div className="admin-inspector">
                <div className="admin-inspector-heading">
                  <div><span className="admin-eyebrow">ACCOUNT INSPECTOR</span><h3>{selectedUserDetail.user.email}</h3></div>
                  <button onClick={() => setSelectedUserDetail(null)}>Close</button>
                </div>
                <div className="grid md:grid-cols-2 gap-4 text-xs">
                  <div className="admin-inspector-card space-y-1.5">
                    <div className="font-semibold mb-2">Active & Recent Sessions ({selectedUserDetail.sessions.length})</div>
                    {selectedUserDetail.sessions.map((s) => (
                      <div key={s.sessionId} className="border-b border-slate-800 pb-1.5">
                        <div className="text-slate-200">{s.deviceLabel} • IP: {s.ip}</div>
                        <div className="text-slate-400">{s.revokedAt ? `Revoked (${s.revokedAt})` : `Active • Expires ${s.expiresAt}`}</div>
                      </div>
                    ))}
                  </div>
                  <div className="admin-inspector-card space-y-1.5">
                    <div className="font-semibold mb-2">Login & Security History ({selectedUserDetail.loginHistory.length})</div>
                    {selectedUserDetail.loginHistory.slice(0, 10).map((ev) => (
                      <div key={ev.eventId || ev._id} className="border-b border-slate-800 pb-1.5">
                        <span className="text-indigo-300 font-medium">{ev.type}</span> — <span className="text-slate-300">{ev.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* PAGE 3: ORGANIZATION / TENANT MANAGEMENT */}
        {activeTab === "organizations" && (
          <section className="admin-management-page">
            <div className="admin-management-heading">
              <div><span className="admin-eyebrow">WORKSPACES & TENANTS</span><h1>Organizations</h1><p>Manage company workspaces, access, plans and data.</p></div>
              <button type="button" className="admin-refresh" onClick={loadOrganizations}><RefreshCw className="w-4 h-4" /> Refresh organizations</button>
            </div>
            <div className="admin-summary-grid">
              <div className="admin-summary-card"><span>Total organizations</span><strong>{compactNumber(orgsData.length)}</strong><small>Platform workspaces</small></div>
              <div className="admin-summary-card"><span>Active</span><strong>{compactNumber(orgsData.filter((org) => /^active$/i.test(org.status || "Active")).length)}</strong><small>Currently available</small></div>
              <div className="admin-summary-card"><span>Members</span><strong>{compactNumber(orgsData.reduce((sum, org) => sum + Number(org.memberCount || 0), 0))}</strong><small>Across all workspaces</small></div>
              <div className="admin-summary-card"><span>Social channels</span><strong>{compactNumber(orgsData.reduce((sum, org) => sum + Number(org.accountCount || 0), 0))}</strong><small>Connected accounts</small></div>
            </div>
            <div className="admin-org-toolbar"><div><strong>Organization directory</strong><p>Inspect each workspace before changing access or deleting data.</p></div><div className="admin-directory-filters"><label className="admin-filter-search"><Search className="w-4 h-4" /><input type="search" aria-label="Search organizations" value={orgSearch} onChange={(e) => setOrgSearch(e.target.value)} placeholder="Search organizations" /></label><select aria-label="Filter organizations by status" value={orgStatusFilter} onChange={(e) => setOrgStatusFilter(e.target.value)}><option value="ALL">All statuses</option><option value="Active">Active</option><option value="Suspended">Suspended</option></select></div></div>
            {orgsError && <div className="admin-fetch-error" role="alert">{orgsError}<button onClick={loadOrganizations}>Retry</button></div>}
            {orgsLoading && <div className="admin-loading-line" role="status">Loading organizations…</div>}
            <div className="admin-org-directory">
              {orgsData.filter((org) => (orgStatusFilter === "ALL" || String(org.status || "Active").toLowerCase() === orgStatusFilter.toLowerCase()) && `${org.name} ${org.organizationId}`.toLowerCase().includes(orgSearch.toLowerCase().trim())).map((org) => (
                <article key={org.organizationId} className="admin-org-row">
                  <div className="admin-org-identity"><span className="admin-org-avatar" aria-hidden="true">{String(org.name || "O").charAt(0).toUpperCase()}</span><div><h3>{org.name}</h3><small>{org.organizationId}</small></div></div>
                  <div className="admin-org-stat"><span>Plan</span><strong>{org.plan || "Unassigned"}</strong></div>
                  <div className="admin-org-stat"><span>Users</span><strong>{compactNumber(org.memberCount)}</strong></div>
                  <div className="admin-org-stat"><span>Channels</span><strong>{compactNumber(org.accountCount)}</strong></div>
                  <div className="admin-org-stat"><span>API calls</span><strong>{compactNumber(org.apiUsageCount)}</strong></div>
                  <span className={`admin-state-pill ${/^active$/i.test(org.status || "Active") ? "is-active" : "is-warning"}`}><i />{org.status || "Active"}</span>
                  <div className="admin-org-actions"><button className="admin-row-inspect" onClick={() => inspectOrg(org.organizationId)}>Details</button><details className="admin-row-actions"><summary>Manage <ChevronDown className="w-3.5 h-3.5" /></summary><div className="admin-row-actions-list">
                    {/^active$/i.test(org.status || "Active") ? <button disabled={busy} onClick={() => handleOrgAction(org.organizationId, "suspend")}>Suspend workspace</button> : <button disabled={busy} onClick={() => handleOrgAction(org.organizationId, "reactivate")}>Reactivate workspace</button>}
                    <button disabled={busy} onClick={() => handleOrgAction(org.organizationId, "export_data")}><Download className="w-4 h-4" /> Export data</button>
                    <button disabled={busy} className="is-danger" onClick={() => { const phrase = window.prompt(`Type "DELETE ${org.organizationId}" to permanently delete this organization and its data:`); if (phrase) handleOrgAction(org.organizationId, "delete_organization", { confirmationPhrase: phrase }); }}><Trash2 className="w-4 h-4" /> Delete organization</button>
                  </div></details></div>
                </article>
              ))}
              {!orgsLoading && !orgsError && !orgsData.some((org) => (orgStatusFilter === "ALL" || String(org.status || "Active").toLowerCase() === orgStatusFilter.toLowerCase()) && `${org.name} ${org.organizationId}`.toLowerCase().includes(orgSearch.toLowerCase().trim())) && <div className="admin-directory-empty">No organizations match this view.</div>}
            </div>
            <details className="admin-create-org"><summary><Plus className="w-4 h-4" /> Create organization <ChevronDown className="w-4 h-4" /></summary><div><p>Add a new company workspace with an initial plan.</p><form onSubmit={handleCreateOrg}>
                <input
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="Company name"
                  aria-label="Company name"
                  required
                />
                <select
                  value={newOrgPlan}
                  onChange={(e) => setNewOrgPlan(e.target.value)}
                  aria-label="Initial plan"
                >
                  <option>5-Day Trial</option>
                  <option>Starter</option>
                  <option>Growth</option>
                  <option>Pro Unlimited</option>
                  <option>Enterprise</option>
                </select>
                <button disabled={busy} type="submit" className="admin-primary-button">
                  <Plus className="w-4 h-4" /> Create organization
                </button>
              </form></div></details>

            {selectedOrgDetail && (
              <div className="admin-inspector">
                <div className="admin-inspector-heading">
                  <div><span className="admin-eyebrow">TENANT INSPECTOR</span><h3>{selectedOrgDetail.organization.name}</h3></div>
                  <button onClick={() => setSelectedOrgDetail(null)}>Close</button>
                </div>
                <div className="grid sm:grid-cols-4 gap-3">
                  <div className="admin-inspector-card">Plan<strong>{selectedOrgDetail.organization.plan}</strong></div>
                  <div className="admin-inspector-card">Storage<strong>{selectedOrgDetail.storageUsageMb} MB</strong></div>
                  <div className="admin-inspector-card">API usage<strong>{selectedOrgDetail.apiUsage}</strong></div>
                  <div className="admin-inspector-card">Integrations<strong>{selectedOrgDetail.integrationStatus?.healthyCount || 0} healthy / {selectedOrgDetail.integrationStatus?.expiredCount || 0} expired</strong></div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* PAGE 4: SECURITY CENTER */}
        {activeTab === "security" && (
          <section className="admin-management-page">
            <div className="admin-management-heading">
              <div><span className="admin-eyebrow">PLATFORM SAFETY</span><h1>Security & logs</h1><p>Monitor sign-ins, blocked IPs and suspicious activity.</p></div>
              <button onClick={loadSecurity} className="admin-refresh"><RefreshCw className="w-4 h-4" /> Refresh feed</button>
            </div>

            {securityData && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[
                    { label: "Failed Logins", value: securityData.summary.failedLoginsCount },
                    { label: "Suspicious Logins", value: securityData.summary.suspiciousLoginsCount },
                    { label: "Unusual IP Activity", value: securityData.summary.unusualIpCount },
                    { label: "Critical Alerts", value: securityData.summary.criticalAlertsCount },
                    { label: "Blocked IPs", value: securityData.summary.blockedIpsCount },
                    { label: "Active Sessions", value: securityData.summary.activeSessionsCount }
                  ].map((s) => (
                    <div key={s.label} className="admin-summary-card">
                      <span>{s.label}</span><strong>{compactNumber(s.value)}</strong>
                    </div>
                  ))}
                </div>

                {/* IP Blocklist Manager */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-white">IP Blocklist Enforcement</h3>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={blockIpInput}
                      onChange={(e) => setBlockIpInput(e.target.value)}
                      placeholder="IP address to block (e.g. 203.0.113.42)"
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={blockIpReason}
                      onChange={(e) => setBlockIpReason(e.target.value)}
                      placeholder="Reason"
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white flex-1 min-w-[200px]"
                    />
                    <button onClick={() => handleIpRule("block_ip")} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs text-white font-medium">
                      Block IP
                    </button>
                  </div>
                  {(securityData.blockedIps || []).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {securityData.blockedIps.map((b) => (
                        <div key={b.ip} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                          <span className="font-mono">{b.ip}</span>
                          <span className="text-red-300/70">({b.reason})</span>
                          <button onClick={() => handleIpRule("unblock_ip", b.ip)} className="underline text-white ml-1">Unblock</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid lg:grid-cols-3 gap-4">
                  {[
                    { title: "Failed Login Attempts", items: securityData.failedLogins || [] },
                    { title: "Suspicious Login Activity", items: securityData.suspiciousLogins || [] },
                    { title: "Unusual IP & Critical Alerts", items: [...(securityData.crossTenantAlerts || []), ...(securityData.unusualIpActivity || [])] }
                  ].map((panel) => (
                    <div key={panel.title} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                      <h3 className="text-sm font-semibold text-white">{panel.title}</h3>
                      <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                        {panel.items.length === 0 ? (
                          <div className="flex items-center gap-1.5 text-emerald-400 py-4">
                            <CheckCircle2 className="w-4 h-4" /> No incidents in this category.
                          </div>
                        ) : (
                          panel.items.map((ev) => (
                            <div key={ev.eventId || ev._id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-amber-300">{ev.type}</span>
                                <span className="text-[10px] text-slate-400 font-mono">{ev.ip}</span>
                              </div>
                              <p className="text-slate-300 mt-1">{ev.message}</p>
                              <p className="text-[10px] text-slate-500 mt-1">{ev.timestamp}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
