"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  LogOut,
  Mail,
  ShieldCheck,
  Building2,
  CheckCircle2,
  Laptop,
  KeyRound,
  CreditCard,
  ArrowRight,
  Share2,
  Settings,
  Trash2,
  Sparkles,
  UserCheck
} from "lucide-react";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { WorkspacePageSkeleton } from "@/components/ui/Skeletons";
import { clearStoredUser, getCsrfToken, getStoredUser, setStoredUser } from "@/lib/user";

export default function ProfilePage() {
  const [user, setUser] = useState(null);
  const [meData, setMeData] = useState(null);
  const [billingInfo, setBillingInfo] = useState(null);
  const [connectedAccounts, setConnectedAccounts] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [revokingId, setRevokingId] = useState("");
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const stored = getStoredUser();
    const fallbackInitials = stored?.name
      ? stored.name.trim().split(/\s+/).map((n) => n[0]).join("").slice(0, 2).toUpperCase()
      : "P";
    if (stored?.userId) {
      setUser({ ...stored, initials: fallbackInitials });
    }

    async function loadProfile() {
      try {
        const [meRes, billRes, accRes, sessRes] = await Promise.all([
          fetch("/api/auth/me", { credentials: "include" }).catch(() => null),
          fetch("/api/billing/status", { credentials: "include" }).catch(() => null),
          fetch("/api/accounts", { credentials: "include" }).catch(() => null),
          fetch("/api/auth/sessions", { credentials: "include" }).catch(() => null)
        ]);
        if (!active) return;

        let mergedUser = stored || {};
        if (meRes?.ok) {
          const meJson = await meRes.json();
          setMeData(meJson);
          if (meJson?.user?.userId) {
            mergedUser = {
              ...mergedUser,
              ...meJson.user,
              role: meJson.role,
              orgRole: meJson.orgRole,
              organizationName: meJson.organization?.name || null
            };
          }
        }

        if (billRes?.ok) {
          const billJson = await billRes.json();
          if (billJson?.success) {
            setBillingInfo(billJson);
            if (billJson.currentPlan) {
              mergedUser = {
                ...mergedUser,
                plan: billJson.currentPlan,
                isPaid: Boolean(billJson.isPaid)
              };
            }
          }
        }

        if (accRes?.ok) {
          const accJson = await accRes.json();
          if (Array.isArray(accJson.accounts)) {
            setConnectedAccounts(accJson.accounts);
          }
        }

        if (sessRes?.ok) {
          const sessJson = await sessRes.json();
          if (Array.isArray(sessJson.sessions)) {
            setSessions(sessJson.sessions);
          }
        }

        const initials = mergedUser.name
          ? mergedUser.name.trim().split(/\s+/).map((n) => n[0]).join("").slice(0, 2).toUpperCase()
          : "P";
        if (mergedUser.userId) {
          setStoredUser(mergedUser);
        }
        setUser({ ...mergedUser, initials });
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken()
        },
        credentials: "include",
        body: JSON.stringify({ allDevices: false })
      });
      if (!response.ok) throw new Error("Logout failed");
    } catch {
      toast.error("Could not sign out. Please try again.");
      return;
    }
    clearStoredUser();
    document.cookie = "postfly_uid=; path=/; max-age=0; SameSite=Lax";
    toast.success("Signed out successfully");
    router.replace("/login");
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

  if (loading && !user) {
    return <WorkspacePageSkeleton />;
  }

  const displayName = user?.name || "Workspace User";
  const displayEmail = user?.email || "No email on file";
  const displayRole = (meData?.orgRole || user?.orgRole || user?.role || "org_owner").replace(/_/g, " ");
  const displayPlan = billingInfo?.currentPlan || meData?.organization?.plan || user?.plan || "5-Day Trial";
  const displayWorkspace = meData?.organization?.name || (user?.name ? `${user.name}'s Workspace` : "Main Workspace");

  return (
    <div className="max-w-6xl mx-auto space-y-5 font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Account Profile
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5 truncate">
              Manage your workspace identity, subscription plan, connected channels, and active device sessions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/settings"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-[13px] font-semibold text-white shadow-2xs transition-colors no-underline"
          >
            <Settings className="w-4 h-4" />
            <span>Workspace Settings</span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-[13px] font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </section>

      {/* Hero Split Card with Generated 3D Character Visual */}
      <section className="rounded-2xl border border-[#E9EAF3] bg-white shadow-card overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#F1F2F8]">
            <div className="flex items-center gap-4 min-w-0">
              <div className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(110deg,#1E40AF,#1D4ED8,#1D4ED8)] text-xl sm:text-2xl font-bold text-white shadow-sm ring-4 ring-[#EFF6FF]">
                {user?.initials || "P"}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-[#17172E] truncate">{displayName}</h2>
                  {user?.emailVerified !== false && (
                    <span title="Verified Email" className="inline-flex items-center text-[#1D4ED8] shrink-0">
                      <CheckCircle2 className="w-4 h-4 fill-[#1D4ED8] text-white" />
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#667085] mt-1">
                  <Mail className="h-3.5 w-3.5 text-[#98A2B3] shrink-0" />
                  <span className="truncate">{displayEmail}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Active Account
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8] border border-[#BFDBFE]">
                    <ShieldCheck className="w-3 h-3" />
                    {user?.mfaEnabled ? "MFA Enabled" : "Session Protected"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
              <span className="text-[11px] font-semibold text-[#98A2B3] uppercase tracking-wider block mb-1">
                Workspace Role
              </span>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span className="text-sm font-semibold text-[#17172E] capitalize truncate">{displayRole}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
              <span className="text-[11px] font-semibold text-[#98A2B3] uppercase tracking-wider block mb-1">
                Subscription Plan
              </span>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CreditCard className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                  <span className="text-sm font-semibold text-[#17172E] truncate">{displayPlan}</span>
                </div>
                <Link href="/billing" className="text-[11px] font-semibold text-[#1D4ED8] hover:text-[#1E40AF] no-underline shrink-0">
                  Upgrade →
                </Link>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
              <span className="text-[11px] font-semibold text-[#98A2B3] uppercase tracking-wider block mb-1">
                Active Workspace
              </span>
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span className="text-sm font-semibold text-[#17172E] truncate">{displayWorkspace}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
              <span className="text-[11px] font-semibold text-[#98A2B3] uppercase tracking-wider block mb-1">
                Connected Channels
              </span>
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span className="text-sm font-semibold text-[#17172E]">
                  {connectedAccounts.length} {connectedAccounts.length === 1 ? "Channel" : "Channels"} Linked
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right 3D Character Showcase */}
        <div className="lg:col-span-5 bg-gradient-to-br from-[#EFF6FF] via-[#F7F8FC] to-emerald-50/50 p-6 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-[#E9EAF3]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8]">
              <Sparkles className="w-3.5 h-3.5" /> Multi-Tenant Workspace
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E9EAF3] text-[10px] font-semibold text-[#667085]">
              Encrypted Identity
            </span>
          </div>

          <div className="rounded-2xl bg-white border border-[#E9EAF3] p-2 shadow-sm overflow-hidden">
            <img
              src="/images/profile-workspace-3d.jpg"
              alt="Postflyr Account Workspace Character"
              className="w-full h-52 sm:h-56 object-cover rounded-xl"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 text-[11px] text-[#667085]">
            <span>Firebase &amp; HttpOnly Token Auth</span>
            <Link href="/team" className="font-semibold text-[#1D4ED8] hover:text-[#1E40AF] no-underline">
              Manage Team →
            </Link>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Connected Accounts */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F2F8] pb-3.5">
            <div>
              <h3 className="text-[15px] font-semibold text-[#17172E]">Linked Social Accounts</h3>
              <p className="text-xs text-[#667085] mt-0.5">Authorized OAuth publishing channels</p>
            </div>
            <Link
              href="/accounts"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] no-underline"
            >
              Manage <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {connectedAccounts.length > 0 ? (
            <div className="flex flex-wrap gap-2.5">
              {connectedAccounts.map((acc, idx) => (
                <div
                  key={acc._id || idx}
                  className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs font-semibold text-[#17172E]"
                >
                  <PlatformIcon platform={acc.platform} className="w-4 h-4 shrink-0" />
                  <span className="capitalize truncate max-w-[160px]">
                    {acc.accountName || acc.name || acc.platform}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#DCE4F0] bg-[#F7F8FC] p-6 text-center space-y-2.5">
              <p className="text-xs font-semibold text-[#17172E]">No social channels linked yet</p>
              <p className="text-[11px] text-[#667085]">
                Connect Facebook, Instagram, YouTube, LinkedIn, Threads, X, or Pinterest to publish &amp; track metrics.
              </p>
              <Link
                href="/accounts"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-xs font-semibold text-white no-underline transition-colors"
              >
                Connect Channel <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>

        {/* Live Security & Active Sessions */}
        <div className="lg:col-span-7 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F2F8] pb-3.5">
            <div>
              <h3 className="text-[15px] font-semibold text-[#17172E]">Security &amp; Active Sessions</h3>
              <p className="text-xs text-[#667085] mt-0.5">
                Live signed-in devices ({sessions.length}) and authenticator status
              </p>
            </div>
            <div className="flex items-center gap-2">
              {sessions.filter((s) => !s.isCurrent).length > 0 && (
                <button
                  type="button"
                  onClick={() => handleRevokeSession(null, true)}
                  disabled={revokingId === "all"}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Sign Out Others
                </button>
              )}
              <Link
                href="/settings"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] hover:bg-[#EFF6FF] px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] no-underline"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Security Tab
              </Link>
            </div>
          </div>

          {sessions.length === 0 ? (
            <div className="flex items-center justify-between p-4 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white border border-[#E9EAF3] flex items-center justify-center text-[#1D4ED8]">
                  <Laptop className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#17172E]">Current Session</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                      Active
                    </span>
                  </div>
                  <p className="text-xs text-[#667085] mt-0.5">Authenticated via HttpOnly security cookie</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3.5 py-2 rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>End Session</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessions.map((s) => (
                <div
                  key={s.sessionId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-white border border-[#E9EAF3] flex items-center justify-center text-[#1D4ED8] shrink-0">
                      <Laptop className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#17172E] flex items-center gap-2">
                        <span className="truncate">{s.deviceLabel || "Browser Session"}</span>
                        {s.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-[10px] font-semibold shrink-0">
                            This Device
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#667085] truncate">
                        IP: {s.ip || "Local"} · Active{" "}
                        {s.lastSeenAt ? new Date(s.lastSeenAt).toLocaleString() : "Now"}
                      </p>
                    </div>
                  </div>
                  {s.isCurrent ? (
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                    >
                      Sign out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.sessionId, false)}
                      disabled={revokingId === s.sessionId}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                    >
                      {revokingId === s.sessionId ? "Revoking..." : "Revoke"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
