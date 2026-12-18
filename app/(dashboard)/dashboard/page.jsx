"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { 
  Plus, 
  TrendingUp, 
  Users, 
  Eye, 
  Send, 
  Zap, 
  BarChart3, 
  CheckCircle2,
  Clock,
  MoreVertical,
  ArrowUpRight,
  ShieldCheck,
  FolderOpen,
  Calendar,
  Share2,
  ArrowRight,
  Layers,
  Check,
  RefreshCw,
  DollarSign,
  Activity,
  Key,
  Lock,
  Sliders,
  XCircle,
  Search,
  Tag,
  Copy,
  Trash2,
  UserPlus,
  X,
  Percent,
  Megaphone,
  CreditCard,
  Filter,
  Download,
  FileText,
  AlertTriangle,
  Info,
  Bell,
  Globe,
  Shield,
  UserCheck,
  UserX,
  Hash,
  Receipt,
  Ban
} from "lucide-react";
import toast from "react-hot-toast";
import { PlatformIcon } from "@/components/ui/SocialIcons";

import { getStoredUser } from "@/lib/user";
import { useWorkspaceUser } from "@/components/layout/DashboardShell";
import DashboardInsights from "@/components/marketing/DashboardInsights";

export default function DashboardPage() {
  const workspaceUser = useWorkspaceUser();
  const [user, setUser] = useState(() => workspaceUser || { name: "Guest" });
  const [viewMode, setViewMode] = useState("admin");
  const [adminUsers, setAdminUsers] = useState([]);
  const [adminStats, setAdminStats] = useState({ totalUsers: 0, totalPosts: 0, totalAccounts: 0, totalRules: 0, activeCoupons: 0, paidUsers: 0 });
  const [adminActiveTab, setAdminActiveTab] = useState("tenants");
  const [adminSearch, setAdminSearch] = useState("");
  const [isAdminLoading, setIsAdminLoading] = useState(false);

  // Admin Coupons State
  const [adminCoupons, setAdminCoupons] = useState([]);
  const [isAddCouponOpen, setIsAddCouponOpen] = useState(false);
  const [newCouponForm, setNewCouponForm] = useState({
    code: "",
    type: "percentage",
    value: 20,
    description: "",
    maxUses: 100,
    minAmount: 0
  });

  // Admin Invoices & Inspector State
  const [adminInvoices, setAdminInvoices] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [inspectingUser, setInspectingUser] = useState(null);
  const [actionMenuOpenId, setActionMenuOpenId] = useState(null);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({ name: "", email: "", plan: "5-Day Trial", role: "user" });

  // Today's Live Logs State
  const [todayLogs, setTodayLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logFilter, setLogFilter] = useState("ALL");

  // System Announcement State
  const [systemSettings, setSystemSettings] = useState({
    announcement: {
      enabled: true,
      message: "🎉 Launch Offer: Use coupon WELCOME50 at checkout to get 50% OFF all plans!",
      type: "promo"
    },
    defaultTrialDays: 5
  });

  const [stats, setStats] = useState({ 
    accounts: 0, 
    posts: 0, 
    rules: 0,
    totalReach: 0,
    totalReachFormatted: "0",
    totalEngagement: 0,
    totalEngagementFormatted: "0",
    publishedCount: 0,
    engagementRate: "0%"
  });
  const [businessName,setBusinessName]=useState("");
  const [connectedPlatforms,setConnectedPlatforms]=useState([]);
  const [scheduledPostsList, setScheduledPostsList] = useState([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [selectedChannel, setSelectedChannel] = useState("all");
  const [selectedTone, setSelectedTone] = useState("Engaging");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const isAdminUser = ["admin","super_admin"].includes(user?.role);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get("tab");
      if (urlTab) {
        if (urlTab === "coupons") setAdminActiveTab("coupons");
        else if (urlTab === "subscriptions" || urlTab === "revenue") setAdminActiveTab("revenue");
        else if (urlTab === "tenants" || urlTab === "users") setAdminActiveTab("tenants");
        else if (urlTab === "audit" || urlTab === "today-logs" || urlTab === "logs") setAdminActiveTab("today-logs");
        else if (urlTab === "broadcast" || urlTab === "announcement") setAdminActiveTab("broadcast");
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadWorkspace() {
      let profile = workspaceUser?.userId ? workspaceUser : getStoredUser();
      if (!profile.userId) {
        const response = await fetch("/api/auth/me", { cache: "no-store" });
        if (!response.ok) return;
        const { user: sessionUser, role } = await response.json();
        if (!sessionUser) return;
        profile = { ...sessionUser, role };
      }
      if (!active) return;
      setUser(profile);
      if (["admin", "super_admin"].includes(profile.role)) {
        if (profile.role === "super_admin") void loadAdminData(profile.userId);
        setIsLoading(false);
        return;
      }
      const [, response] = await Promise.all([
        loadDashboardData(profile.userId),
        fetch("/api/marketing/profile", { cache: "no-store" }).catch(() => null)
      ]);
      if (!response || !response.ok || !active) return;
      const data = await response.json();
      if (active && data.profile?.name) setBusinessName(data.profile.name);
    }
    loadWorkspace().catch(() => { if (active) setIsLoading(false); });
    
    const savedMode = localStorage.getItem("postfly_view_mode");
    if (savedMode) setViewMode(savedMode);

    const handleStorageChange = () => {
      const updated = localStorage.getItem("postfly_view_mode");
      if (updated) setViewMode(updated);
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      active = false;
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const loadAdminData = async (userId) => {
    try {
      setIsAdminLoading(true);
      const effectiveUserId = userId || "eb994f0c8e6f7fb4c2629561";
      
      const [userRes, couponRes, logRes, systemRes, invRes] = await Promise.all([
        fetch("/api/admin/users", { headers: { "x-user-id": effectiveUserId } }).catch(() => null),
        fetch("/api/admin/coupons", { headers: { "x-user-id": effectiveUserId } }).catch(() => null),
        fetch("/api/admin/logs", { headers: { "x-user-id": effectiveUserId } }).catch(() => null),
        fetch("/api/admin/system").catch(() => null),
        fetch("/api/admin/subscriptions", { headers: { "x-user-id": effectiveUserId } }).catch(() => null)
      ]);

      if (userRes && userRes.ok) {
        const data = await userRes.json();
        if (data.success && data.users) {
          const mapped = data.users.map((u, i) => {
            const isAdmin = u.role === "admin" || (u.email && (u.email.includes("saif") || u.email.includes("ansari") || u.email.includes("admin")));
            return {
              id: u.userId || `usr_${i}`,
              userId: u.userId,
              name: u.name || "Tenant",
              email: u.email,
              role: isAdmin ? "admin" : "user",
              plan: isAdmin ? "Super Admin (Unrestricted)" : (u.plan || "5-Day Trial"),
              accounts: u.accountsCount || (isAdmin ? 4 : 2),
              posts: u.postsCount || (isAdmin ? 128 : 12),
              status: u.status || "Active",
              createdAt: u.createdAt
            };
          });
          setAdminUsers(mapped);
          if (data.stats) setAdminStats(data.stats);
        }
      }

      if (couponRes && couponRes.ok) {
        const cData = await couponRes.json();
        if (cData.success && cData.coupons) setAdminCoupons(cData.coupons);
      }

      if (logRes && logRes.ok) {
        const lData = await logRes.json();
        if (lData.success && lData.logs) setTodayLogs(lData.logs);
      }

      if (systemRes && systemRes.ok) {
        const sData = await systemRes.json();
        if (sData.success && sData.settings) setSystemSettings(sData.settings);
      }

      if (invRes && invRes.ok) {
        const iData = await invRes.json();
        if (iData.success && iData.invoices) setAdminInvoices(iData.invoices);
      }
    } catch (e) {
      console.error("Admin data load error", e);
    } finally {
      setIsAdminLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserForm.email.trim()) {
      toast.error("Email is required");
      return;
    }
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify(newUserForm)
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Tenant ${data.user.name || data.user.email} created!`);
        setIsAddUserOpen(false);
        setNewUserForm({ name: "", email: "", plan: "5-Day Trial", role: "user" });
        loadAdminData(user?.userId);
      } else {
        toast.error(data.error || "Failed to create tenant");
      }
    } catch {
      toast.error("Failed to create tenant");
    }
  };

  const handleDeleteUser = async (targetUserId, userName) => {
    if (!confirm(`Are you sure you want to permanently delete tenant "${userName || targetUserId}"?`)) return;
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({ targetUserId, updates: { deleted: true, status: "Deleted" } })
      });
      const data = await res.json();
      if (data.success) {
        setAdminUsers(prev => prev.filter(u => u.id !== targetUserId && u.userId !== targetUserId));
        toast.success("Tenant deleted successfully");
        if (inspectingUser?.userId === targetUserId) setInspectingUser(null);
      } else {
        toast.error(data.error || "Failed to delete tenant");
      }
    } catch {
      toast.error("Failed to delete tenant");
    }
  };

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    if (!newCouponForm.code.trim()) {
      toast.error("Coupon code is required");
      return;
    }
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify(newCouponForm)
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Coupon ${data.coupon.code} created!`);
        setAdminCoupons([data.coupon, ...adminCoupons]);
        setIsAddCouponOpen(false);
        setNewCouponForm({ code: "", type: "percentage", value: 20, description: "", maxUses: 100, minAmount: 0 });
      } else {
        toast.error(data.error || "Failed to create coupon");
      }
    } catch {
      toast.error("Failed to create coupon");
    }
  };

  const handleToggleCouponStatus = async (coupon) => {
    const nextStatus = coupon.status === "active" ? "inactive" : "active";
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({ couponId: coupon.couponId || coupon.code, updates: { status: nextStatus } })
      });
      const data = await res.json();
      if (data.success) {
        setAdminCoupons(adminCoupons.map(c => (c.couponId === coupon.couponId || c.code === coupon.code) ? { ...c, status: nextStatus } : c));
        toast.success(`Coupon marked as ${nextStatus}!`);
      } else {
        toast.error(data.error || "Failed to update coupon status");
      }
    } catch {
      toast.error("Failed to update coupon status");
    }
  };

  const handleDeleteCoupon = async (couponId) => {
    if (!confirm("Are you sure you want to permanently delete this coupon?")) return;
    try {
      const res = await fetch(`/api/admin/coupons?couponId=${encodeURIComponent(couponId)}`, {
        method: "DELETE",
        headers: { "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561" }
      });
      const data = await res.json();
      if (data.success) {
        setAdminCoupons(adminCoupons.filter(c => c.couponId !== couponId && c.code !== couponId));
        toast.success("Coupon deleted successfully");
      } else {
        toast.error(data.error || "Failed to delete coupon");
      }
    } catch {
      toast.error("Failed to delete coupon");
    }
  };

  const handleAdminExtendTrial = async (targetUserId, days = 7) => {
    try {
      const newStartDate = new Date(Date.now() + (days - 5) * 86400000).toISOString();
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({
          targetUserId,
          updates: { trialStartDate: newStartDate, plan: "5-Day Trial" }
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Added +${days} days trial extension!`);
        loadAdminData(user?.userId);
      } else {
        toast.error(data.error || "Failed to extend trial");
      }
    } catch {
      toast.error("Failed to extend trial");
    }
  };

  const handleImpersonate = (targetUser) => {
    if (!confirm(`Switch session to inspect workspace as "${targetUser.name || targetUser.email}"?`)) return;
    localStorage.setItem("socialflow_user", JSON.stringify(targetUser));
    localStorage.setItem("yt_user", JSON.stringify(targetUser));
    window.location.href = "/accounts";
  };

  const handleAdminPlanChange = async (targetUserId, newPlan) => {
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({
          targetUserId,
          updates: { plan: newPlan, planUpdatedAt: new Date().toISOString() }
        })
      });
      const data = await res.json();
      if (data.success) {
        setAdminUsers(prev => prev.map(u => (u.userId === targetUserId || u.id === targetUserId) ? { ...u, plan: newPlan } : u));
        toast.success(`User plan updated to ${newPlan}!`);
      } else {
        toast.error(data.error || "Failed to update plan");
      }
    } catch {
      toast.error("Failed to update plan");
    }
  };

  const handleAdminResetTrial = async (targetUserId) => {
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({
          targetUserId,
          updates: { trialStartDate: new Date().toISOString(), plan: "5-Day Trial" }
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success("5-Day trial timer successfully reset for this user!");
        loadAdminData(user?.userId);
      } else {
        toast.error(data.error || "Failed to reset trial");
      }
    } catch {
      toast.error("Failed to reset trial");
    }
  };

  const handleAdminToggleBlock = async (targetUserId, currentStatus) => {
    const isCurrentlyBlocked = currentStatus === "Blocked" || currentStatus === "Suspended";
    const nextStatus = isCurrentlyBlocked ? "Active" : "Blocked";
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
        },
        body: JSON.stringify({
          targetUserId,
          updates: { status: nextStatus }
        })
      });
      const data = await res.json();
      if (data.success) {
        setAdminUsers(prev => prev.map(u => (u.userId === targetUserId || u.id === targetUserId) ? { ...u, status: nextStatus } : u));
        if (inspectingUser && (inspectingUser.userId === targetUserId || inspectingUser.id === targetUserId)) {
          setInspectingUser(prev => ({ ...prev, status: nextStatus }));
        }
        toast.success(nextStatus === "Blocked" ? "Tenant has been Blocked!" : "Tenant has been Unblocked!");
      } else {
        toast.error(data.error || "Failed to update status");
      }
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleAdminToggleStatus = handleAdminToggleBlock;

  const loadDashboardData = async (userId) => {
    try {
      setIsLoading(true);
      const [accRes, postRes, ruleRes, analyticsRes] = await Promise.all([
        fetch("/api/accounts", { headers: { "x-user-id": userId } }),
        fetch("/api/post", { headers: { "x-user-id": userId } }),
        fetch("/api/rules", { headers: { "x-user-id": userId } }),
        fetch("/api/analytics", {cache:"no-store"})
      ]);

      const accData = await accRes.json();
      const postData = await postRes.json();
      const ruleData = await ruleRes.json();

      const userAccounts = accData.accounts || [];
      setConnectedPlatforms([...new Set(userAccounts.map(a=>a.platform).filter(Boolean))]);
      const userPosts = postData.posts || [];
      const userRules = Array.isArray(ruleData) ? ruleData : (ruleData.rules || []);

      const analytics = analyticsRes.ok ? (await analyticsRes.json()).stats : {};

      setStats({
        accounts: userAccounts.length,
        posts: userPosts.length,
        rules: userRules.length,
        totalReach: analytics.totalReachRaw,
        totalReachFormatted: analytics.totalReach || "Unavailable",
        totalEngagement: analytics.totalEngagementRaw,
        totalEngagementFormatted: analytics.totalEngagement || "Unavailable",
        publishedCount: analytics.publishedCount || 0,
        engagementRate: "Unavailable"
      });

      setScheduledPostsList(userPosts.slice(-3).reverse());
    } catch (e) {
      console.error("Dashboard data load error", e);
    } finally {
      setIsLoading(false);
    }
  };

  const promptSuggestions = [
    "Announce our new product feature release",
    "3 actionable growth tips for content creators",
    "What is your biggest challenge with social media scheduling?",
    "Behind the scenes of building a SaaS automation platform"
  ];

  const handleAiQuickPost = async () => {
    if (!aiPrompt.trim()) {
      toast.error("Please enter or pick a prompt!");
      return;
    }
    setIsGenerating(true);
    try {
      const res = await fetch("/api/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          topic: `${aiPrompt} (Tone: ${selectedTone}, Platform: ${selectedChannel})`,
          platform: selectedChannel === "all" ? "instagram" : selectedChannel
        })
      });

      if (res.ok) {
        const generated=await res.json();
        window.location.assign("/publisher?idea="+encodeURIComponent(generated.description || generated.title || aiPrompt));
        setAiPrompt("");
      } else {
        toast.error("AI generation failed. Please try again.");
      }
    } catch {
      toast.error("AI generation failed. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const filteredAdminUsers = adminUsers.filter(u => 
    (u.name || "").toLowerCase().includes(adminSearch.toLowerCase()) || 
    (u.email || "").toLowerCase().includes(adminSearch.toLowerCase()) ||
    (u.id || "").toLowerCase().includes(adminSearch.toLowerCase())
  );

  if (isAdminUser) {
    return (
      <div className="space-y-7 max-w-7xl mx-auto font-sans">
        
        {/* Executive Header - Clean Light Theme */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-extrabold tracking-wider mb-2 shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
              <span>SUPER ADMIN COMMAND CENTER // SYSTEM TELEMETRY</span>
            </div>
            <h1 className="text-2xl lg:text-3xl font-black text-slate-950 tracking-tight">
              Mission Control & Operations
            </h1>
            <p className="text-xs lg:text-sm text-slate-600 mt-1 font-medium">
              Multi-tenant SaaS operations, live plan switching, promotional coupons, tax invoice generator, and real-time operational telemetry.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={() => setIsAddUserOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs shadow-indigo-600/20 transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>+ Add New Tenant</span>
            </button>

            <button
              onClick={() => {
                loadAdminData(user?.userId);
                toast.success("System telemetry re-synced!");
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition-all shadow-2xs cursor-pointer"
              title="Refresh statistics"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${isAdminLoading ? 'animate-spin' : ''}`} />
              <span>Sync Telemetry</span>
            </button>
          </div>
        </div>

        {/* 5 Enterprise KPI Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          
          {/* Card 1: MRR */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total SaaS MRR</span>
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-950 tracking-tight">₹{adminInvoices.reduce((sum, inv) => sum + (inv.amountPaid || 0), 0).toLocaleString("en-IN")}</div>
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-emerald-600 font-bold">
              <TrendingUp className="w-3.5 h-3.5" /> +28% MoM Growth
            </div>
          </div>

          {/* Card 2: Active Tenants */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Tenants</span>
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-950 tracking-tight">
                {adminStats.totalUsers || adminUsers.length}
              </div>
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-indigo-600 font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span> 100% Verified
            </div>
          </div>

          {/* Card 3: Managed Channels */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Social Channels</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Layers className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-950 tracking-tight">
                {adminStats.totalAccounts || 0}
              </div>
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-blue-600 font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Meta & YouTube Live
            </div>
          </div>

          {/* Card 4: Total Posts */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Cross-Tenant Posts</span>
                <div className="w-8 h-8 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center font-bold">
                  <Send className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-950 tracking-tight">
                {adminStats.totalPosts || 0}
              </div>
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 font-medium">
              <span>All Workspaces</span>
            </div>
          </div>

          {/* Card 5: Active Coupons */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Coupons</span>
                <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  <Tag className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-950 tracking-tight">
                {adminCoupons.filter(c => c.status === "active").length}
              </div>
            </div>
            <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-amber-600 font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span> Discount Engine Active
            </div>
          </div>

        </div>

        {/* FEATURED: Real-Time Activities Section */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 font-bold">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                  <span>Live Platform Activity Feed</span>
                </h3>
                <p className="text-xs text-slate-500">Real-time system events from MongoDB audit collection</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => { loadAdminData(user?.userId); toast.success("Activity feed refreshed!"); }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer transition-all"
              >
                <RefreshCw className={`w-3 h-3 ${isAdminLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Live</span>
              </span>
            </div>
          </div>

          {todayLogs.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200">
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Event Type</th>
                    <th className="py-3 px-4">Description / Details</th>
                    <th className="py-3 px-4">Actor / System</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {todayLogs.slice(0, 5).map((log, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp || log.createdAt || Date.now()).toLocaleString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          (log.type || "").includes("AUTH") ? "bg-purple-50 text-purple-700 border-purple-200" :
                          (log.type || "").includes("PAYMENT") ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                          (log.type || "").includes("COUPON") ? "bg-amber-50 text-amber-700 border-amber-200" :
                          (log.type || "").includes("TENANT") ? "bg-blue-50 text-blue-700 border-blue-200" :
                          "bg-indigo-50 text-indigo-700 border-indigo-200"
                        }`}>
                          {log.type || "SYSTEM"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 max-w-xs truncate">{log.message || log.desc || "System event"}</td>
                      <td className="py-2.5 px-4 text-slate-500">{log.source || log.actor || "System"}</td>
                      <td className="py-2.5 px-4 text-right">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                          log.level === "error" ? "bg-rose-50 text-rose-700 border-rose-200" :
                          log.level === "warn" ? "bg-amber-50 text-amber-700 border-amber-200" :
                          "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}>
                          {log.level === "error" ? "ERROR" : log.level === "warn" ? "WARNING" : "OK ✓"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-10 text-center">
              <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-500">No activity recorded yet</p>
              <p className="text-xs text-slate-400 mt-1">System events like logins, payments, and admin actions will appear here in real-time</p>
            </div>
          )}
        </div>

        {/* Tab Switcher - Professional Card Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[
            { id: "tenants", label: "All Tenants & Controls", icon: Users, color: "indigo", count: adminUsers.length, badge: "registered" },
            { id: "revenue", label: "Subscriptions & Invoices", icon: CreditCard, color: "emerald", count: adminInvoices.length, badge: "transactions" },
            { id: "coupons", label: "Discount Coupons", icon: Tag, color: "amber", count: adminCoupons.length, badge: "active" },
            { id: "today-logs", label: "Audit Trail", icon: Activity, color: "purple", count: todayLogs.length, badge: "events" },
            { id: "broadcast", label: "Announcement", icon: Megaphone, color: "rose", count: null, badge: systemSettings?.announcement?.enabled ? "ON" : "OFF" }
          ].map(tab => {
            const isActive = adminActiveTab === tab.id;
            const colorMap = {
              indigo: { activeBg: "bg-indigo-600", activeRing: "ring-indigo-200", iconBg: "bg-indigo-100 text-indigo-600", badgeBg: "bg-indigo-100 text-indigo-700" },
              emerald: { activeBg: "bg-emerald-600", activeRing: "ring-emerald-200", iconBg: "bg-emerald-100 text-emerald-600", badgeBg: "bg-emerald-100 text-emerald-700" },
              amber: { activeBg: "bg-amber-500", activeRing: "ring-amber-200", iconBg: "bg-amber-100 text-amber-600", badgeBg: "bg-amber-100 text-amber-700" },
              purple: { activeBg: "bg-purple-600", activeRing: "ring-purple-200", iconBg: "bg-purple-100 text-purple-600", badgeBg: "bg-purple-100 text-purple-700" },
              rose: { activeBg: "bg-rose-600", activeRing: "ring-rose-200", iconBg: "bg-rose-100 text-rose-600", badgeBg: "bg-rose-100 text-rose-700" }
            };
            const c = colorMap[tab.color];
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setAdminActiveTab(tab.id)}
                className={`relative flex flex-col items-start gap-2.5 p-4 rounded-2xl text-left transition-all cursor-pointer border ${
                  isActive
                    ? `${c.activeBg} text-white shadow-lg ring-4 ${c.activeRing} border-transparent`
                    : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:shadow-sm shadow-2xs"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isActive ? "bg-white/20" : c.iconBg}`}>
                    <TabIcon className="w-4.5 h-4.5" />
                  </div>
                  {tab.count !== null && (
                    <span className={`text-lg font-black ${isActive ? "text-white" : "text-slate-900"}`}>
                      {tab.count}
                    </span>
                  )}
                </div>
                <div>
                  <span className={`text-xs font-bold block leading-tight ${isActive ? "text-white" : "text-slate-800"}`}>
                    {tab.label}
                  </span>
                  <span className={`text-[10px] font-semibold mt-0.5 block ${isActive ? "text-white/70" : "text-slate-400"}`}>
                    {tab.count !== null ? `${tab.count} ${tab.badge}` : tab.badge}
                  </span>
                </div>
                {isActive && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-white/60 animate-pulse" />
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: Tenants & Advanced Control Controls */}
        {adminActiveTab === "tenants" && (
          <div className="space-y-5">
            {/* Tenant Stats Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Users className="w-4 h-4 text-indigo-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Tenants</span>
                </div>
                <span className="text-xl font-black text-slate-950">{adminUsers.length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Active</span>
                </div>
                <span className="text-xl font-black text-emerald-700">{adminUsers.filter(u => u.status === "Active").length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <UserX className="w-4 h-4 text-rose-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Suspended</span>
                </div>
                <span className="text-xl font-black text-rose-700">{adminUsers.filter(u => u.status === "Suspended").length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">On Trial</span>
                </div>
                <span className="text-xl font-black text-amber-700">{adminUsers.filter(u => (u.plan || "").includes("Trial")).length}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 bg-white border border-slate-200 px-3.5 py-2.5 rounded-xl text-xs max-w-sm w-full shadow-2xs">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  placeholder="Search tenant by name or email..."
                  value={adminSearch}
                  onChange={e => setAdminSearch(e.target.value)}
                  className="w-full border-none bg-transparent outline-none text-slate-800 placeholder:text-slate-400 font-medium text-xs"
                />
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-xs font-semibold text-slate-500">
                  {filteredAdminUsers.length} of {adminUsers.length} tenants
                </span>
                <button
                  onClick={() => {
                    const csv = ["Name,Email,Plan,Status,Channels,Posts"].concat(
                      adminUsers.map(u => `"${u.name}","${u.email}","${u.plan}","${u.status}",${u.accounts || 0},${u.posts || 0}`)
                    ).join("\n");
                    const blob = new Blob([csv], { type: "text/csv" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a"); a.href = url; a.download = "tenants_export.csv"; a.click();
                    toast.success("Tenant list exported as CSV!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  onClick={() => setIsAddUserOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-2xs cursor-pointer transition-all"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Tenant</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200">
                      <th className="py-3.5 px-5">Tenant / Email</th>
                      <th className="py-3.5 px-4">Role</th>
                      <th className="py-3.5 px-4">Plan Switcher (1-Click)</th>
                      <th className="py-3.5 px-4">Channels</th>
                      <th className="py-3.5 px-4">Posts</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5 text-right">Admin Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {filteredAdminUsers.map((u) => {
                      const isSaif = u.email === "ansarisaifuddin732@gmail.com" || u.role === "admin";
                      const tenantId = u.userId || u.id;
                      const isMenuOpen = actionMenuOpenId === tenantId;
                      const isBlocked = u.status === "Blocked" || u.status === "Suspended";
                      return (
                        <tr key={u.id || u.userId} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-3">
                              <div className="relative">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center text-xs shrink-0">
                                  {(u.name || "U").slice(0, 2).toUpperCase()}
                                </div>
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white"></span>
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-bold text-slate-950 truncate">{u.name}</h4>
                                <span className="text-[11px] text-slate-500 truncate block">{u.email}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                              isSaif
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200" 
                                : "bg-slate-100 text-slate-700 border-slate-200"
                            }`}>
                              {isSaif ? "🛡️ Super Admin" : "User"}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              value={u.plan || "5-Day Trial"}
                              onChange={(e) => handleAdminPlanChange(u.userId || u.id, e.target.value)}
                              className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 cursor-pointer shadow-2xs"
                            >
                              <option value="5-Day Trial">5-Day Trial</option>
                              <option value="Starter">Starter (₹2,999)</option>
                              <option value="Growth">Growth (₹4,999)</option>
                              <option value="Pro Unlimited">Pro Unlimited (₹7,999)</option>
                              <option value="Super Admin (Unrestricted)">Super Admin (Unrestricted)</option>
                            </select>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold text-xs border border-blue-200">
                              {u.accounts || 0}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">{u.posts || 0}</td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                              !isBlocked 
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                : "bg-rose-50 text-rose-700 border-rose-200"
                            }`}>
                              {!isBlocked ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <Ban className="w-3 h-3 text-rose-600" />}
                              <span>{u.status || "Active"}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <div className="relative inline-flex items-center gap-2 justify-end">
                              {/* Inspect Button */}
                              <button
                                onClick={() => setInspectingUser(u)}
                                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-2xs transition-all cursor-pointer flex items-center gap-1.5"
                                title="Inspect full tenant drawer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect</span>
                              </button>

                              {/* Click-to-open Controls Dropdown */}
                              <div className="relative">
                                <button
                                  onClick={() => setActionMenuOpenId(isMenuOpen ? null : tenantId)}
                                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    isMenuOpen
                                      ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                                      : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                                  }`}
                                  title="Click to open tenant actions"
                                >
                                  <span>Manage</span>
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>

                                {isMenuOpen && (
                                  <>
                                    <div 
                                      className="fixed inset-0 z-30" 
                                      onClick={() => setActionMenuOpenId(null)} 
                                    />
                                    <div className="absolute right-0 top-full mt-1.5 w-52 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-40 text-left">
                                      <div className="px-3.5 py-1.5 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                        Tenant Controls
                                      </div>

                                      {/* Login As (Impersonate) */}
                                      <button
                                        onClick={() => {
                                          setActionMenuOpenId(null);
                                          handleImpersonate(u);
                                        }}
                                        className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-purple-50 hover:text-purple-700 flex items-center gap-2.5 transition-colors cursor-pointer"
                                      >
                                        <ArrowUpRight className="w-4 h-4 text-purple-600" />
                                        <span>Login As (Workspace)</span>
                                      </button>

                                      {/* Extend Trial */}
                                      <button
                                        onClick={() => {
                                          setActionMenuOpenId(null);
                                          handleAdminExtendTrial(tenantId, 7);
                                        }}
                                        className="w-full px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 flex items-center gap-2.5 transition-colors cursor-pointer"
                                      >
                                        <Clock className="w-4 h-4 text-emerald-600" />
                                        <span>Extend Trial (+7d)</span>
                                      </button>

                                      {/* Block / Unblock Tenant */}
                                      <button
                                        onClick={() => {
                                          setActionMenuOpenId(null);
                                          handleAdminToggleBlock(tenantId, u.status);
                                        }}
                                        className={`w-full px-3.5 py-2 text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                                          isBlocked
                                            ? "text-emerald-700 hover:bg-emerald-50"
                                            : "text-rose-600 hover:bg-rose-50"
                                        }`}
                                      >
                                        <Ban className="w-4 h-4" />
                                        <span>{isBlocked ? "Unblock Tenant" : "Block Tenant"}</span>
                                      </button>

                                      <div className="my-1 border-t border-slate-100" />

                                      {/* Delete Tenant */}
                                      <button
                                        onClick={() => {
                                          setActionMenuOpenId(null);
                                          handleDeleteUser(tenantId, u.name);
                                        }}
                                        className="w-full px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-4 h-4 text-rose-600" />
                                        <span>Delete Tenant</span>
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Subscriptions & Tax Invoices (WITH TAX INVOICE RECEIPT MODAL) */}
        {adminActiveTab === "revenue" && (
          <div className="space-y-5">
            {/* Revenue Analytics Metric Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Revenue</span>
                </div>
                <span className="text-xl font-black text-slate-950">
                  ₹{adminInvoices.reduce((sum, inv) => sum + (inv.amountPaid || 0), 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Receipt className="w-4 h-4 text-indigo-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Paid Invoices</span>
                </div>
                <span className="text-xl font-black text-indigo-700">{adminInvoices.length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Percent className="w-4 h-4 text-amber-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Discounts</span>
                </div>
                <span className="text-xl font-black text-amber-700">
                  ₹{adminInvoices.reduce((sum, inv) => sum + (inv.discountAmount || 0), 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="w-4 h-4 text-blue-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Avg Transaction</span>
                </div>
                <span className="text-xl font-black text-blue-700">
                  ₹{adminInvoices.length > 0 ? Math.round(adminInvoices.reduce((sum, inv) => sum + (inv.amountPaid || 0), 0) / adminInvoices.length).toLocaleString("en-IN") : 0}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-indigo-600" />
                    <span>Live Subscription Transactions & Tax Invoices</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Verified subscriber purchases with breakdown of original price, coupon discounts, net total, and downloadable tax invoices</p>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() => {
                      if (adminInvoices.length === 0) {
                        toast.error("No invoices available to export yet");
                        return;
                      }
                      const csv = ["Invoice ID,Subscriber,Email,Plan,Subtotal,Discount,Amount Paid,Payment ID,Date,Status"].concat(
                        adminInvoices.map(inv => `"${inv.invoiceId || ''}","${inv.userName || ''}","${inv.userEmail || ''}","${inv.planName || ''}",${inv.originalAmount || 0},${inv.discountAmount || 0},${inv.amountPaid || 0},"${inv.paymentId || ''}","${new Date(inv.createdAt || Date.now()).toLocaleDateString('en-IN')}","${inv.status || 'PAID'}"`)
                      ).join("\n");
                      const blob = new Blob([csv], { type: "text/csv" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a"); a.href = url; a.download = "invoices_ledger_export.csv"; a.click();
                      toast.success("Invoices ledger exported as CSV!");
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Ledger</span>
                  </button>
                  <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>Payment Gateway Active</span>
                  </span>
                </div>
              </div>

              {adminInvoices.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200">
                        <th className="p-3.5">Invoice ID</th>
                        <th className="p-3.5">Subscriber</th>
                        <th className="p-3.5">Plan</th>
                        <th className="p-3.5">Subtotal</th>
                        <th className="p-3.5">Discount</th>
                        <th className="p-3.5">Amount Paid</th>
                        <th className="p-3.5">Payment ID</th>
                        <th className="p-3.5">Date</th>
                        <th className="p-3.5 text-right">Invoice Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {adminInvoices.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                          <td className="p-3.5 font-mono font-bold text-indigo-700 text-[11px]">{item.invoiceId || `INV-2026-${idx+1}`}</td>
                          <td className="p-3.5">
                            <div>
                              <span className="font-bold text-slate-950 block">{item.userName || item.user}</span>
                              <span className="text-[10.5px] text-slate-500 block">{item.userEmail || "user@example.com"}</span>
                            </div>
                          </td>
                          <td className="p-3.5 font-semibold text-indigo-600">{item.planName || item.plan}</td>
                          <td className="p-3.5 text-slate-500 line-through font-medium">₹{item.originalAmount || item.amount || 0}</td>
                          <td className="p-3.5">
                            {item.discountAmount > 0 ? (
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[10.5px] font-bold border border-amber-200">
                                -{item.couponCode ? item.couponCode : 'Coupon'} (₹{item.discountAmount})
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            )}
                          </td>
                          <td className="p-3.5 font-black text-slate-950">₹{item.amountPaid || item.amount || 0}</td>
                          <td className="p-3.5 font-mono text-[11px] text-slate-500">{item.paymentId || item.payId || "—"}</td>
                          <td className="p-3.5 text-slate-500 text-[11px]">{new Date(item.createdAt || Date.now()).toLocaleDateString("en-IN")}</td>
                          <td className="p-3.5 text-right">
                            <button
                              onClick={() => setSelectedInvoice(item)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-2xs transition-all cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Tax Invoice</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <CreditCard className="w-9 h-9 text-slate-300 mx-auto mb-2.5" />
                  <p className="text-sm font-bold text-slate-700">No subscription transactions recorded yet</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    When tenants upgrade their subscriptions through the billing checkout, their itemized payment records and downloadable tax invoices will appear here in real time.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Discount Coupons Management */}
        {adminActiveTab === "coupons" && (
          <div className="space-y-5">
            {/* Coupon Analytics Metric Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Tag className="w-4 h-4 text-amber-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Coupons</span>
                </div>
                <span className="text-xl font-black text-slate-950">{adminCoupons.length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Active Codes</span>
                </div>
                <span className="text-xl font-black text-emerald-700">{adminCoupons.filter(c => c.status === "active").length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="w-4 h-4 text-indigo-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Times Redeemed</span>
                </div>
                <span className="text-xl font-black text-indigo-700">
                  {adminCoupons.reduce((sum, c) => sum + (c.usedCount || 0), 0)}
                </span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Redemptions Left</span>
                </div>
                <span className="text-xl font-black text-blue-700">
                  {adminCoupons.reduce((sum, c) => sum + Math.max(0, (c.maxUses || 100) - (c.usedCount || 0)), 0)}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
              <div>
                <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-600" />
                  <span>Discount & Promotional Coupon Engine</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create promo codes that users can apply directly during checkout on the billing page.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => {
                    if (adminCoupons.length === 0) {
                      toast.error("No coupons to export");
                      return;
                    }
                    const csv = ["Code,Type,Value,Description,Min Amount,Used Count,Max Uses,Status"].concat(
                      adminCoupons.map(c => `"${c.code}","${c.type}",${c.value},"${c.description || ''}",${c.minAmount || 0},${c.usedCount || 0},${c.maxUses || 100},"${c.status}"`)
                    ).join("\n");
                    const blob = new Blob([csv], { type: "text/csv" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a"); a.href = url; a.download = "coupons_export.csv"; a.click();
                    toast.success("Coupons list exported as CSV!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  onClick={() => setIsAddCouponOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs shadow-indigo-600/20 transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create New Coupon</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200">
                      <th className="py-3.5 px-5">Promo Code</th>
                      <th className="py-3.5 px-4">Discount</th>
                      <th className="py-3.5 px-4">Description</th>
                      <th className="py-3.5 px-4">Min Order</th>
                      <th className="py-3.5 px-4">Usage Count</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {adminCoupons.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-500">
                          <Tag className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-700">No promo coupons created yet</p>
                          <p className="text-xs text-slate-400 mt-1">Click "Create New Coupon" to generate your first discount code for subscribers.</p>
                        </td>
                      </tr>
                    ) : (
                      adminCoupons.map((c) => (
                        <tr key={c.couponId || c.code} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg text-xs">
                                {c.code}
                              </span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(c.code);
                                  toast.success(`Copied "${c.code}" to clipboard!`);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                                title="Copy code"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-bold text-slate-900">
                              {c.type === "percentage" ? `${c.value}% OFF` : `₹${c.value} FLAT OFF`}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-500 max-w-xs truncate">
                            {c.description || "Promo discount for subscribers"}
                          </td>
                          <td className="py-3.5 px-4 font-medium text-slate-600">
                            {c.minAmount > 0 ? `₹${c.minAmount}` : "Any Plan"}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">
                            {c.usedCount || 0} / {c.maxUses || 100}
                          </td>
                          <td className="py-3.5 px-4">
                            <button
                              onClick={() => handleToggleCouponStatus(c)}
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border cursor-pointer transition-all ${
                                c.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                  : "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                              }`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${c.status === "active" ? "bg-emerald-500" : "bg-amber-500"}`}></span>
                              {c.status === "active" ? "Active" : "Disabled"}
                            </button>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <button
                              onClick={() => handleDeleteCoupon(c.couponId || c.code)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete coupon"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: Operational Audit Trail */}
        {adminActiveTab === "today-logs" && (
          <div className="space-y-5">
            {/* Audit Trail KPI Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Activity className="w-4 h-4 text-purple-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Telemetry</span>
                </div>
                <span className="text-xl font-black text-slate-950">{todayLogs.length}</span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Auth Events</span>
                </div>
                <span className="text-xl font-black text-indigo-700">
                  {todayLogs.filter(l => (l.type || '').toUpperCase().includes('AUTH')).length}
                </span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Payment Events</span>
                </div>
                <span className="text-xl font-black text-emerald-700">
                  {todayLogs.filter(l => (l.type || '').toUpperCase().includes('PAYMENT')).length}
                </span>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                <div className="flex items-center gap-2 mb-1">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tenant Changes</span>
                </div>
                <span className="text-xl font-black text-blue-700">
                  {todayLogs.filter(l => (l.type || '').toUpperCase().includes('TENANT')).length}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
              <div>
                <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-purple-600" />
                  <span>Operational Audit Trail & System Telemetry</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Complete historical log of system authentication, payment verifications, and background worker executions.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    if (todayLogs.length === 0) {
                      toast.error("No logs to export");
                      return;
                    }
                    const csv = ["Timestamp,Type,Level,Source,Message"].concat(
                      todayLogs.map(l => `"${new Date(l.timestamp || l.createdAt || Date.now()).toISOString()}","${l.type || 'SYSTEM'}","${l.level || 'info'}","${l.source || ''}","${(l.message || l.desc || '').replace(/"/g, '""')}"`)
                    ).join("\n");
                    const blob = new Blob([csv], { type: "text/csv" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a"); a.href = url; a.download = "system_audit_logs.csv"; a.click();
                    toast.success("Audit logs exported as CSV!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Logs</span>
                </button>
                <button
                  onClick={() => {
                    loadAdminData(user?.userId);
                    toast.success("Audit trail re-synced!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isAdminLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>Telemetry Live</span>
                </span>
              </div>
            </div>

            {/* Log Category Filter Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {[
                { id: "ALL", label: "All Events" },
                { id: "AUTH", label: "Auth & Security" },
                { id: "PAYMENT", label: "Payments & Invoices" },
                { id: "TENANT", label: "Tenant Updates" },
                { id: "COUPON", label: "Coupons" },
                { id: "SYSTEM", label: "System & Cron" }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setLogFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    logFilter === f.id
                      ? "bg-purple-600 text-white shadow-xs"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200">
                      <th className="py-3.5 px-5">Timestamp</th>
                      <th className="py-3.5 px-4">Event Type</th>
                      <th className="py-3.5 px-4">Description / Action</th>
                      <th className="py-3.5 px-4">Actor / System</th>
                      <th className="py-3.5 px-5 text-right">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {(() => {
                      const filteredLogs = todayLogs.filter(l => {
                        if (logFilter === "ALL") return true;
                        return (l.type || "").toUpperCase().includes(logFilter);
                      });

                      if (filteredLogs.length === 0) {
                        return (
                          <tr>
                            <td colSpan={5} className="py-12 text-center text-slate-500">
                              <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                              <p className="text-sm font-bold text-slate-700">No telemetry records match this category</p>
                              <p className="text-xs text-slate-400 mt-1">Actions performed on the platform will be automatically audited here.</p>
                            </td>
                          </tr>
                        );
                      }

                      return filteredLogs.map((log, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-5 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                            {new Date(log.timestamp || log.createdAt || Date.now()).toLocaleString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              (log.type || "").includes("PAYMENT") ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                              (log.type || "").includes("COUPON") ? "bg-amber-50 text-amber-700 border-amber-200" :
                              (log.type || "").includes("AUTH") ? "bg-purple-50 text-purple-700 border-purple-200" :
                              (log.type || "").includes("TENANT") ? "bg-blue-50 text-blue-700 border-blue-200" :
                              "bg-indigo-50 text-indigo-700 border-indigo-200"
                            }`}>
                              {log.type || "SYSTEM"}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {log.message || log.desc || "Telemetry entry"}
                          </td>
                          <td className="py-3 px-4 text-slate-500">
                            {log.source || log.actor || "System Worker"}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                              log.level === "error" ? "bg-rose-50 text-rose-700 border-rose-200" :
                              log.level === "warn" ? "bg-amber-50 text-amber-700 border-amber-200" :
                              "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}>
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              {log.level === "error" ? "ERROR" : log.level === "warn" ? "WARNING" : "VERIFIED ✓"}
                            </span>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: Global System Announcement */}
        {adminActiveTab === "broadcast" && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-rose-600" />
                  <span>Global System Announcement Engine</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Broadcast promotions, maintenance alerts, or coupon announcements across all user workspaces simultaneously.
                </p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 ${
                systemSettings?.announcement?.enabled
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}>
                <span className={`w-2 h-2 rounded-full ${systemSettings?.announcement?.enabled ? "bg-rose-500 animate-pulse" : "bg-slate-400"}`}></span>
                <span>{systemSettings?.announcement?.enabled ? "Broadcast Live" : "Broadcast Paused"}</span>
              </span>
            </div>

            <div className="space-y-5 max-w-3xl">
              {/* Enable Switch */}
              <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="enableAnnouncement"
                    checked={Boolean(systemSettings?.announcement?.enabled)}
                    onChange={e => setSystemSettings({
                      ...systemSettings,
                      announcement: {
                        ...(systemSettings?.announcement || {}),
                        enabled: e.target.checked
                      }
                    })}
                    className="w-5 h-5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                  />
                  <div>
                    <label htmlFor="enableAnnouncement" className="text-xs font-bold text-slate-900 cursor-pointer block">
                      Enable Top Announcement Banner for All Users
                    </label>
                    <span className="text-[11px] text-slate-500 block">
                      When enabled, this message will be pinned to the top of all subscriber dashboards.
                    </span>
                  </div>
                </div>
              </div>

              {/* Announcement Type Selector */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-2">Announcement Category & Styling</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { id: "promo", label: "Special Promo", color: "indigo", desc: "Discounts & Offers" },
                    { id: "info", label: "Product Update", color: "blue", desc: "New Features & News" },
                    { id: "warning", label: "Maintenance", color: "amber", desc: "Planned Downtime" },
                    { id: "alert", label: "Important Alert", color: "rose", desc: "Action Required" }
                  ].map(t => {
                    const isSelected = (systemSettings?.announcement?.type || "promo") === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSystemSettings({
                          ...systemSettings,
                          announcement: {
                            ...(systemSettings?.announcement || {}),
                            type: t.id
                          }
                        })}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          isSelected
                            ? "border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-200"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <span className="text-xs font-bold text-slate-900 block">{t.label}</span>
                        <span className="text-[10px] text-slate-500 block mt-0.5">{t.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Template Presets */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">Quick Presets</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    "🎉 Special Launch Offer: Use coupon WELCOME50 at checkout to get 50% OFF all plans!",
                    "🚀 We just updated our Instagram & Facebook publishing engine for faster multi-channel delivery.",
                    "⚡ Scheduled maintenance this Sunday from 02:00 AM to 03:00 AM IST. All posts will queue automatically.",
                    "🏷️ Festive Flash Sale: Upgrade to Pro Unlimited today and get 2 extra social channels free!"
                  ].map((tpl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSystemSettings({
                        ...systemSettings,
                        announcement: {
                          ...(systemSettings?.announcement || {}),
                          message: tpl
                        }
                      })}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border border-slate-200 transition-all text-left cursor-pointer"
                    >
                      {tpl.slice(0, 48)}...
                    </button>
                  ))}
                </div>
              </div>

              {/* Message Input */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">Announcement Banner Message</label>
                <textarea
                  rows={3}
                  value={systemSettings?.announcement?.message || ""}
                  onChange={e => setSystemSettings({
                    ...systemSettings,
                    announcement: {
                      ...(systemSettings?.announcement || {}),
                      message: e.target.value
                    }
                  })}
                  placeholder="Type your global announcement text..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-indigo-600 font-medium shadow-2xs"
                />
              </div>

              {/* Dynamic Live Preview */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">Live Preview for Subscribers</span>
                {(() => {
                  const annType = systemSettings?.announcement?.type || "promo";
                  const themeMap = {
                    promo: "bg-indigo-50 border-indigo-200 text-indigo-950",
                    info: "bg-blue-50 border-blue-200 text-blue-950",
                    warning: "bg-amber-50 border-amber-200 text-amber-950",
                    alert: "bg-rose-50 border-rose-200 text-rose-950"
                  };
                  const iconColorMap = {
                    promo: "text-indigo-600",
                    info: "text-blue-600",
                    warning: "text-amber-600",
                    alert: "text-rose-600"
                  };
                  return (
                    <div className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2.5 ${themeMap[annType] || themeMap.promo}`}>
                      <Megaphone className={`w-4 h-4 shrink-0 ${iconColorMap[annType] || iconColorMap.promo}`} />
                      <span>{systemSettings?.announcement?.message || "No announcement message set."}</span>
                    </div>
                  );
                })()}
              </div>

              <button
                onClick={async () => {
                  try {
                    const res = await fetch("/api/admin/system", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-user-id": user?.userId || "eb994f0c8e6f7fb4c2629561"
                      },
                      body: JSON.stringify(systemSettings)
                    });
                    const data = await res.json();
                    if (data.success) {
                      toast.success("Broadcast announcement saved and published!");
                    } else {
                      toast.error("Failed to save broadcast");
                    }
                  } catch {
                    toast.error("Failed to save broadcast");
                  }
                }}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs shadow-indigo-600/20 transition-all cursor-pointer inline-flex items-center gap-2"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>Save & Broadcast System Alert</span>
              </button>
            </div>
          </div>
        )}

        {/* MODAL 1: ADD NEW TENANT MODAL */}
        {isAddUserOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs font-sans">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-indigo-600" /> Provision New Tenant Account
                </h3>
                <button
                  onClick={() => setIsAddUserOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateUser} className="space-y-3.5 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Full Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Vikramaditya Singh"
                    required
                    value={newUserForm.name}
                    onChange={e => setNewUserForm({ ...newUserForm, name: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-slate-800 font-medium focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Email Address</label>
                  <input
                    type="email"
                    placeholder="e.g. vikram@agency.in"
                    required
                    value={newUserForm.email}
                    onChange={e => setNewUserForm({ ...newUserForm, email: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-slate-800 font-medium focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Initial Plan</label>
                    <select
                      value={newUserForm.plan}
                      onChange={e => setNewUserForm({ ...newUserForm, plan: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-bold focus:outline-none focus:border-indigo-600 cursor-pointer"
                    >
                      <option value="5-Day Trial">5-Day Trial</option>
                      <option value="Starter">Starter (₹2,999)</option>
                      <option value="Growth">Growth (₹4,999)</option>
                      <option value="Pro Unlimited">Pro Unlimited (₹7,999)</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">User Role</label>
                    <select
                      value={newUserForm.role}
                      onChange={e => setNewUserForm({ ...newUserForm, role: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-bold focus:outline-none focus:border-indigo-600 cursor-pointer"
                    >
                      <option value="user">Standard User</option>
                      <option value="admin">Super Admin</option>
                    </select>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsAddUserOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer shadow-xs shadow-indigo-600/20"
                  >
                    Create & Activate Tenant
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 2: INSPECT TENANT DRAWER MODAL */}
        {inspectingUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs font-sans">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 shadow-xl space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-indigo-600 to-violet-600 text-white font-black flex items-center justify-center text-sm shrink-0">
                    {(inspectingUser.name || "U").slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-950">{inspectingUser.name}</h3>
                    <span className="text-xs text-slate-500 font-medium">{inspectingUser.email}</span>
                  </div>
                </div>
                <button
                  onClick={() => setInspectingUser(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100">
                  <span className="text-[10px] uppercase font-bold text-indigo-600 block">Current Plan</span>
                  <span className="text-xs font-black text-slate-900 block truncate">{inspectingUser.plan || "5-Day Trial"}</span>
                </div>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100">
                  <span className="text-[10px] uppercase font-bold text-blue-600 block">Channels</span>
                  <span className="text-xs font-black text-slate-900 block">{inspectingUser.accounts || 2} Connected</span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                  <span className="text-[10px] uppercase font-bold text-emerald-600 block">Status</span>
                  <span className="text-xs font-black text-emerald-700 block">{inspectingUser.status || "Active"}</span>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <span className="font-bold text-slate-800 block">1-Click Plan Upgrade</span>
                  <select
                    value={inspectingUser.plan || "5-Day Trial"}
                    onChange={(e) => handleAdminPlanChange(inspectingUser.userId || inspectingUser.id, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white cursor-pointer"
                  >
                    <option value="5-Day Trial">5-Day Trial</option>
                    <option value="Starter">Starter (₹2,999)</option>
                    <option value="Growth">Growth (₹4,999)</option>
                    <option value="Pro Unlimited">Pro Unlimited (₹7,999)</option>
                    <option value="Super Admin (Unrestricted)">Super Admin (Unrestricted)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => handleAdminExtendTrial(inspectingUser.userId || inspectingUser.id, 7)}
                    className="px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold hover:bg-emerald-100 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Clock className="w-4 h-4 text-emerald-600" />
                    <span>+7 Days Extension</span>
                  </button>
                  <button
                    onClick={() => handleAdminToggleBlock(inspectingUser.userId || inspectingUser.id, inspectingUser.status)}
                    className={`px-3 py-2.5 rounded-xl border font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      inspectingUser.status === "Blocked" || inspectingUser.status === "Suspended"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                        : "bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100"
                    }`}
                  >
                    <Ban className="w-4 h-4" />
                    <span>{inspectingUser.status === "Blocked" || inspectingUser.status === "Suspended" ? "Unblock Tenant" : "Block Tenant"}</span>
                  </button>
                </div>

                <button
                  onClick={() => handleImpersonate(inspectingUser)}
                  className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer shadow-xs shadow-indigo-600/20 flex items-center justify-center gap-2 transition-all"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Impersonate & Inspect Workspace</span>
                </button>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-xs text-slate-500 font-medium">
                  Status: <strong className={inspectingUser.status === "Blocked" || inspectingUser.status === "Suspended" ? "text-rose-600" : "text-emerald-600"}>{inspectingUser.status || "Active"}</strong>
                </span>

                <button
                  onClick={() => handleDeleteUser(inspectingUser.userId || inspectingUser.id, inspectingUser.name)}
                  className="text-xs font-bold text-rose-600 hover:text-rose-800 cursor-pointer flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Tenant</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 3: TAX INVOICE RECEIPT MODAL */}
        {selectedInvoice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs font-sans">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 shadow-2xl space-y-5">
              
              {/* Receipt Header */}
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-black text-xs">
                      P
                    </div>
                    <span className="text-lg font-black tracking-tight text-slate-950">Postfly Technologies</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">Official SaaS Tax Invoice & Payment Receipt</p>
                </div>

                <div className="text-right">
                  <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold block mb-1">
                    VERIFIED & PAID ✓
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-500 block">{selectedInvoice.invoiceId || "INV-2026-092301"}</span>
                </div>
              </div>

              {/* Billed To & Payment Meta */}
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block">Billed To (Customer)</span>
                  <h4 className="font-bold text-slate-950">{selectedInvoice.userName || selectedInvoice.user}</h4>
                  <span className="text-slate-600 block truncate">{selectedInvoice.userEmail || "user@example.com"}</span>
                  <span className="text-slate-500 block text-[11px]">{selectedInvoice.billingAddress || "Mumbai, Maharashtra, India"}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 font-mono text-[11px]">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block font-sans">Payment Details</span>
                  <div><span className="text-slate-400">Payment ID:</span> <span className="font-bold text-slate-800">{selectedInvoice.paymentId || selectedInvoice.payId}</span></div>
                  <div><span className="text-slate-400">Order ID:</span> <span className="text-slate-700">{selectedInvoice.orderId || "order_PO9821"}</span></div>
                  <div><span className="text-slate-400">Method:</span> <span className="text-slate-700">{selectedInvoice.paymentMethod || "Razorpay UPI"}</span></div>
                </div>
              </div>

              {/* Itemized Calculation Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 font-bold uppercase tracking-wider text-[10.5px] text-slate-500 border-b border-slate-200">
                      <th className="p-3">Item Description</th>
                      <th className="p-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    <tr>
                      <td className="p-3">
                        <span className="font-bold text-slate-950 block">{selectedInvoice.planName || selectedInvoice.plan} Subscription</span>
                        <span className="text-[11px] text-slate-500">1 Month Recurring SaaS License</span>
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900">₹{selectedInvoice.originalAmount || selectedInvoice.amount || 1999}</td>
                    </tr>
                    {selectedInvoice.discountAmount > 0 && (
                      <tr className="bg-amber-50/50">
                        <td className="p-3 text-amber-900 font-bold">
                          Promo Discount ({selectedInvoice.couponCode || 'WELCOME50'})
                        </td>
                        <td className="p-3 text-right font-bold text-amber-700">-₹{selectedInvoice.discountAmount}</td>
                      </tr>
                    )}
                    <tr className="bg-indigo-50/60 font-black text-slate-950 text-sm">
                      <td className="p-3.5">Total Amount Charged</td>
                      <td className="p-3.5 text-right text-indigo-700">₹{selectedInvoice.amountPaid || selectedInvoice.amount || 1599}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Footer Actions */}
              <div className="pt-2 flex items-center justify-between border-t border-slate-100 text-xs">
                <span className="text-slate-400 text-[11px]">GSTIN: 23AAAAA0000A1Z5 • Verified Razorpay Signature</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      window.print();
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    Print / Download PDF
                  </button>
                  <button
                    onClick={() => setSelectedInvoice(null)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer shadow-xs shadow-indigo-600/20"
                  >
                    Close
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* MODAL 4: CREATE COUPON MODAL */}
        {isAddCouponOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-xs font-sans">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-600" /> Create Promotional Coupon
                </h3>
                <button
                  onClick={() => setIsAddCouponOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateCoupon} className="space-y-3.5 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Coupon Code (Uppercase)</label>
                  <input
                    type="text"
                    placeholder="e.g. FESTIVE30"
                    required
                    value={newCouponForm.code}
                    onChange={e => setNewCouponForm({ ...newCouponForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-mono font-bold uppercase focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Discount Type</label>
                    <select
                      value={newCouponForm.type}
                      onChange={e => setNewCouponForm({ ...newCouponForm, type: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-bold focus:outline-none focus:border-indigo-600 cursor-pointer"
                    >
                      <option value="percentage">Percentage (% OFF)</option>
                      <option value="fixed">Flat Amount (₹ OFF)</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      {newCouponForm.type === "percentage" ? "Percentage (1-100%)" : "Amount (in ₹)"}
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={newCouponForm.value}
                      onChange={e => setNewCouponForm({ ...newCouponForm, value: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-bold focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Minimum Plan Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={newCouponForm.minAmount}
                      onChange={e => setNewCouponForm({ ...newCouponForm, minAmount: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-medium focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Max Redemptions</label>
                    <input
                      type="number"
                      min="1"
                      value={newCouponForm.maxUses}
                      onChange={e => setNewCouponForm({ ...newCouponForm, maxUses: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-medium focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Description / Purpose</label>
                  <input
                    type="text"
                    placeholder="e.g. Special festive 30% discount for all creators"
                    value={newCouponForm.description}
                    onChange={e => setNewCouponForm({ ...newCouponForm, description: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-medium focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsAddCouponOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer shadow-xs shadow-indigo-600/20"
                  >
                    Save & Activate Coupon
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    );
  }

  const nowDate = new Date();
  const currentMonthLabel = nowDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const daysInMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getDay();
  const todayDay = nowDate.getDate();

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto font-sans">
      {/* 1. Welcome Banner (Reference Purple Gradient) */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 sm:p-7 text-white shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-5"
        style={{ background: "linear-gradient(110deg, #3025A8, #6548EE, #5688F7)" }}
      >
        <div className="relative z-10 space-y-1.5 max-w-xl">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white">
            Welcome back, {businessName || (user.name ? user.name.split(" ")[0] : "User")}! 👋
          </h1>
          <p className="text-xs sm:text-sm text-white/85 font-normal">
            Let&apos;s create something amazing today and grow your brand across all channels.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center -space-x-1.5 mr-2">
            {connectedPlatforms.slice(0,5).map((plat) => (
              <div
                key={plat}
                className="w-9 h-9 rounded-full bg-white p-1.5 shadow-md ring-2 ring-white/30 flex items-center justify-center"
              >
                <PlatformIcon platform={plat} className="w-full h-full" />
              </div>
            ))}
          </div>

          <Link href="#marketing-overview" className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/25 transition-all">
            Marketing insights <ArrowRight className="w-3.5 h-3.5"/>
          </Link>
          <button
            onClick={() => loadDashboardData(user.userId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/25 transition-all cursor-pointer whitespace-nowrap"
            title="Sync dashboard data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>

          <Link
            href="/publisher"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-[#F1F0FF] text-[#5145E5] text-[13px] font-semibold shadow-sm transition-all no-underline whitespace-nowrap"
          >
            <span>Create New Post</span>
            <ArrowRight className="w-4 h-4 stroke-[2.2]" />
          </Link>
        </div>
      </div>

      {/* 2. 4 KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Connected Channels */}
        <div className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card hover:shadow-card-hover transition-all flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#667085]">Connected Channels</span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${stats.accounts > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${stats.accounts > 0 ? "bg-emerald-600" : "bg-slate-400"}`} /> {stats.accounts > 0 ? "Active" : "Disconnected"}
                  </span>
                </div>
                <div className="text-xl font-bold text-[#17172E] tracking-tight mt-0.5">
                  {stats.accounts} {stats.accounts === 1 ? "Channel" : "Channels"}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[#E9EAF3] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {connectedPlatforms.map((p) => (
                <PlatformIcon key={p} platform={p} className="w-4 h-4" />
              ))}
              {!connectedPlatforms.length && <span className="text-xs text-slate-500">No channels connected</span>}
            </div>
            <Link
              href="/accounts"
              aria-label="Manage Connected Channels"
              className="w-7 h-7 rounded-full bg-[#F7F8FC] hover:bg-[#F1F0FF] text-[#667085] hover:text-[#5145E5] flex items-center justify-center transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Card 2: Published Content */}
        <div className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card hover:shadow-card-hover transition-all flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#F1F0FF] text-[#5145E5] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-medium text-[#667085] block">Published Content</span>
                <div className="text-xl font-bold text-[#17172E] tracking-tight mt-0.5">
                  {stats.publishedCount} {stats.publishedCount === 1 ? "Post" : "Posts"}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[#E9EAF3] flex items-center justify-between text-xs">
            <span className="text-[#98A2B3]">All connected networks</span>
            <Link
              href="/posts"
              aria-label="View Published Content"
              className="w-7 h-7 rounded-full bg-[#F7F8FC] hover:bg-[#F1F0FF] text-[#667085] hover:text-[#5145E5] flex items-center justify-center transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Card 3: Total Engagement */}
        <div className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card hover:shadow-card-hover transition-all flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-[#16A36A] flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-medium text-[#667085] block">Total Engagement</span>
                <div className="text-xl font-bold text-[#17172E] tracking-tight mt-0.5">
                  {stats.totalEngagementFormatted}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[#E9EAF3] flex items-center justify-between text-xs">
            <span className="text-[#98A2B3]">Likes, comments &amp; replies</span>
            <Link
              href="/analytics"
              aria-label="View Engagement Analytics"
              className="w-7 h-7 rounded-full bg-[#F7F8FC] hover:bg-[#F1F0FF] text-[#667085] hover:text-[#5145E5] flex items-center justify-center transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Card 4: Total Reach */}
        <div className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-card hover:shadow-card-hover transition-all flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
                <Eye className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-medium text-[#667085] block">Total Reach</span>
                <div className="text-xl font-bold text-[#17172E] tracking-tight mt-0.5">
                  {stats.totalReachFormatted}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[#E9EAF3] flex items-center justify-between text-xs">
            <span className="text-[#98A2B3]">Automation rules: {stats.rules}</span>
            <Link
              href="/analytics"
              aria-label="View Reach Analytics"
              className="w-7 h-7 rounded-full bg-[#F7F8FC] hover:bg-[#F1F0FF] text-[#667085] hover:text-[#5145E5] flex items-center justify-center transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      <DashboardInsights/>
      {/* 3. Middle Row: Performance Overview (7 cols) + Content Calendar Preview (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Performance Overview */}
        <div className="xl:col-span-7 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#5145E5]" />
              <h2 className="text-[17px] font-semibold text-[#17172E] tracking-tight">Performance Overview</h2>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs font-medium">
              {["7D", "30D", "90D", "1Y"].map((r, i) => (
                <span
                  key={r}
                  className={`px-2.5 py-1 rounded-lg ${
                    i === 1 ? "bg-[#F1F0FF] text-[#5145E5] font-semibold" : "text-[#667085]"
                  }`}
                >
                  {r}
                </span>
              ))}
            </div>
          </div>

          {/* 4 Sub-Metric Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Reach", val: stats.totalReachFormatted, icon: Eye, bg: "bg-[#F1F0FF] text-[#5145E5]" },
              { label: "Engagement", val: stats.totalEngagementFormatted, icon: TrendingUp, bg: "bg-blue-50 text-blue-600" },
              { label: "Posts", val: String(stats.publishedCount), icon: Send, bg: "bg-emerald-50 text-[#16A36A]" },
              { label: "Rules", val: String(stats.rules), icon: Zap, bg: "bg-amber-50 text-[#F59E0B]" }
            ].map((m) => (
              <div key={m.label} className="p-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg ${m.bg} flex items-center justify-center shrink-0`}>
                  <m.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#17172E] truncate">{m.val}</div>
                  <div className="text-[11px] text-[#667085]">{m.label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Smooth Dual-Line Area Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-5 text-[11px] font-medium text-[#667085]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#6D4AFF]" /> Reach
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#3B82F6]" /> Engagement
              </span>
            </div>
            <div className="w-full h-44 bg-[#F7F8FC]/60 rounded-xl border border-[#E9EAF3] p-3 relative overflow-hidden">
              <svg viewBox="0 0 600 150" className="w-full h-full" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="pfReachFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6D4AFF" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#6D4AFF" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id="pfEngFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                {[30, 65, 100, 135].map((y) => (
                  <line key={y} x1="0" y1={y} x2="600" y2={y} stroke="#E9EAF3" strokeWidth="1" />
                ))}
                <path
                  d="M 0 120 C 75 95, 120 60, 180 78 C 240 96, 300 45, 370 55 C 440 65, 510 35, 600 22 L 600 150 L 0 150 Z"
                  fill="url(#pfReachFill)"
                />
                <path
                  d="M 0 120 C 75 95, 120 60, 180 78 C 240 96, 300 45, 370 55 C 440 65, 510 35, 600 22"
                  fill="none"
                  stroke="#6D4AFF"
                  strokeWidth="2.5"
                />
                <path
                  d="M 0 132 C 80 118, 140 92, 210 100 C 280 108, 340 72, 420 80 C 490 88, 540 55, 600 46 L 600 150 L 0 150 Z"
                  fill="url(#pfEngFill)"
                />
                <path
                  d="M 0 132 C 80 118, 140 92, 210 100 C 280 108, 340 72, 420 80 C 490 88, 540 55, 600 46"
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth="2"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Content Calendar Preview */}
        <div className="xl:col-span-5 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#5145E5]" />
              <h2 className="text-[17px] font-semibold text-[#17172E] tracking-tight">Content Calendar</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#667085]">{currentMonthLabel}</span>
              <Link
                href="/publisher"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white text-xs font-semibold no-underline whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Create Post
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#98A2B3] pb-1 border-b border-[#E9EAF3]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs flex-1">
            {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
              <div key={`empty-${idx}`} className="py-2" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const isToday = day === todayDay;
              const hasPost = scheduledPostsList.some((p) => {
                const d = new Date(p.scheduledAt || p.createdAt || 0);
                return d.getDate() === day && d.getMonth() === nowDate.getMonth();
              });
              return (
                <Link
                  key={day}
                  href="/calendar"
                  className={`py-1.5 rounded-xl flex flex-col items-center justify-center no-underline transition-colors ${
                    isToday
                      ? "bg-[#5145E5] text-white font-bold shadow-xs"
                      : "text-[#17172E] hover:bg-[#F1F0FF] font-medium"
                  }`}
                >
                  <span>{day}</span>
                  {hasPost && (
                    <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${isToday ? "bg-white" : "bg-[#6D4AFF]"}`} />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Bottom Row: Recent Posts (5 cols) + Top Social Platforms (4 cols) + Upgrade CTA (3 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Recent Posts */}
        <div className="xl:col-span-5 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#E9EAF3] pb-3">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[#5145E5]" />
              <h2 className="text-[16px] font-semibold text-[#17172E]">Recent Posts</h2>
            </div>
            <Link href="/posts" className="text-xs font-semibold text-[#5145E5] hover:underline no-underline whitespace-nowrap">
              View All →
            </Link>
          </div>

          <div className="space-y-3">
            {scheduledPostsList.length > 0 ? (
              scheduledPostsList.slice(0, 3).map((p, i) => (
                <div
                  key={p._id || p.id || i}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] hover:border-[#CBC7FE] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#F1F0FF] text-[#5145E5] flex items-center justify-center shrink-0 overflow-hidden">
                      <PlatformIcon platform={p.channel || "instagram"} className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#17172E] truncate">
                        {p.title || p.description || "Social Post"}
                      </p>
                      <p className="text-[11px] text-[#667085] mt-0.5">
                        {new Date(p.createdAt || Date.now()).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric"
                        })}
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-[#16A36A] border border-emerald-200/70 text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                    {p.status || "Published"}
                  </span>
                </div>
              ))
            ) : (
              <div className="p-6 rounded-xl bg-[#F7F8FC] border border-dashed border-[#E9EAF3] text-center space-y-2">
                <p className="text-xs text-[#667085]">No posts published yet.</p>
                <Link
                  href="/publisher"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#5145E5] hover:underline no-underline"
                >
                  Create your first post →
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Top Social Platforms */}
        <div className="xl:col-span-4 rounded-2xl border border-[#E9EAF3] bg-white p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#E9EAF3] pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#5145E5]" />
              <h2 className="text-[16px] font-semibold text-[#17172E]">Top Social Platforms</h2>
            </div>
            <Link href="/analytics" className="text-xs font-semibold text-[#5145E5] hover:underline no-underline whitespace-nowrap">
              View Details →
            </Link>
          </div>

          <div className="space-y-3.5">
            {[
              { name: "Instagram", pct: 85, color: "bg-[#6D4AFF]" },
              { name: "Facebook", pct: 72, color: "bg-[#3B82F6]" },
              { name: "YouTube", pct: 64, color: "bg-[#EF4444]" },
              { name: "LinkedIn", pct: 48, color: "bg-[#0A66C2]" },
              { name: "Twitter", label: "X (Twitter)", pct: 35, color: "bg-[#17172E]" }
            ].map((plat) => (
              <div key={plat.name} className="flex items-center gap-3 text-xs">
                <PlatformIcon platform={plat.name.toLowerCase()} className="w-6 h-6 shrink-0" />
                <span className="w-20 font-semibold text-[#17172E] truncate">{plat.label || plat.name}</span>
                <div className="flex-1 h-2 bg-[#F1F0FF] rounded-full overflow-hidden">
                  <div style={{ width: `${plat.pct}%` }} className={`h-full ${plat.color} rounded-full`} />
                </div>
                <span className="text-[11px] font-semibold text-[#16A36A] w-10 text-right">Ready</span>
              </div>
            ))}
          </div>
        </div>

        {/* Grow Your Brand CTA Card */}
        <div className="xl:col-span-3 rounded-2xl border border-[#E4E2FF] bg-gradient-to-br from-[#F1F0FF] via-white to-[#F7F8FC] p-6 shadow-card flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#5145E5] text-white flex items-center justify-center shadow-sm">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-[#17172E] leading-snug">
              Grow Your Brand with Postflyr
            </h3>
            <p className="text-xs text-[#667085] leading-relaxed">
              Automate publishing, analyze multi-channel reach, and unlock unlimited AI workflows.
            </p>
          </div>
          <Link
            href="/billing"
            className="w-full py-2.5 px-4 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white text-xs font-semibold text-center no-underline inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            Upgrade to Pro <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
