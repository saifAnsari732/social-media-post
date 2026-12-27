"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "./admin.css";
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
  Users
} from "lucide-react";

const TABS = [
  { id: "overview", label: "Admin Overview", icon: Activity },
  { id: "users", label: "User Management", icon: Users },
  { id: "organizations", label: "Organizations & Tenants", icon: Building2 },
  { id: "security", label: "Security Center", icon: ShieldAlert }
];

export default function SuperAdminControlPanel() {
  const router = useRouter();
  const [authState, setAuthState] = useState({ loading: true, authorized: false, mfaRequired: false, user: null, role: null });
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  const [toast, setToast] = useState(null);

  // Tab data states
  const [overview, setOverview] = useState(null);
  const [usersData, setUsersData] = useState([]);
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("ALL");
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);

  const [orgsData, setOrgsData] = useState([]);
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
    if (!authState.authorized || authState.role !== "super_admin" || activeTab !== "overview") return;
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
    const res = await fetch("/api/super-admin/overview", { credentials: "include" });
    if (res.ok) setOverview(await res.json());
  }, []);

  const loadUsers = useCallback(async () => {
    const qs = new URLSearchParams();
    if (userSearch) qs.set("q", userSearch);
    if (userStatusFilter !== "ALL") qs.set("status", userStatusFilter);
    const res = await fetch(`/api/super-admin/users?${qs.toString()}`, { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      setUsersData(data.users || []);
    }
  }, [userSearch, userStatusFilter]);

  const loadOrganizations = useCallback(async () => {
    const res = await fetch("/api/super-admin/organizations", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      setOrgsData(data.organizations || []);
    }
  }, []);

  const loadSecurity = useCallback(async () => {
    const res = await fetch("/api/super-admin/security", { credentials: "include" });
    if (res.ok) setSecurityData(await res.json());
  }, []);

  useEffect(() => {
    if (!authState.authorized) return;
    if (activeTab === "overview") loadOverview();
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
      {/* Top Security Header */}
      <header className="admin-header z-30 border-b px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-700/20 border border-blue-700/40 flex items-center justify-center text-indigo-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white tracking-tight">Postflyr Super Admin</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                {String(authState.role || "super_admin").toUpperCase()}
              </span>
            </div>
            <p className="text-xs text-slate-400">Enterprise Control Plane • {authState.user?.email}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/dashboard" className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">
            Tenant App
          </Link>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav aria-label="Super Admin navigation" className="admin-sidebar">
        <div className="admin-nav-heading">CONTROL CENTER</div>
        {TABS.map((tab) => {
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
        <Link href="/super-admin/ai-credits" className="admin-nav-item flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap">
          <Database className="w-4 h-4" /> AI Credit Policy
        </Link>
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
        {activeTab === "overview" && (
          <section className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-white">Platform Overview & Infrastructure Telemetry</h2>
                <p className="text-xs text-slate-400">Live database, subscription, integration, and security metrics.</p>
              </div>
              <button
                onClick={loadOverview}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {overview ? (
              <>
                {authState.role === "super_admin" && <div className="admin-firebase-card flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="admin-firebase-icon"><Database className="w-5 h-5" /></div>
                    <div>
                      <h3 className="font-semibold">Firebase Realtime Database</h3>
                      <p className="text-xs text-slate-400" role="status">
                        {firebaseCheck?.status === "connected"
                          ? `Read and write verified at ${new Date(firebaseCheck.checkedAt).toLocaleString()}`
                          : firebaseCheck?.status === "readable"
                            ? "Read access verified. Sync to verify write access."
                            : firebaseCheck?.error || "Checking server connection…"}
                      </p>
                      {firebaseCheck?.snapshot?.checkedAt && (
                        <p className="text-xs text-slate-400 mt-1">
                          Last snapshot {new Date(firebaseCheck.snapshot.checkedAt).toLocaleString()} · {firebaseCheck.snapshot.totalUsers} users · {firebaseCheck.snapshot.totalOrganizations} organizations · {firebaseCheck.snapshot.publishedPosts} published posts
                        </p>
                      )}
                    </div>
                  </div>
                  {authState.role === "super_admin" && (
                    <button disabled={busy} onClick={checkFirebase} className="admin-primary-button">
                      Sync &amp; test
                    </button>
                  )}
                </div>}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                  {[
                    { label: "Total Registered Users", value: overview.metrics.totalRegisteredUsers },
                    { label: "Total Organizations", value: overview.metrics.totalOrganizations },
                    { label: "Active Users", value: overview.metrics.activeUsers },
                    { label: "Suspended Users", value: overview.metrics.suspendedUsers },
                    { label: "Active Subscriptions", value: overview.metrics.activeSubscriptions },
                    { label: "Monthly Recurring Revenue", value: `₹${(overview.metrics.monthlyRecurringRevenue || 0).toLocaleString()}` },
                    { label: "Total Social Connections", value: overview.metrics.totalSocialConnections },
                    { label: "Total Published Posts", value: overview.metrics.totalPublishedPosts },
                    { label: "Storage Usage", value: `${overview.metrics.storageUsageMb} MB` },
                    { label: "API Requests", value: overview.metrics.apiRequests },
                    { label: "Background Jobs", value: overview.metrics.backgroundJobs },
                    { label: "Failed Jobs", value: overview.metrics.failedJobs },
                    { label: "Active Sessions", value: overview.metrics.activeSessions },
                    { label: "Security Alerts (24h)", value: overview.metrics.securityAlertsCount },
                    { label: "System Health", value: overview.systemHealth.status }
                  ].map((m) => (
                    <div key={m.label} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                      <p className="text-[11px] uppercase tracking-wider text-slate-400">{m.label}</p>
                      <p className="mt-1.5 text-2xl font-bold text-white">{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Server className="w-4 h-4 text-indigo-400" /> Runtime & Encryption Health
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block">Database Engine</span>
                        <span className="text-white font-medium">{overview.systemHealth.databaseMode}</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block">Node Runtime / Uptime</span>
                        <span className="text-white font-medium">{overview.systemHealth.nodeVersion} • {overview.systemHealth.uptimeSeconds}s</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block">Memory (RSS / Heap)</span>
                        <span className="text-white font-medium">{overview.systemHealth.memoryRssMb} MB / {overview.systemHealth.heapUsedMb} MB</span>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block">Token Encryption at Rest</span>
                        <span className="text-emerald-400 font-medium">
                          {overview.systemHealth.encryption.algorithm} (Key {overview.systemHealth.encryption.activeKeyId})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <AlertTriangle className="w-4 h-4 text-amber-400" /> Recent Security Events
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {(overview.recentSecurityAlerts || []).length === 0 ? (
                        <p className="text-xs text-slate-400">No security events recorded yet.</p>
                      ) : (
                        overview.recentSecurityAlerts.map((ev) => (
                          <div key={ev.eventId || ev._id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs flex items-start justify-between gap-2">
                            <div>
                              <span className="font-semibold text-indigo-300">{ev.type}</span>
                              <p className="text-slate-300 mt-0.5">{ev.message}</p>
                            </div>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">{ev.severity}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-400">Loading platform metrics...</div>
            )}
          </section>
        )}

        {/* PAGE 2: USER MANAGEMENT */}
        {activeTab === "users" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-white">User Management</h2>
                <p className="text-xs text-slate-400">Search, audit, suspend/block accounts, and revoke active sessions. Passwords and secrets are never exposed.</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, ID..."
                    className="pl-9 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </div>
                <select
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="Suspended">Suspended</option>
                  <option value="Blocked">Blocked</option>
                </select>
                <button onClick={loadUsers} className="px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-700 text-xs text-white">
                  Filter
                </button>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 uppercase text-[11px]">
                  <tr>
                    <th className="p-3.5">User</th>
                    <th className="p-3.5">Role & Plan</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">MFA / Sessions</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {usersData.length === 0 && (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-400">No users found for the current filter.</td></tr>
                  )}
                  {usersData.map((u) => (
                    <tr key={u.userId} className="hover:bg-slate-800/40">
                      <td className="p-3.5">
                        <div className="font-medium text-white">{u.name}</div>
                        <div className="text-slate-400">{u.email}</div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-indigo-300 font-medium">{u.role}</div>
                        <div className="text-slate-400">{u.plan}</div>
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          (u.status || "Active") === "Active"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-red-500/15 text-red-300"
                        }`}>
                          {u.status || "Active"}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-300">
                        MFA: {u.mfaEnabled ? "Enabled" : "Off"} • Sessions: {u.activeSessionsCount || 0}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button onClick={() => inspectUser(u.userId)} className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
                            Inspect
                          </button>
                          <button disabled={busy} onClick={() => handleUserAction(u.userId, "activate")} className="px-2.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300">
                            <UserCheck className="w-3.5 h-3.5 inline mr-1" />Activate
                          </button>
                          <button disabled={busy} onClick={() => handleUserAction(u.userId, "suspend")} className="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300">
                            Suspend
                          </button>
                          <button disabled={busy} onClick={() => handleUserAction(u.userId, "block")} className="px-2.5 py-1 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300">
                            <UserX className="w-3.5 h-3.5 inline mr-1" />Block
                          </button>
                          <button disabled={busy} onClick={() => handleUserAction(u.userId, "revoke_sessions")} className="px-2.5 py-1 rounded bg-blue-700/15 hover:bg-blue-700/25 text-indigo-300">
                            Revoke Sessions
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedUserDetail && (
              <div className="bg-slate-900 border border-blue-700/30 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-white">Account Audit: {selectedUserDetail.user.email}</h3>
                  <button onClick={() => setSelectedUserDetail(null)} className="text-xs text-slate-400 hover:text-white">Close</button>
                </div>
                <div className="grid md:grid-cols-2 gap-4 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                    <div className="font-semibold text-slate-200 mb-2">Active & Recent Sessions ({selectedUserDetail.sessions.length})</div>
                    {selectedUserDetail.sessions.map((s) => (
                      <div key={s.sessionId} className="border-b border-slate-800 pb-1.5">
                        <div className="text-slate-200">{s.deviceLabel} • IP: {s.ip}</div>
                        <div className="text-slate-400">{s.revokedAt ? `Revoked (${s.revokedAt})` : `Active • Expires ${s.expiresAt}`}</div>
                      </div>
                    ))}
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                    <div className="font-semibold text-slate-200 mb-2">Login & Security History ({selectedUserDetail.loginHistory.length})</div>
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
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold text-white">Organization & Tenant Management</h2>
                <p className="text-xs text-slate-400">Isolate companies, configure limits, export authorized data, or execute verified deletion. Silent ownership transfer is blocked.</p>
              </div>
              <form onSubmit={handleCreateOrg} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="New company name..."
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                  required
                />
                <select
                  value={newOrgPlan}
                  onChange={(e) => setNewOrgPlan(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                >
                  <option>5-Day Trial</option>
                  <option>Starter</option>
                  <option>Growth</option>
                  <option>Pro Unlimited</option>
                  <option>Enterprise</option>
                </select>
                <button disabled={busy} type="submit" className="flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-700 text-xs text-white font-medium">
                  <Plus className="w-3.5 h-3.5" /> Create Org
                </button>
              </form>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {orgsData.map((org) => (
                <div key={org.organizationId} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-white text-sm">{org.name}</h3>
                      <p className="text-[11px] text-slate-400 font-mono">{org.organizationId}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] ${
                      org.status === "Active" ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"
                    }`}>
                      {org.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs bg-slate-950 rounded-lg p-2.5 border border-slate-800">
                    <div><div className="text-white font-semibold">{org.memberCount || 0}</div><div className="text-[10px] text-slate-400">Users</div></div>
                    <div><div className="text-white font-semibold">{org.accountCount || 0}</div><div className="text-[10px] text-slate-400">Channels</div></div>
                    <div><div className="text-white font-semibold">{org.apiUsageCount || 0}</div><div className="text-[10px] text-slate-400">API Calls</div></div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <button onClick={() => inspectOrg(org.organizationId)} className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
                      Details
                    </button>
                    {org.status === "Active" ? (
                      <button onClick={() => handleOrgAction(org.organizationId, "suspend")} className="px-2.5 py-1 rounded bg-amber-500/15 text-amber-300">
                        Suspend
                      </button>
                    ) : (
                      <button onClick={() => handleOrgAction(org.organizationId, "reactivate")} className="px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300">
                        Reactivate
                      </button>
                    )}
                    <button onClick={() => handleOrgAction(org.organizationId, "export_data")} className="px-2.5 py-1 rounded bg-blue-700/15 text-indigo-300">
                      <Download className="w-3 h-3 inline mr-1" />Export
                    </button>
                    <button
                      onClick={() => {
                        const phrase = window.prompt(`Type "DELETE ${org.organizationId}" to permanently delete this organization and its data:`);
                        if (phrase) handleOrgAction(org.organizationId, "delete_organization", { confirmationPhrase: phrase });
                      }}
                      className="px-2.5 py-1 rounded bg-red-500/15 text-red-300"
                    >
                      <Trash2 className="w-3 h-3 inline mr-1" />Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {selectedOrgDetail && (
              <div className="bg-slate-900 border border-blue-700/30 rounded-xl p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Tenant Inspector: {selectedOrgDetail.organization.name}</h3>
                  <button onClick={() => setSelectedOrgDetail(null)} className="text-slate-400 hover:text-white">Close</button>
                </div>
                <div className="grid sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">Plan: <strong className="text-white">{selectedOrgDetail.organization.plan}</strong></div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">Storage: <strong className="text-white">{selectedOrgDetail.storageUsageMb} MB</strong></div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">API Usage: <strong className="text-white">{selectedOrgDetail.apiUsage}</strong></div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">Integrations: <strong className="text-emerald-400">{selectedOrgDetail.integrationStatus?.healthyCount || 0} healthy / {selectedOrgDetail.integrationStatus?.expiredCount || 0} expired</strong></div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* PAGE 4: SECURITY CENTER */}
        {activeTab === "security" && (
          <section className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-white">Centralized Security Center</h2>
                <p className="text-xs text-slate-400">Monitor failed logins, suspicious login anomalies, unusual IP bursts, cross-tenant blocks, and refresh token reuse alerts.</p>
              </div>
              <button onClick={loadSecurity} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Feed
              </button>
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
                    <div key={s.label} className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
                      <p className="text-[11px] text-slate-400">{s.label}</p>
                      <p className="text-2xl font-bold text-white mt-1">{s.value}</p>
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
