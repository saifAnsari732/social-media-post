"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { 
  Link2, 
  Trash2, 
  Plus, 
  CheckCircle2, 
  RefreshCw, 
  Settings, 
  ShieldCheck, 
  Send, 
  ExternalLink,
  Users,
  Check, 
  Zap, 
  ArrowRight,
  AlertTriangle,
  AlertCircle,
  X
} from "lucide-react";
import toast from "react-hot-toast";
import ConnectModal from "@/components/modals/ConnectModal";
import { SocialCardSkeleton } from "@/components/ui/Skeletons";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { getStoredUser, getUserHeaders, checkPlanAccess, getUserPlanLimits, syncUserBillingStatus } from "@/lib/user";

const SUPPORTED_PLATFORMS = [
  {
    id: "instagram",
    name: "Instagram",
    desc: "Publish Reels, carousels, and stories with automated comments",
    category: "Visual & Short Video"
  },
  {
    id: "facebook",
    name: "Facebook",
    desc: "Post to your Pages, manage discussions, and track engagement",
    category: "Community & Pages"
  },
  {
    id: "youtube",
    name: "YouTube",
    desc: "Auto-publish YouTube Shorts and schedule video releases",
    category: "Video & Shorts"
  },
  {
    id: "threads",
    name: "Threads",
    desc: "Post text threads, engage with followers, and schedule updates",
    category: "Micro-blogging"
  },
  {
    id: "twitter",
    name: "Twitter / X",
    desc: "Publish posts, automate threads, and monitor mentions",
    category: "Micro-blogging"
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    desc: "Share professional articles, company updates, and insights",
    category: "Professional Network"
  },
  {
    id: "pinterest",
    name: "Pinterest",
    desc: "Create and publish Idea Pins and visual board collections",
    category: "Visual Discovery"
  }
];

export default function AccountsClient({ initialAccounts = [] }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6 max-w-7xl mx-auto">
          <div className="h-12 pf-shimmer rounded-2xl w-64" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <SocialCardSkeleton key={i} />
            ))}
          </div>
        </div>
      }
    >
      <AccountsContent initialAccounts={initialAccounts} />
    </Suspense>
  );
}

function AccountsContent({ initialAccounts = [] }) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [loading, setLoading] = useState(initialAccounts.length === 0);
  const [user, setUser] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorNotice, setErrorNotice] = useState(null);
  const [warningNotice, setWarningNotice] = useState(null);
  const [checks, setChecks] = useState({});
  const [providerConfig, setProviderConfig] = useState({});
  const router = useRouter();
  const searchParams = useSearchParams();
  const limits = getUserPlanLimits(user);

  useEffect(() => {
    const u = getStoredUser();
    setUser(u);
    fetchAccounts(u.userId);
    fetch("/api/accounts/config", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.status) setProviderConfig(data.status); }).catch(() => {});

    // Sync live billing status from DB to ensure stored user is not stale
    syncUserBillingStatus(u.userId).then((synced) => {
      if (synced) setUser(synced);
    });

    const handleUserUpdate = () => {
      setUser(getStoredUser());
    };

    window.addEventListener("user-updated", handleUserUpdate);
    window.addEventListener("storage", handleUserUpdate);

    const err = searchParams?.get("error");
    const connected = searchParams?.get("connected");
    const truncated = searchParams?.get("truncated");
    const skippedNoToken = Number(searchParams?.get("skippedNoToken") || 0);

    if (err) {
      const decoded = decodeURIComponent(err);
      setErrorNotice(decoded);
      toast.error("Connection issue — see details below", { duration: 5000 });
    } else if (connected) {
      const platformLabel =
        connected === "facebook"
          ? "Facebook"
          : connected === "instagram"
          ? "Instagram"
          : connected.charAt(0).toUpperCase() + connected.slice(1);
      toast.success(`${platformLabel} connected! Refreshing channels...`, { duration: 4000 });
      if (truncated === "1" || skippedNoToken > 0) {
        const parts = [];
        if (truncated === "1") parts.push("Additional Pages exist beyond the single-pass discovery limit.");
        if (skippedNoToken > 0) parts.push(`${skippedNoToken} discovered Page(s) lacked a Page access token and were skipped — confirm Business Manager Page roles and permissions.`);
        setWarningNotice(parts.join(" "));
      }
      // Auto-refresh after brief delay to show newly saved accounts
      setTimeout(() => fetchAccounts(getStoredUser()?.userId), 1200);
    }

    return () => {
      window.removeEventListener("user-updated", handleUserUpdate);
      window.removeEventListener("storage", handleUserUpdate);
    };
  }, [searchParams]);

  const fetchAccounts = async (targetUserId) => {
    try {
      setIsSyncing(true);
      const activeUser = getStoredUser();
      const userIdToUse = targetUserId || activeUser.userId;

      const res = await fetch("/api/accounts", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error("Could not load connected accounts.");
      if (data.accounts) setAccounts(data.accounts);
    } catch (error) {
      toast.error("Failed to load connected accounts");
    } finally {
      setLoading(false);
      setIsSyncing(false);
    }
  };

  async function verifyAccount(accountId) {
    setChecks(previous => ({ ...previous, [accountId]: { status: "checking" } }));
    let result = { status: "unavailable", reason: "Provider check could not complete." };
    try {
      const response = await fetch("/api/accounts/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: String(accountId) }),
      });
      if (response.ok) {
        const data = await response.json();
        result = typeof data === "object" && data !== null ? data : { status: "unavailable" };
      }
    } catch {}
    setChecks(previous => ({ ...previous, [accountId]: result }));
  }

  const handleOpenConnectModal = async () => {
    // Sync live billing status before checking plan permissions
    const activeUser = (await syncUserBillingStatus(user?.userId)) || getStoredUser();
    setUser(activeUser);
    const allowed = checkPlanAccess({
      action: "connect_channel",
      currentAccountCount: accounts.length,
      router,
      toast
    });
    if (allowed) {
      setIsModalOpen(true);
    }
  };

  const handleDirectConnect = async (platformId, reconnect = false) => {
    // Sync live billing status before checking plan permissions
    const activeUser = (await syncUserBillingStatus(user?.userId)) || getStoredUser();
    setUser(activeUser);
    const allowed = checkPlanAccess({
      action: "connect_channel",
      currentAccountCount: accounts.length,
      router,
      toast
    });
    if (allowed) {
      const provider = platformId === "twitter" ? "twitter" : platformId;
      const query = reconnect ? "?reconnect=1" : "";
      window.location.href = `/api/auth/connect/${provider}${query}`;
    }
  };

  const handleDelete = async (id, accountName) => {
    if (!confirm(`Are you sure you want to disconnect ${accountName || "this account"}?`)) return;
    try {
      const res = await fetch("/api/accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success("Channel disconnected successfully");
        setAccounts(accounts.filter(a => a._id !== id));
      } else {
        toast.error(data.error || "Failed to disconnect account");
      }
    } catch (e) {
      toast.error("Failed to disconnect account");
    }
  };

  const getConnectedAccForPlatform = (platformId) => {
    return accounts.filter(a => a.platform?.toLowerCase() === platformId.toLowerCase());
  };

  const totalConnected = accounts.length;

  return (
    <div className="space-y-7 max-w-7xl mx-auto font-sans">
      
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-slate-950 tracking-tight">Social Channels</h1>
          <p className="text-xs lg:text-sm text-slate-600 mt-1 font-normal">
            Connect, authorize, and manage your social channels from one unified hub.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => fetchAccounts(user?.userId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-all shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
            title="Sync accounts status"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? "animate-spin text-blue-700" : "text-slate-500"}`} />
            <span className="hidden sm:inline">Refresh Channels</span>
          </button>

          <button
            onClick={handleOpenConnectModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-xs font-semibold text-white shadow-xs shadow-blue-700/20 hover:shadow-blue-700/30 transition-all cursor-pointer active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span>Connect Channel</span>
          </button>
        </div>
      </div>

      {warningNotice && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex items-start justify-between gap-4 text-amber-950">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed font-medium">{warningNotice}</div>
          </div>
          <button onClick={() => setWarningNotice(null)} className="p-1 rounded-lg text-amber-700 hover:bg-amber-200/50 cursor-pointer" title="Dismiss warning">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Modern High-Contrast Error Alert UI */}
      {errorNotice && (
        <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border-2 border-rose-300 shadow-sm flex items-start justify-between gap-4 text-rose-950 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-rose-200/80 text-rose-700 shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-rose-950">Channel Connection Notice</h3>
                <span className="px-2 py-0.5 rounded-md bg-rose-200 text-rose-800 text-[10px] font-bold uppercase tracking-wider">
                  Action Required
                </span>
              </div>
              <p className="text-xs text-rose-900 leading-relaxed font-medium">
                {errorNotice}
              </p>
              {errorNotice.toLowerCase().includes("instagram") && (
                <p className="text-[11px] text-rose-800 bg-white/70 p-2.5 rounded-xl border border-rose-200/80 mt-2 font-normal leading-relaxed">
                  💡 <strong>Instagram tip:</strong> Instagram Business accounts are discovered via your linked Facebook Pages. Go to <strong>business.facebook.com</strong> → Settings → Instagram Accounts to link your Instagram to a Facebook Page first.
                </p>
              )}
              {(errorNotice.toLowerCase().includes("no facebook pages") || errorNotice.toLowerCase().includes("no pages found") || errorNotice.toLowerCase().includes("pages found")) && (
                <p className="text-[11px] text-rose-800 bg-white/70 p-2.5 rounded-xl border border-rose-200/80 mt-2 font-normal leading-relaxed">
                  💡 <strong>Access tip:</strong> While a Meta app is in Development Mode, only App Admins, Developers, or Testers can connect Pages. Verify your role in the <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="underline">Meta Developer Portal</a> and ensure your Page and linked Instagram Professional account are selected in the consent dialog.
                </p>
              )}
              {(errorNotice.toLowerCase().includes("permission") || errorNotice.toLowerCase().includes("role") || errorNotice.toLowerCase().includes("tester")) && (
                <p className="text-[11px] text-rose-800 bg-white/70 p-2.5 rounded-xl border border-rose-200/80 mt-2 font-normal leading-relaxed">
                  💡 <strong>Access tip:</strong> Ensure this Facebook account is added to <strong>App Roles ➔ Testers</strong> at <a href="https://developers.facebook.com" target="_blank" className="underline">developers.facebook.com</a> before connecting.
                </p>
              )}
              {(errorNotice.toLowerCase().includes("organization") || errorNotice.toLowerCase().includes("linkedin") || errorNotice.toLowerCase().includes("scope")) && (
                <p className="text-[11px] text-rose-800 bg-white/70 p-2.5 rounded-xl border border-rose-200/80 mt-2 font-normal leading-relaxed">
                  💡 <strong>LinkedIn tip:</strong> To connect LinkedIn Company Pages, your app in <a href="https://www.linkedin.com/developers/apps" target="_blank" className="underline font-bold">LinkedIn Developer Portal</a> needs the <strong>Community Management API</strong> product enabled under the <em>Products</em> tab. For personal posting, <strong>Share on LinkedIn</strong> is used.
                </p>
              )}
            </div>
          </div>
          <button
            onClick={() => setErrorNotice(null)}
            className="p-1.5 rounded-lg text-rose-600 hover:text-rose-900 hover:bg-rose-200/50 transition-colors shrink-0 cursor-pointer"
            title="Dismiss notice"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* Overview Stat Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-white border border-[#E9EAF3] shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center font-bold shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#667085] truncate">Connected</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold whitespace-nowrap shrink-0">
                Saved
              </span>
            </div>
            <span className="text-base font-bold text-[#17172E] block truncate mt-0.5">{totalConnected} Linked Channels</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-[#E9EAF3] shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#667085] truncate">Connection checks</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold whitespace-nowrap shrink-0">
                On demand
              </span>
            </div>
            <span className="text-base font-bold text-[#17172E] block truncate mt-0.5">All 7 Platforms</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-[#E9EAF3] shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#667085] truncate">Supported Networks</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold whitespace-nowrap shrink-0">
                Ready
              </span>
            </div>
            <span className="text-base font-bold text-[#17172E] block truncate mt-0.5">{SUPPORTED_PLATFORMS.length} Platforms</span>
          </div>
        </div>
      </div>

      {/* Expired Trial Warning Banner */}
      {limits.isExpired && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-rose-100 text-rose-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">5-Day Free Trial Expired — Actions Blocked</h3>
              <p className="text-xs text-rose-700 mt-0.5">
                Your free trial has ended. Connecting new channels, publishing, and auto-sync are restricted until a subscription is activated.
              </p>
            </div>
          </div>
          <button
            onClick={() => router.push("/billing")}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shrink-0 shadow-sm cursor-pointer"
          >
            Upgrade Plan Now →
          </button>
        </div>
      )}

      {/* Channels Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 7 }).map((_, i) => (
            <SocialCardSkeleton key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {SUPPORTED_PLATFORMS.map((platform) => {
            const connectedAccs = getConnectedAccForPlatform(platform.id);
            const isConnected = connectedAccs.length > 0;
            const config = providerConfig[platform.id];

            if (isConnected) {
              return connectedAccs.map((acc) => (
                <div 
                  key={acc._id} 
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:border-slate-300 hover:shadow-xs transition-all flex flex-col justify-between space-y-4 group"
                >
                  <div>
                    {/* Top Row: Brand Icon / Avatar + Status Pill */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {acc.avatar ? (
                          <img src={acc.avatar} alt={acc.name} className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-2xs" />
                        ) : (
                          <div className="p-1 rounded-xl bg-slate-50 border border-slate-200/80 shadow-2xs">
                            <PlatformIcon platform={platform.id} className="w-9 h-9" />
                          </div>
                        )}
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            {platform.name}
                          </span>
                          <span className="text-xs font-semibold text-slate-700">
                            {acc.category || platform.category}
                          </span>
                        </div>
                      </div>
                      {(() => {
                        const check = checks[acc._id];
                        const status = (typeof check === "string" ? check : check?.status) || (acc.tokenStatus === "expired" || acc.tokenStatus === "reconnect" ? "reconnect" : "connected");
                        const badgeMap = {
                          reachable: { label: "Reachable", cls: "text-emerald-700 bg-emerald-50 border-emerald-200" },
                          reconnect: { label: "Reconnect required", cls: "text-amber-800 bg-amber-50 border-amber-200" },
                          permission: { label: "Permission denied", cls: "text-rose-700 bg-rose-50 border-rose-200" },
                          mismatch: { label: "Destination mismatch", cls: "text-rose-700 bg-rose-50 border-rose-200" },
                          unavailable: { label: "Temporarily unavailable", cls: "text-slate-700 bg-slate-100 border-slate-200" },
                          unsupported: { label: "Unsupported check", cls: "text-slate-600 bg-slate-50 border-slate-200" },
                          checking: { label: "Checking…", cls: "text-blue-700 bg-blue-50 border-blue-200" },
                          connected: { label: "Connected", cls: "text-emerald-700 bg-emerald-50 border-emerald-200" }
                        };
                        const info = badgeMap[status] || badgeMap.connected;
                        return (
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${info.cls}`}>
                            {status === "connected" || status === "reachable" ? <Check className="w-3 h-3 stroke-[2.5]" /> : null}
                            {info.label}
                          </span>
                        );
                      })()}
                    </div>

                    {/* Account Name & Info */}
                    <div className="mt-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <h4 className="text-sm font-bold text-slate-950 truncate flex items-center gap-1" title={acc.name || acc.accountName}>
                          {acc.name || acc.accountName || `${platform.name} Channel`}
                          {acc.isVerified && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 fill-blue-50 shrink-0" title="Verified Public Page" />
                          )}
                        </h4>
                        {acc.accountType && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold shrink-0">
                            {acc.accountType}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium truncate">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                        <span className="font-semibold text-blue-700 truncate">
                          {acc.handle || (acc.username ? `${acc.username.startsWith('@') || acc.username.includes('.') ? acc.username : `@${acc.username}`}` : "Connected")}
                        </span>
                        {acc.followersFormatted && (
                          <span className="text-slate-400 text-[11px] shrink-0 font-normal">• {acc.followersFormatted} followers</span>
                        )}
                      </div>

                      {/* Public Page Metadata Block (for Meta App Review compliance) */}
                      {(platform.id === "facebook" || platform.id === "instagram") && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] space-y-1">
                          <div className="flex items-center justify-between text-slate-700 font-medium">
                            <span>Category / About:</span>
                            <span className="font-semibold text-slate-900">{acc.category || "Business & Community"}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-600">
                            <span>Page Verification:</span>
                            <span>{acc.isVerified ? "Verified" : "Not confirmed"}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-500 text-[10px] pt-1 border-t border-slate-200/60 mt-1">
                            <span className="font-semibold text-blue-700">Source: Meta Graph API</span>
                            <span>Public Page Metadata</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <div className="text-xs">
                      {(() => {
                        const check = checks[acc._id];
                        const status = typeof check === "string" ? check : check?.status;
                        const detail = typeof check === "object" && check ? check.reason : "";
                        const missing = typeof check === "object" && Array.isArray(check?.missingPermissions) ? check.missingPermissions : [];
                        return (
                          <>
                            <div className="flex items-center gap-3">
                              <button type="button" className="font-semibold text-blue-700 cursor-pointer" disabled={status === "checking"}
                                onClick={() => verifyAccount(acc._id)}>Check connection</button>
                              {["reconnect", "permission", "mismatch"].includes(status || acc.tokenStatus) && (
                                <button type="button" className="font-semibold text-amber-700 hover:underline cursor-pointer"
                                  onClick={() => handleDirectConnect(platform.id, true)}>Reconnect</button>
                              )}
                            </div>
                            <p role="status" className="text-slate-600">{
                              detail || ({ checking:"Checking…", reachable:"Provider confirmed access", reconnect:"Reconnect this account",
                                permission:"Provider denied permission", mismatch:"Provider returned a different destination",
                                unavailable:"Temporarily unavailable", unsupported:"Check unsupported" })[status] || ""
                            }</p>
                            {missing.length > 0 && (
                              <p className="text-[10.5px] text-rose-700 mt-0.5">Missing: {missing.join(", ")}</p>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <button
                      onClick={() => handleDelete(acc._id, acc.accountName)}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Disconnect
                    </button>
                  </div>
                </div>
              ));
            }

            {/* Unconnected Card */}
            return (
              <div 
                key={platform.id} 
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:border-blue-200 hover:shadow-xs transition-all flex flex-col justify-between space-y-4"
              >
                <div>
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="p-1 rounded-xl bg-slate-50 border border-slate-200/80 shadow-2xs">
                      <PlatformIcon platform={platform.id} className="w-9 h-9" />
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                      {config?.ready === false ? "Setup required" : "Not connected"}
                    </span>
                  </div>

                  {/* Title & Description */}
                  <div className="mt-3.5">
                    <h4 className="text-sm font-bold text-slate-950">{platform.name}</h4>
                    <p className="text-xs text-slate-500 font-normal mt-1 leading-relaxed">
                      {platform.desc}
                    </p>
                    {config?.ready === false && (
                      <p className="text-[10px] text-rose-700 mt-2">Administrator setup required: {config.missing.join(", ")}</p>
                    )}
                  </div>
                </div>

                {/* Connect Action Button */}
                <div className="pt-2">
                  <button
                    onClick={() => handleDirectConnect(platform.id)}
                    disabled={config?.ready === false}
                    title={config?.ready === false ? `Missing: ${config.missing.join(", ")}` : "Start official OAuth connection"}
                    className="w-full py-2 px-3 rounded-xl border border-slate-300 bg-white hover:bg-blue-700 hover:text-white hover:border-blue-700 text-slate-800 text-xs font-semibold shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white disabled:hover:text-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Connect Channel</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal */}
      <ConnectModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        userId={user?.userId}
        onFinish={() => fetchAccounts(user?.userId)}
      />

    </div>
  );
}
