"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getStoredUser, setStoredUser, getUserPlanLimits } from "@/lib/user";
import BrandLogo from "@/components/ui/BrandLogo";
import {
  LayoutDashboard,
  Link2,
  Zap,
  MessageCircle,
  MessageSquareQuote,
  BarChart3,
  FileTerminal,
  Settings,
  Layers,
  CreditCard,
  Calendar as CalendarIcon,
  Folder,
  FileCode,
  Users,
  ChevronRight,
  LogOut,
  ChevronLeft,
  ShieldCheck,
  PlusCircle,
  Activity,
  DollarSign,
  Tag,
  MapPin,
  Crown,
  Sparkles,
  Building2,
  Contact,
  X
} from "lucide-react";

export default function Sidebar({
  mobileOpen = false,
  onCloseMobile = () => {},
  collapsed: controlledCollapsed,
  onToggleCollapse
}) {
  const pathname = usePathname();
  const [user, setUser] = useState({ name: "Workspace", email: "", initials: "W", role: "user" });
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = typeof controlledCollapsed === "boolean" ? controlledCollapsed : internalCollapsed;
  const toggleCollapse = onToggleCollapse || (() => setInternalCollapsed((c) => !c));
  const [limits, setLimits] = useState({ isExpired: false, planTitle: "5-Day Trial" });

  useEffect(() => {
    const syncUser = () => {
      const u = getStoredUser();
      const initials = u.name
        ? u.name
            .trim()
            .split(/\s+/)
            .map((n) => n[0])
            .join("")
            .slice(0, 2)
            .toUpperCase()
        : "W";
      setUser({ ...u, initials });
      setLimits(getUserPlanLimits(u));
    };

    syncUser();

    const currentUser = getStoredUser();
    if (currentUser?.userId) {
      fetch("/api/billing/status", { headers: { "x-user-id": currentUser.userId } })
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.currentPlan) {
            const updated = { ...currentUser, plan: data.currentPlan, isPaid: Boolean(data.isPaid) };
            setStoredUser(updated);
            const initials = updated.name
              ? updated.name
                  .trim()
                  .split(/\s+/)
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()
              : "W";
            setUser({ ...updated, initials });
            setLimits(getUserPlanLimits(updated));
          }
        })
        .catch(() => {});
    }

    window.addEventListener("user-updated", syncUser);
    window.addEventListener("storage", syncUser);
    return () => {
      window.removeEventListener("user-updated", syncUser);
      window.removeEventListener("storage", syncUser);
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ allDevices: false })
      });
    } catch {}
    localStorage.removeItem("socialflow_user");
    localStorage.removeItem("yt_user");
    document.cookie = "postfly_uid=; path=/; max-age=0; SameSite=Lax";
    window.location.href = "/login";
  };

  const isAdminUser = Boolean(
    user.role === "admin" ||
      (user.email && user.email.toLowerCase().trim() === "ansarisaifuddin732@gmail.com")
  );

  const navGroups = [
    {
      title: "MAIN",
      items: [
        { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
        { name: "Business Profile", href: "/business-profile", icon: Building2 },
        { name: "AI Marketing Hub", href: "/ai-marketing", icon: Sparkles }
      ]
    },
    {
      title: "CONTENT STUDIO",
      items: [
        { name: "Posts", href: "/posts", icon: Layers },
        { name: "Calendar", href: "/calendar", icon: CalendarIcon },
        { name: "Create Post", href: "/publisher", icon: PlusCircle }
      ]
    },
    {
      title: "SOCIAL CHANNELS",
      items: [
        { name: "Social Channels", href: "/accounts", icon: Link2 },
        { name: "Meta Workspace", href: "/social", icon: Layers },
        { name: "Social Inbox", href: "/inbox", icon: MessageCircle },
        { name: "Comments", href: "/comments", icon: MessageSquareQuote }
      ]
    },
    {
      title: "PERFORMANCE",
      items: [
        { name: "Analytics", href: "/analytics", icon: BarChart3 },
        { name: "Google Ads", href: "/google-ads", icon: BarChart3 },
        { name: "Meta Ads", href: "/ads", icon: BarChart3 },
        { name: "Ad leads", href: "/ad-leads", icon: BarChart3 },
        { name: "Lead CRM", href: "/crm", icon: Contact },
          { name: "Lead automation", href: "/lead-automation", icon: Zap },
        { name: "Google My Business", href: "/gmb", icon: MapPin }
      ]
    },
    {
      title: "MANAGEMENT",
      items: [
        { name: "Automation Rules", href: "/rules", icon: Zap },
        { name: "Media Library", href: "/media", icon: Folder },
        { name: "Templates", href: "/templates", icon: FileCode },
        { name: "Team Members", href: "/team", icon: Users },
        { name: "Settings", href: "/settings", icon: Settings }
      ]
    }
  ];

  const adminNavGroups = [
    {
      title: "ADMIN COMMAND",
      items: [
        { name: "Overview", href: "/dashboard", icon: LayoutDashboard },
        { name: "Admin Panel", href: "/admin", icon: ShieldCheck },
        { name: "Tenants", href: "/tenants", icon: Users },
        { name: "Revenue", href: "/revenue", icon: DollarSign },
        { name: "Coupons", href: "/coupons", icon: Tag },
        { name: "Ledger", href: "/ledger", icon: CreditCard },
        { name: "Webhook Logs", href: "/webhook-logs", icon: FileTerminal }
      ]
    },
    ...navGroups.slice(1)
  ];

  const activeNav = isAdminUser ? adminNavGroups : navGroups;

  const sidebarContent = (
    <div className="workspace-sidebar flex flex-col h-full min-h-0 bg-white">
      {/* Brand Header */}
      <div
        className={`h-16 border-b border-[#E9EAF3] flex items-center justify-between shrink-0 transition-all ${
          collapsed ? "px-2 justify-center" : "px-4"
        }`}
      >
        <Link
          href="/dashboard"
          onClick={onCloseMobile}
          className={`flex no-underline overflow-hidden group flex-1 min-w-0 ${
            collapsed ? "items-center justify-center" : "items-center"
          }`}
        >
          <BrandLogo showTagline={!collapsed} collapsed={collapsed} size="md" />
        </Link>

        <button
          onClick={toggleCollapse}
          className="p-1.5 rounded-lg border border-[#E9EAF3] bg-[#F7F8FC] text-[#667085] hover:text-[#17172E] hover:bg-[#F1F0FF] transition-all hidden lg:flex cursor-pointer shrink-0 ml-1"
          title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <button
          onClick={onCloseMobile}
          className="p-1.5 rounded-lg border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] lg:hidden cursor-pointer shrink-0"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4 custom-scrollbar">
        {activeNav.map((group, idx) => (
          <div key={idx} className="space-y-0.5">
            {!collapsed && (
              <span className="workspace-nav-label text-[10.5px] font-semibold uppercase tracking-wider px-3 block mb-1.5">
                {group.title}
              </span>
            )}
            {group.items.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href));

              return (
                <Link
                  key={item.name}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={onCloseMobile}
                  title={collapsed ? item.name : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-all no-underline ${
                    isActive
                      ? "bg-[#F1F0FF] text-[#5145E5] font-semibold"
                      : "text-[#667085] hover:bg-[#F7F8FC] hover:text-[#17172E] font-medium"
                  }`}
                >
                  <item.icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      isActive ? "text-[#5145E5] stroke-[2.2]" : "text-[#667085] stroke-[1.75]"
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.name}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Upgrade Card & User Profile */}
      <div className="p-3 space-y-3 border-t border-[#E9EAF3] bg-white shrink-0">
        {!collapsed && !isAdminUser && (
          <div
            className="rounded-2xl p-3.5 text-white space-y-2.5 shadow-sm"
            style={{ background: "linear-gradient(135deg, #3025A8, #6D4AFF)" }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                <span>{limits.isExpired ? "Trial Ended" : "Upgrade to Pro"}</span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-white/70" />
            </div>
            <Link
              href="/billing"
              onClick={onCloseMobile}
              className="w-full inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-white hover:bg-[#F1F0FF] text-[#5145E5] text-xs font-semibold no-underline transition-colors"
            >
              View Plans →
            </Link>
          </div>
        )}

        <div className="space-y-1">
          <Link
            href="/profile"
            onClick={onCloseMobile}
            className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#F7F8FC] transition-colors no-underline group"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5145E5] text-white font-bold text-xs shadow-2xs">
              {user.initials}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[#17172E] leading-tight group-hover:text-[#5145E5] transition-colors">
                  {user.name}
                </p>
                <p className="truncate text-[11px] text-[#667085]">
                  {isAdminUser ? "Administrator" : limits.planTitle || "5-Day Trial"}
                </p>
              </div>
            )}
          </Link>

          {!collapsed && (
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#667085] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Logout</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:flex fixed left-0 top-0 h-screen z-40 border-r border-[#E9EAF3] bg-white flex-col transition-all duration-200 ${
          collapsed ? "w-[76px]" : "w-[260px]"
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#17172E]/40 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative w-[260px] max-w-[85vw] h-full bg-white border-r border-[#E9EAF3] shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
