"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import WorkspaceBreadcrumbs from "@/components/layout/WorkspaceBreadcrumbs";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
import Sidebar from "@/components/layout/Sidebar";
import TopNavbar from "@/components/layout/TopNavbar";
import TrialPaywallModal from "@/components/ui/TrialPaywallModal";
import { WorkspacePageSkeleton } from "@/components/ui/Skeletons";
import { clearStoredUser, setStoredUser, syncUserBillingStatus } from "@/lib/user";

const WorkspaceUserContext = createContext(null);

export function useWorkspaceUser() {
  return useContext(WorkspaceUserContext);
}

export default function DashboardShell({ initialUser = null, children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [sessionUser, setSessionUser] = useState(initialUser);
  const [authorized, setAuthorized] = useState(Boolean(initialUser?.userId));
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (initialUser?.userId) {
      setStoredUser(initialUser);
      setSessionUser(initialUser);
      setAuthorized(true);
      return;
    }

    let active = true;
    async function verifySession() {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          // Try rotating refresh token automatically if access token expired
          const refRes = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" });
          if (refRes.ok) {
            const retryRes = await fetch("/api/auth/me", { credentials: "include" });
            if (retryRes.ok) {
              const retryData = await retryRes.json();
              if (active && retryData?.user?.userId && !retryData.mfaRequired) {
                const profile = {
                  userId: retryData.user.userId,
                  name: retryData.user.name,
                  email: retryData.user.email,
                  role: retryData.role,
                  plan: retryData.user.plan,
                  isPaid: retryData.user.isPaid,
                  planExpiresAt: retryData.user.planExpiresAt,
                  organizationId: retryData.organization?.organizationId || null,
                  createdAt: retryData.user.createdAt,
                  trialStartDate: retryData.user.trialStartDate,
                  workspaceBilling: retryData.workspaceBilling
                };
                setStoredUser(profile);
                setSessionUser(profile);
                setAuthorized(true);
                void syncUserBillingStatus(profile.userId);
                return;
              }
            }
          }
          clearStoredUser();
          if (active) router.replace("/login");
          return;
        }

        const data = await res.json();
        if (data.mfaRequired) {
          if (active) router.replace("/login?mfa=1");
          return;
        }

        if (active && data?.user?.userId) {
          const profile = {
            userId: data.user.userId,
            name: data.user.name,
            email: data.user.email,
            role: data.role,
            plan: data.user.plan,
            isPaid: data.user.isPaid,
            planExpiresAt: data.user.planExpiresAt,
            organizationId: data.organization?.organizationId || null,
            createdAt: data.user.createdAt,
            trialStartDate: data.user.trialStartDate,
            workspaceBilling: data.workspaceBilling
          };
          setStoredUser(profile);
          setSessionUser(profile);
          setAuthorized(true);
          void syncUserBillingStatus(profile.userId);
        } else if (active) {
          clearStoredUser();
          router.replace("/login");
        }
      } catch {
        if (active) router.replace("/login");
      }
    }

    verifySession();
    return () => {
      active = false;
    };
  }, [initialUser, router]);

  const admin = ["admin", "super_admin", "super admin", "platform_security_admin", "support_admin", "billing_admin"].includes(String(sessionUser?.role || "").toLowerCase());
  const access = workspaceAccess(sessionUser?.workspaceBilling || sessionUser, Date.now(), admin);
  const accountPage = ["/billing", "/profile"].some(p => pathname === p || pathname.startsWith(p + "/"));
  const locked = authorized && !access.allowed && !accountPage;
  useEffect(() => {
    if (!authorized) return;
    if (locked) { router.replace("/billing?reason=expired"); return; }
    if (!access.expiresAt || admin) return;
    const remaining = Date.parse(access.expiresAt) - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => window.location.reload(), Math.min(remaining + 100, 2147483647));
    return () => clearTimeout(timer);
  }, [authorized, locked, router, access.expiresAt, admin]);

  if (!authorized || locked) {
    return (
      <div className="workspace-shell min-h-screen flex" aria-busy="true">
        {/* Sidebar Skeleton */}
        <aside className="hidden lg:flex fixed left-0 top-0 h-screen w-[260px] border-r border-[#E9EAF3] bg-white p-4 flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center gap-2.5 px-1">
              <div className="h-9 w-9 rounded-xl pf-shimmer shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="h-4 w-24 rounded-md pf-shimmer" />
                <div className="h-2.5 w-32 rounded-md pf-shimmer" />
              </div>
            </div>
            <div className="space-y-2.5 pt-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="h-9 rounded-xl pf-shimmer" />
              ))}
            </div>
          </div>
          <div className="h-20 rounded-2xl pf-shimmer" />
        </aside>

        {/* Main Shell Skeleton */}
        <div className="lg:pl-[260px] flex-1 flex flex-col min-w-0">
          <div className="h-16 border-b border-[#DCE4F0] bg-white/95 px-6 flex items-center justify-between">
            <div className="h-4 w-40 rounded-md pf-shimmer" />
            <div className="flex items-center gap-3">
              <div className="h-9 w-36 rounded-xl pf-shimmer hidden sm:block" />
              <div className="h-9 w-28 rounded-xl pf-shimmer" />
              <div className="h-9 w-9 rounded-full pf-shimmer" />
            </div>
          </div>
          <div className="workspace-main flex-1 p-4 sm:p-6 lg:p-7 w-full">
            <WorkspacePageSkeleton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <WorkspaceUserContext.Provider value={sessionUser}>
      <div className="workspace-shell min-h-screen text-[#18233B] font-sans antialiased">
        <Sidebar
          initialUser={sessionUser}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        />
        <div
          className={`${
            sidebarCollapsed ? "lg:pl-[76px]" : "lg:pl-[260px]"
          } flex min-h-screen flex-col transition-[padding] duration-200`}
        >
          <TopNavbar
            initialUser={sessionUser}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          />
          <main className="workspace-main flex-1 p-4 sm:p-6 lg:p-7 w-full">
            <WorkspaceBreadcrumbs/>
            {children}
          </main>
        </div>
        <TrialPaywallModal />
      </div>
    </WorkspaceUserContext.Provider>
  );
}
