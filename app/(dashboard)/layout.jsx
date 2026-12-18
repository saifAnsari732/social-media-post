"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import TopNavbar from "@/components/layout/TopNavbar";
import TrialPaywallModal from "@/components/ui/TrialPaywallModal";
import { clearStoredUser, setStoredUser, syncUserBillingStatus } from "@/lib/user";

export default function DashboardLayout({ children }) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (authorized) void syncUserBillingStatus();
  }, [authorized]);

  useEffect(() => {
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
                setStoredUser({
                  userId: retryData.user.userId,
                  name: retryData.user.name,
                  email: retryData.user.email,
                  role: retryData.role,
                  plan: retryData.user.plan,
                  isPaid: retryData.user.isPaid,
                  organizationId: retryData.organization?.organizationId || null,
                  createdAt: retryData.user.createdAt,
                  trialStartDate: retryData.user.trialStartDate
                });
                setAuthorized(true);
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
          // Cache ONLY non-secret UI display metadata (auth is strictly enforced via HttpOnly cookies)
          setStoredUser({
            userId: data.user.userId,
            name: data.user.name,
            email: data.user.email,
            role: data.role,
            plan: data.user.plan,
            isPaid: data.user.isPaid,
            organizationId: data.organization?.organizationId || null,
            createdAt: data.user.createdAt,
            trialStartDate: data.user.trialStartDate
          });
          setAuthorized(true);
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
  }, [router]);

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center text-[#667085] text-sm font-medium">
        Verifying secure workspace session...
      </div>
    );
  }

  return (
    <div className="workspace-shell min-h-screen text-[#18233B] font-sans antialiased">
      <Sidebar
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
        <TopNavbar onOpenMobileSidebar={() => setMobileSidebarOpen(true)} />
        <main className="workspace-main flex-1 p-4 sm:p-6 lg:p-7 w-full">
          {children}
        </main>
      </div>
      <TrialPaywallModal />
    </div>
  );
}
