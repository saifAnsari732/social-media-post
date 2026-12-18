"use client";

import { useState, useEffect } from "react";
import { Bell, Search, Plus, Menu, Clock, AlertTriangle, ArrowRight, X, Sun, Moon, ChevronDown } from "lucide-react";
import Link from "next/link";
const workspacePages = [
  ["Dashboard","/dashboard"],["Business Profile","/business-profile"],["AI Marketing Hub","/ai-marketing"],
  ["Create Post","/publisher"],["Posts","/posts"],["Calendar","/calendar"],["Social Channels","/accounts"],
  ["Meta Workspace","/social"],["Social Inbox","/inbox"],["Comments","/comments"],["Analytics","/analytics"],
  ["Google Ads","/google-ads"],["Meta Ads","/ads"],["Ad leads","/ad-leads"],["Lead CRM","/crm"],
  ["Lead automation","/lead-automation"],["Google Business","/gmb"],["Automation Rules","/rules"],
  ["Media Library","/media"],["Templates","/templates"],["Team Members","/team"],["Settings","/settings"]
];
function WorkspaceNotifications({ pathname }) {
  const [items,setItems]=useState([]);
  const [open,setOpen]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    fetch("/api/lead-automation",{cache:"no-store"}).then(async r=>{
      if(!r.ok) throw new Error("Notifications unavailable.");
      const data=await r.json();
      if(active) {setItems(data.notifications || []); setError("");}
    }).catch(()=>{if(active) setError("Notifications unavailable.");});
    setOpen(false);
    return ()=>{active=false;};
  },[pathname]);
  async function markRead(id) {
    try {
      const r=await fetch("/api/lead-automation",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({readId:id})});
      if(!r.ok) throw new Error();
      setItems(prev=>prev.map(item=>item._id===id?{...item,readAt:new Date().toISOString()}:item));
    } catch {setError("Could not mark notification as read.");}
  }
  const unread=items.filter(item=>!item.readAt).length;
  return <div className="relative">
    <button type="button" aria-label="Workspace notifications" aria-expanded={open} onClick={()=>setOpen(!open)}
      className="workspace-avatar relative flex h-10 w-10 items-center justify-center">
      <Bell className="h-4 w-4"/>{unread>0 && <span className="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{unread}</span>}
    </button>
    {open && <div className="workspace-search-results absolute right-0 mt-2 w-72 space-y-2 p-3">
      <p className="font-semibold text-slate-900">Notifications</p>
      {error && <p role="status" className="text-sm text-rose-700">{error}</p>}
      {!items.length && !error && <p className="text-sm text-slate-500">No notifications yet.</p>}
      {items.slice(0,10).map(item=><div key={item._id} className="rounded-lg bg-slate-50 p-2 text-sm">
        <Link href="/crm" className="font-medium text-indigo-700">Lead update</Link>
        {!item.readAt && <button onClick={()=>markRead(item._id)} className="ml-2 text-xs text-slate-600 underline">Mark read</button>}
      </div>)}
    </div>}
  </div>;
}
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
    <div className={`workspace-trial w-full text-white px-4 lg:px-6 py-2 flex items-center justify-between gap-3 text-xs font-medium ${timeLeft.isExpired ? "workspace-trial-expired" : ""}`}>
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
          className="px-3 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-800 font-semibold text-[11px] transition-colors no-underline inline-flex items-center gap-1 whitespace-nowrap shadow-xs"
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
    <div className="workspace-topbar w-full sticky top-0 z-30">
      {isTrialUser && <TrialCountdownPill user={user} />}

      <header className="workspace-desktop-header hidden lg:flex h-16 items-center justify-between gap-4 px-7">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-slate-500">Workspace</span>
          <span aria-hidden="true" className="text-slate-400">/</span>
          <span className="font-semibold text-slate-800">{workspacePages.find(([,href])=>pathname===href || pathname.startsWith(href+"/"))?.[0] || "Workspace"}</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <label className="workspace-search flex items-center gap-2 px-3 py-2">
              <Search className="h-4 w-4 text-indigo-500"/>
              <input aria-label="Find a workspace page" placeholder="Find a page…" value={searchQuery}
                onChange={e=>setSearchQuery(e.target.value)} onKeyDown={e=>{
                  if(e.key==="Escape") setSearchQuery("");
                  if(e.key==="Enter") {
                    const match=workspacePages.find(([name])=>name.toLowerCase().includes(searchQuery.trim().toLowerCase()));
                    if(match && searchQuery.trim()) { router.push(match[1]); setSearchQuery(""); }
                  }
                }} className="w-36 bg-transparent text-sm outline-none"/>
            </label>
            {searchQuery.trim() && <div className="workspace-search-results absolute right-0 mt-2 w-56 p-2">
              {workspacePages.filter(([name])=>name.toLowerCase().includes(searchQuery.trim().toLowerCase())).map(([name,href])=>
                <Link key={href} href={href} onClick={()=>setSearchQuery("")} className="block rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-indigo-50 hover:text-indigo-700">{name}</Link>)}
              {!workspacePages.some(([name])=>name.toLowerCase().includes(searchQuery.trim().toLowerCase())) && <p className="px-3 py-2 text-sm text-slate-500">No matching pages</p>}
            </div>}
          </div>
          <Link href="/publisher" className="workspace-create flex items-center gap-2 px-4 py-2.5 text-sm font-semibold">
            <Plus className="h-4 w-4"/> Create post
          </Link>
          <WorkspaceNotifications pathname={pathname}/>
          <Link href="/profile" aria-label="Open profile" className="workspace-avatar flex h-10 w-10 items-center justify-center text-sm font-bold">{userInitials}</Link>
        </div>
      </header>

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
