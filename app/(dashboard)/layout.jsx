"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import TopNavbar from "@/components/layout/TopNavbar";
import TrialPaywallModal from "@/components/ui/TrialPaywallModal";
import { getStoredUser } from "@/lib/user";

export default function DashboardLayout({ children }) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    const user = getStoredUser();
    if (!user?.userId) {
      router.replace("/login");
      return;
    }
    document.cookie = `postfly_uid=${encodeURIComponent(user.userId)}; path=/; max-age=2592000; SameSite=Lax`;
    setAuthorized(true);
  }, [router]);

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center text-[#667085] text-sm font-medium">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] font-sans antialiased">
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
        <main className="flex-1 p-4 sm:p-6 lg:p-7 w-full">
          {children}
        </main>
      </div>
      <TrialPaywallModal />
    </div>
  );
}
