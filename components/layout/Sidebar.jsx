"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getCsrfToken, getStoredUser, getUserPlanLimits } from "@/lib/user";
import BrandLogo from "@/components/ui/BrandLogo";
import {
  LayoutGrid,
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
  FolderOpen,
  LayoutTemplate,
  Users,
  LogOut,
  ShieldCheck,
  PlusCircle,
  DollarSign,
  Tag,
  MapPin,
  Sparkles,
  Building2,
  Contact,
  Megaphone,
  TrendingUp,
  Target,
  Workflow,
  Share2,
  User as UserIcon,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronsUpDown,
  X
} from "lucide-react";

function toInitials(name = "") {
  return name
    ? name
        .trim()
        .split(/\s+/)
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "P";
}

export default function Sidebar({
  initialUser = null,
  mobileOpen = false,
  onCloseMobile = () => {},
  collapsed: controlledCollapsed,
  onToggleCollapse
}) {
  const pathname = usePathname();
  const [user, setUser] = useState(() =>
    initialUser?.name
      ? { ...initialUser, initials: toInitials(initialUser.name) }
      : { name: "Workspace", email: "", initials: "P", role: "user" }
  );
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = typeof controlledCollapsed === "boolean" ? controlledCollapsed : internalCollapsed;
  const toggleCollapse = onToggleCollapse || (() => setInternalCollapsed((c) => !c));
  const [limits, setLimits] = useState(() =>
    initialUser ? getUserPlanLimits(initialUser) : { isExpired: false, planTitle: "5-Day Trial" }
  );
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef(null);

  useEffect(() => {
    const syncUser = () => {
      const u = getStoredUser();
      const source = u?.userId ? u : initialUser;
      if (!source) return;
      setUser({ ...source, initials: toInitials(source.name) });
      setLimits(getUserPlanLimits(source));
    };

    syncUser();

    window.addEventListener("user-updated", syncUser);
    window.addEventListener("storage", syncUser);
    return () => {
      window.removeEventListener("user-updated", syncUser);
      window.removeEventListener("storage", syncUser);
    };
  }, [initialUser]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen]);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken()
        },
        credentials: "include",
        body: JSON.stringify({ allDevices: false })
      });
    } catch {}
    localStorage.removeItem("socialflow_user");
    localStorage.removeItem("yt_user");
    document.cookie = "postfly_uid=; path=/; max-age=0; SameSite=Lax";
    window.location.href = "/login";
  };

  const isAdminUser = ["admin", "super_admin", "super admin", "platform_security_admin", "support_admin", "billing_admin"].includes(String(user.role || "").toLowerCase());

  const mainNavItems = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutGrid },
    { name: "Posts", href: "/posts", icon: Layers },
    { name: "Calendar", href: "/calendar", icon: CalendarIcon },
    { name: "Create Post", href: "/publisher", icon: PlusCircle },
    { name: "Social Channels", href: "/accounts", icon: Link2 },
    { name: "Social Inbox", href: "/inbox", icon: MessageCircle },
    { name: "Comments", href: "/comments", icon: MessageSquareQuote },
    { name: "Analytics", href: "/analytics", icon: BarChart3 },
    { name: "Automations", href: "/rules", icon: Zap },
    { name: "AI Marketing", href: "/ai-marketing", icon: Sparkles, badge: "AI" },
    { name: "Meta Ads", href: "/ads", icon: Megaphone },
    { name: "Google Ads", href: "/google-ads", icon: TrendingUp },
    { name: "Ad Leads", href: "/ad-leads", icon: Target },
    { name: "Lead CRM", href: "/crm", icon: Contact },
    { name: "Lead Automation", href: "/lead-automation", icon: Workflow },
    { name: "Google Business", href: "/gmb", icon: MapPin },
    { name: "Business Profile", href: "/business-profile", icon: Building2 },
    { name: "Meta Workspace", href: "/social", icon: Share2 },
    { name: "Media Library", href: "/media", icon: FolderOpen },
    { name: "Templates", href: "/templates", icon: LayoutTemplate },
    { name: "Team Members", href: "/team", icon: Users },
    { name: "Billing & Plans", href: "/billing", icon: CreditCard },
    { name: "Settings", href: "/settings", icon: Settings }
  ];

  const adminOnlyItems = [
    { name: "Admin Panel", href: "/admin", icon: ShieldCheck },
    { name: "Tenants", href: "/tenants", icon: Users },
    { name: "Revenue", href: "/revenue", icon: DollarSign },
    { name: "Coupons", href: "/super-admin?tab=coupons", icon: Tag },
    { name: "Ledger", href: "/ledger", icon: CreditCard },
    { name: "Webhook Logs", href: "/webhook-logs", icon: FileTerminal }
  ];

  const groups = [
    ["Workspace", mainNavItems.slice(0, 1)],
    ["Publishing", mainNavItems.filter(i => ["/posts", "/calendar", "/publisher", "/accounts", "/media", "/templates"].includes(i.href))],
    ["Engagement", mainNavItems.filter(i => ["/inbox", "/comments", "/rules", "/social"].includes(i.href))],
    ["Marketing", mainNavItems.filter(i => ["/analytics", "/ai-marketing", "/ads", "/google-ads", "/ad-leads", "/crm", "/lead-automation", "/gmb", "/business-profile"].includes(i.href))],
    ["Administration", [...(isAdminUser ? adminOnlyItems : []), ...mainNavItems.filter(i => ["/team", "/billing", "/settings"].includes(i.href))]]
  ];
  const navItems = groups.flatMap(([group, items]) => items.map((item, index) => ({ ...item, group, first: index === 0 })));

  const closeAll = () => {
    setProfileMenuOpen(false);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="workspace-sidebar flex flex-col h-full min-h-0 bg-white">
      {/* Clean Brand Header */}
      <div
        className={`h-16 border-b border-[#E9EAF3] flex items-center justify-between shrink-0 transition-all ${
          collapsed ? "px-2 justify-center" : "px-4"
        }`}
      >
        <Link
          href="/dashboard"
          onClick={closeAll}
          className={`flex no-underline overflow-hidden group flex-1 min-w-0 ${
            collapsed ? "items-center justify-center" : "items-center"
          }`}
        >
          <BrandLogo showTagline={!collapsed} collapsed={collapsed} size="md" />
        </Link>

        <button
          type="button"
          onClick={toggleCollapse}
          className="w-8 h-8 rounded-lg border border-[#E9EAF3] bg-white text-[#667085] hover:text-[#17172E] hover:bg-[#F7F8FC] transition-all hidden lg:flex items-center justify-center cursor-pointer shrink-0 ml-1.5"
          title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={closeAll}
          className="w-8 h-8 rounded-lg border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] flex items-center justify-center lg:hidden cursor-pointer shrink-0"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Crisp Pill Navigation */}
      <nav aria-label="Workspace Navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5 custom-scrollbar">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== "/dashboard" && pathname.startsWith(item.href));

          return (
            <div key={item.name}>
            {item.first && !collapsed && <p className="workspace-nav-label px-3 pb-1 pt-4 text-[10px] font-bold uppercase">{item.group}</p>}
            <Link
              href={item.href}
              prefetch={false}
              aria-current={isActive ? "page" : undefined}
              onClick={closeAll}
              title={collapsed ? item.name : undefined}
              className={`group flex items-center ${
                collapsed ? "justify-center w-11 h-10 mx-auto px-0" : "justify-between px-3.5 py-2"
              } rounded-full text-[13.5px] leading-5 transition-all no-underline ${
                isActive
                  ? "bg-[#1D4ED8] text-white font-semibold shadow-xs"
                  : "text-[#475467] hover:bg-[#F7F8FC] hover:text-[#17172E] font-medium"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <item.icon
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    isActive
                      ? "text-white stroke-[2]"
                      : "text-[#667085] group-hover:text-[#17172E] stroke-[1.75]"
                  }`}
                />
                {!collapsed && <span className="truncate">{item.name}</span>}
              </span>
              {!collapsed && item.badge && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide shrink-0 ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-amber-50 text-amber-600 border border-amber-200"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
            </div>
          );
        })}
      </nav>

      {/* Bottom User Profile Trigger + Popover Menu */}
      <div ref={profileRef} className="relative p-3 border-t border-[#E9EAF3] bg-white shrink-0">
        {profileMenuOpen && (
          <div
            role="menu"
            aria-label="Account menu"
            className={`absolute bottom-full mb-2 rounded-2xl bg-white border border-[#E9EAF3] shadow-xl shadow-slate-900/10 py-1.5 z-50 ${
              collapsed ? "left-2 w-56" : "left-3 right-3"
            }`}
          >
            <Link
              href="/profile"
              role="menuitem"
              onClick={closeAll}
              className="flex items-center gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#17172E] hover:bg-[#F7F8FC] hover:text-[#1D4ED8] transition-colors no-underline"
            >
              <UserIcon className="w-4 h-4 text-[#475467] shrink-0" />
              <span>Profile</span>
            </Link>

            <Link
              href="/settings"
              role="menuitem"
              onClick={closeAll}
              className="flex items-center gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#17172E] hover:bg-[#F7F8FC] hover:text-[#1D4ED8] transition-colors no-underline"
            >
              <Settings className="w-4 h-4 text-[#475467] shrink-0" />
              <span>Settings</span>
            </Link>

            <Link
              href="/billing"
              role="menuitem"
              onClick={closeAll}
              className="flex items-center gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#17172E] hover:bg-[#F7F8FC] hover:text-[#1D4ED8] transition-colors no-underline"
            >
              <CreditCard className="w-4 h-4 text-[#475467] shrink-0" />
              <span>Billing &amp; Plans</span>
            </Link>

            <div className="my-1 border-t border-[#F1F2F8]" />

            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#17172E] hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer text-left"
            >
              <LogOut className="w-4 h-4 text-[#475467] shrink-0" />
              <span>Sign out</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfileMenuOpen((open) => !open)}
          aria-expanded={profileMenuOpen}
          aria-haspopup="menu"
          title={collapsed ? `${user.name} (${user.email || limits.planTitle})` : undefined}
          className={`w-full flex items-center ${
            collapsed ? "justify-center p-1.5" : "gap-3 px-3 py-2.5"
          } rounded-2xl bg-[#F7F8FC] hover:bg-[#EFF6FF]/80 border border-[#E9EAF3] transition-all cursor-pointer text-left`}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DBEAFE] text-[#1D4ED8] font-bold text-sm">
            {user.initials}
          </div>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[#17172E] leading-tight">
                  {user.name}
                </p>
                <p className="truncate text-[11px] text-[#667085] mt-0.5">
                  {user.email || (isAdminUser ? "Administrator" : limits.planTitle || "5-Day Trial")}
                </p>
              </div>
              <ChevronsUpDown className="w-4 h-4 text-[#98A2B3] shrink-0" />
            </>
          )}
        </button>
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

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
            onClick={closeAll}
          />
          <aside className="fixed left-0 top-0 h-full w-[260px] bg-white border-r border-[#E9EAF3] shadow-2xl flex flex-col z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
