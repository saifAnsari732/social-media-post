"use client";

import { useState, useEffect } from "react";
import { Bell, Search, Plus, Menu, Clock, AlertTriangle, ArrowRight, X, Sun, Moon, ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getStoredUser, setStoredUser, getUserPlanLimits } from "@/lib/user";

function TrialCountdownPill({ user }) {
  const [timeLeft, setTimeLeft] = useState({ days: 5, hours: 0, minutes: 0, seconds: 0, isExpired: false });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const calculateTime = () => {
      const startDateStr = user?.trialStartDate || user?.createdAt || new Date().toISOString();
      const start = new Date(startDateStr).getTime();
      const expiresAt = start + 5 * 24 * 60 * 60 * 1000;
      const diff = expiresAt - Date.now();
      if (isNaN(diff) || diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true });
      } else {
        setTimeLeft({
          days: Math.floor(diff / (1000 * 60 * 60 * 24)),
          hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
          minutes: Math.floor((diff / (1000 * 60)) % 60),
          seconds: Math.floor((diff / 1000) % 60),
          isExpired: false
        });
      }
    };
    calculateTime();
    const interval = setInterval(calculateTime, 1000);
    return () => clearInterval(interval);
  }, [user]);

  if (dismissed) return null;

  return (
    <div className="w-full bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EF4444] text-white px-4 lg:px-6 py-2 flex items-center justify-between gap-3 text-xs font-medium">
      <div className="flex items-center gap-2.5 min-w-0">
        {timeLeft.isExpired ? (
          <AlertTriangle className="w-3.5 h-3.5 text-yellow-200 shrink-0" />
        ) : (
          <Clock className="w-3.5 h-3.5 text-yellow-200 shrink-0" />
        )}
        <span className="px-2 py-0.5 rounded bg-white/20 text-white font-bold text-[10px] uppercase tracking-wider whitespace-nowrap shrink-0">
          {timeLeft.isExpired ? "Trial Ended" : "5-Day Free Trial"}
        </span>
        <span className="truncate text-white/95 hidden sm:inline">
          {timeLeft.isExpired
            ? "Your free trial has completed. Upgrade to unlock all publishing tools."
            : `${timeLeft.days}d ${String(timeLeft.hours).padStart(2, "0")}h ${String(timeLeft.minutes).padStart(2, "0")}m remaining`}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/billing"
          className="px-3 py-1 rounded-lg bg-white hover:bg-rose-50 text-[#DC2626] font-semibold text-[11px] transition-colors no-underline inline-flex items-center gap-1 whitespace-nowrap shadow-xs"
        >
          Upgrade Plan <ArrowRight className="w-3 h-3" />
        </Link>
        <button
          onClick={() => setDismissed(true)}
          className="text-white/70 hover:text-white p-1 cursor-pointer"
          aria-label="Dismiss trial notice"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function TopNavbar({ onOpenMobileSidebar = () => {} }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState({ name: "Workspace", email: "", role: "user" });
  const [planLimits, setPlanLimits] = useState({ isPaid: false, isExpired: false });
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const syncUser = () => {
      const activeUser = getStoredUser();
      setUser(activeUser);
      setPlanLimits(getUserPlanLimits(activeUser));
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
            setUser(updated);
            setPlanLimits(getUserPlanLimits(updated));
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
  }, [pathname]);

  const isAdminUser = Boolean(
    user.role === "admin" ||
      (user.email && user.email.toLowerCase().trim() === "ansarisaifuddin732@gmail.com")
  );

  const userInitials = user.name
    ? user.name
        .trim()
        .split(/\s+/)
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "W";

  const isTrialUser = !isAdminUser && !planLimits.isPaid;

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/posts?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  return (
    <div className="w-full sticky top-0 z-30">
      {isTrialUser && <TrialCountdownPill user={user} />}

      {/* Mobile-only drawer toggle bar */}
      <header className="lg:hidden flex h-14 items-center justify-between gap-4 border-b border-[#E9EAF3] bg-white/95 px-4 backdrop-blur-md font-sans">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="p-2 rounded-xl border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] hover:bg-[#F7F8FC] cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="w-4 h-4" />
        </button>
        <span className="text-sm font-bold text-[#17172E]">Postflyr</span>
        <div className="w-8" />
      </header>
    </div>
  );
}
