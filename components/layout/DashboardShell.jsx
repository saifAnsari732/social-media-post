"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import TopNavbar from "@/components/layout/TopNavbar";
import TrialPaywallModal from "@/components/ui/TrialPaywallModal";
import { clearStoredUser, setStoredUser, syncUserBillingStatus } from "@/lib/user";

const WorkspaceUserContext = createContext(null);

export function useWorkspaceUser() {
  return useContext(WorkspaceUserContext);
}

export default function DashboardShell({ initialUser = null, children }) {
  const router = useRouter();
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
                  organizationId: retryData.organization?.organizationId || null,
                  createdAt: retryData.user.createdAt,
                  trialStartDate: retryData.user.trialStartDate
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
            organizationId: data.organization?.organizationId || null,
            createdAt: data.user.createdAt,
            trialStartDate: data.user.trialStartDate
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

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center text-[#667085] text-sm font-medium">
        Verifying secure workspace session...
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
            {children}
          </main>
        </div>
        <TrialPaywallModal />
      </div>
    </WorkspaceUserContext.Provider>
  );
}
