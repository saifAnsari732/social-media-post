"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  MessageSquareQuote,
  Plus,
  Play,
  Pause,
  Trash2,
  CheckCircle2,
  MessageCircle,
  Zap,
  RefreshCw,
  Search,
  Send,
  Heart,
  EyeOff,
  Eye,
  X
} from "lucide-react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { ListSkeleton } from "@/components/ui/Skeletons";
import { checkPlanAccess, getStoredUser } from "@/lib/user";

export default function CommentsPage() {
  const [viewTab, setViewTab] = useState("feed"); // feed | rules
  const [comments, setComments] = useState([]);
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [user, setUser] = useState(null);
  const [connectedChannelsCount, setConnectedChannelsCount] = useState(0);
  const [syncWarnings, setSyncWarnings] = useState([]);

  // Feed filters
  const [platformFilter, setPlatformFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Inline reply state
  const [replyDrafts, setReplyDrafts] = useState({});
  const [replyingId, setReplyingId] = useState(null);

  // Private DM modal state
  const [dmTarget, setDmTarget] = useState(null);
  const [dmText, setDmText] = useState("");
  const [sendingDm, setSendingDm] = useState(false);

  // Simulate incoming comment modal (tests real Comment & Comment+DM rules)
  const [simOpen, setSimOpen] = useState(false);
  const [simPlatform, setSimPlatform] = useState("instagram");
  const [simAuthor, setSimAuthor] = useState("Kiran Joshi");
  const [simText, setSimText] = useState("");
  const [simLoading, setSimLoading] = useState(false);

  const router = useRouter();

  useEffect(() => {
    const allowed = checkPlanAccess({ action: "social_inbox", router, toast });
    if (!allowed) return;
    const u = getStoredUser();
    if (!u?.userId) {
      router.replace("/login");
      return;
    }
    setUser(u);
    loadAll(u.userId, false);
  }, []);

  async function loadAll(userId, syncMeta = false) {
    const uid = userId || user?.userId;
    if (!uid) return;
    try {
      if (syncMeta) setSyncing(true);
      else setLoading(true);

      const [cRes, rRes] = await Promise.all([
        fetch(`/api/comments${syncMeta ? "?sync=1" : ""}`, { headers: { "x-user-id": uid } }),
        fetch("/api/rules", { headers: { "x-user-id": uid } })
      ]);

      const cData = await cRes.json().catch(() => ({}));
      const rData = await rRes.json().catch(() => ({}));
      if (!cRes.ok) throw new Error(cData.error || "Failed to load comments");
      if (!rRes.ok) throw new Error(rData.error || "Failed to load comment rules");

      setComments(cData.comments || []);
      setConnectedChannelsCount(cData.connectedChannelsCount || 0);
      setSyncWarnings(cData.syncWarnings || []);
      const commentRules = (rData.rules || []).filter(
        (r) => r.type === "comment" || r.type === "both"
      );
      setRules(commentRules);
      if (syncMeta) {
        if ((cData.syncWarnings || []).length > 0) {
          toast.error(`Synced with warnings: ${cData.syncWarnings[0]}`);
        } else {
          toast.success("Comments synced!");
        }
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to load comments");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }

  async function handleSendReply(commentId) {
    const text = (replyDrafts[commentId] || "").trim();
    if (!text || !user?.userId) return;
    setReplyingId(commentId);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({ action: "reply", commentId, text })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Reply failed");

      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? data.comment : c))
      );
      setReplyDrafts((prev) => ({ ...prev, [commentId]: "" }));
      toast.success("Reply published via Meta API!");
    } catch (err) {
      toast.error(err.message || "Failed to send reply");
    } finally {
      setReplyingId(null);
    }
  }

  async function handlePatchComment(commentId, patch, toastMsg) {
    if (!user?.userId) return;
    try {
      const res = await fetch("/api/comments", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({ commentId, ...patch })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Update failed");
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, ...patch } : c))
      );
      if (toastMsg) toast.success(toastMsg);
    } catch (err) {
      toast.error(err.message || "Failed to update comment");
    }
  }

  async function handleSendPrivateDm(e) {
    e.preventDefault();
    if (!dmTarget || !dmText.trim() || !user?.userId) return;
    setSendingDm(true);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({
          action: "send_dm",
          commentId: dmTarget.id,
          dmText: dmText.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "DM failed");
      setDmTarget(null);
      setDmText("");
      toast.success("Private DM sent & added to Social Inbox!");
    } catch (err) {
      toast.error(err.message || "Failed to send DM");
    } finally {
      setSendingDm(false);
    }
  }

  async function handleSimulateComment(e) {
    e.preventDefault();
    if (!simText.trim() || !user?.userId) return;
    setSimLoading(true);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({
          action: "simulate_incoming",
          platform: simPlatform,
          authorName: simAuthor,
          authorHandle: `@${simAuthor.toLowerCase().replace(/\s+/g, ".")}`,
          text: simText.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Simulation failed");

      setSimText("");
      setSimOpen(false);
      await loadAll(user.userId, false);

      if (data.matchedRule) {
        toast.success(
          `Rule "${data.matchedRule.name}" triggered!${data.dmTriggered ? " Public reply + Private DM sent." : " Auto-reply sent."}`
        );
      } else {
        toast.success("Incoming comment added to feed");
      }
    } catch (err) {
      toast.error(err.message || "Failed to simulate comment");
    } finally {
      setSimLoading(false);
    }
  }

  async function toggleRuleStatus(ruleId, currentStatus) {
    const newStatus = currentStatus === "active" ? "paused" : "active";
    try {
      setRules((prev) => prev.map((r) => (r._id === ruleId ? { ...r, status: newStatus } : r)));
      const res = await fetch(`/api/rules/${ruleId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user?.userId || ""
        },
        body: JSON.stringify({ status: newStatus })
      });
      if (!res.ok) throw new Error("Failed");
      toast.success(`Rule ${newStatus === "active" ? "Activated" : "Paused"}`);
    } catch (err) {
      setRules((prev) => prev.map((r) => (r._id === ruleId ? { ...r, status: currentStatus } : r)));
      toast.error("Failed to update rule status");
    }
  }

  async function deleteRule(ruleId, ruleName) {
    if (!confirm(`Delete comment rule "${ruleName}"?`)) return;
    try {
      const res = await fetch(`/api/rules/${ruleId}`, {
        method: "DELETE",
        headers: { "x-user-id": user?.userId || "" }
      });
      if (!res.ok) throw new Error("Failed");
      setRules((prev) => prev.filter((r) => r._id !== ruleId));
      toast.success("Comment rule deleted");
    } catch (err) {
      toast.error("Failed to delete rule");
    }
  }

  const filteredComments = comments.filter((c) => {
    if (platformFilter !== "all" && c.platform !== platformFilter) return false;
    if (statusFilter === "hidden") {
      if (!c.hidden) return false;
    } else if (statusFilter !== "all" && c.status !== statusFilter) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.text || "").toLowerCase().includes(q) ||
      (c.authorName || "").toLowerCase().includes(q) ||
      (c.postTitle || "").toLowerCase().includes(q)
    );
  });

  const unreadPendingCount = comments.filter((c) => c.status === "unread" || c.status === "pending").length;
  const repliedCount = comments.filter((c) => c.status === "replied" || c.status === "resolved").length;
  const activeRulesCount = rules.filter((r) => r.status === "active").length;

  return (
    <div className="space-y-6 w-full max-w-full font-sans">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E9EAF3]">
        <div>
          <h1 className="text-2xl font-bold text-[#17172E] tracking-tight flex items-center gap-2.5">
            <MessageSquareQuote className="w-6 h-6 text-[#1D4ED8]" />
            <span>Comments Manager</span>
          </h1>
          <p className="text-xs sm:text-[13px] text-[#667085] mt-1">
            Reply to Instagram &amp; Facebook comments, send private DMs to commenters, and manage keyword auto-reply rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {process.env.NODE_ENV !== "production" && <button
            type="button"
            onClick={() => setSimOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E9EAF3] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] text-[#17172E] font-semibold text-xs transition-all cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 text-[#1D4ED8]" /> Test Comment Rule
          </button>}
          <button
            type="button"
            onClick={() => loadAll(user?.userId, true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E9EAF3] hover:bg-[#F7F8FC] text-[#17172E] font-semibold text-xs transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} /> Sync Meta
          </button>
          <Link
            href="/rules/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white font-semibold text-xs shadow-xs transition-all no-underline"
          >
            <Plus className="w-4 h-4" /> Create Rule
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#667085]">Total Comments</span>
          <p className="text-2xl font-bold text-[#17172E] mt-1">{comments.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#667085]">Unread / Pending</span>
          <p className="text-2xl font-bold text-amber-600 mt-1">{unreadPendingCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#667085]">Replied / Resolved</span>
          <p className="text-2xl font-bold text-[#16A36A] mt-1">{repliedCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E9EAF3] shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#667085]">Active Auto-Rules</span>
          <p className="text-2xl font-bold text-[#1D4ED8] mt-1">{activeRulesCount}</p>
        </div>
      </div>

      {/* Primary View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-white border border-[#E9EAF3]">
          <button
            type="button"
            onClick={() => setViewTab("feed")}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              viewTab === "feed" ? "bg-[#1D4ED8] text-white shadow-xs" : "text-[#667085] hover:text-[#17172E]"
            }`}
          >
            Live Comments Feed ({comments.length})
          </button>
          <button
            type="button"
            onClick={() => setViewTab("rules")}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              viewTab === "rules" ? "bg-[#1D4ED8] text-white shadow-xs" : "text-[#667085] hover:text-[#17172E]"
            }`}
          >
            Auto-Reply Rules ({rules.length})
          </button>
        </div>
      </div>

      {/* TAB 1: LIVE COMMENTS FEED */}
      {viewTab === "feed" ? (
        <div className="space-y-4">
          {/* Search & Filters Bar */}
          <div className="bg-white p-3.5 rounded-2xl border border-[#E9EAF3] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all", label: "All Platforms" },
                { id: "instagram", label: "Instagram" },
                { id: "facebook", label: "Facebook" }
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatformFilter(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    platformFilter === p.id
                      ? "bg-[#EFF6FF] text-[#1D4ED8]"
                      : "text-[#667085] hover:bg-[#F7F8FC]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <span className="text-[#E9EAF3] mx-1">|</span>
              {["all", "unread", "pending", "replied", "resolved", "hidden"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer ${
                    statusFilter === st
                      ? "bg-[#17172E] text-white"
                      : "text-[#667085] hover:bg-[#F7F8FC]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-[#98A2B3] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search comments" placeholder="Search comments..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          {loading ? (
            <ListSkeleton rows={3} />
          ) : filteredComments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E9EAF3] bg-white p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] flex items-center justify-center mx-auto">
                <MessageSquareQuote className="w-6 h-6 text-[#1D4ED8]" />
              </div>
              <p className="text-sm font-bold text-[#17172E]">
                {connectedChannelsCount === 0
                  ? "Connect Instagram or Facebook to sync real comments"
                  : "No live comments found yet"}
              </p>
              <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
                {connectedChannelsCount === 0
                  ? "Connect your Instagram Professional account or Facebook Page via official OAuth 2.0 to pull real post comments and trigger auto-replies — zero dummy data."
                  : "Comments on your connected Instagram & Facebook posts will sync here automatically. Click Sync Meta to refresh now."}
              </p>
              {syncWarnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 max-w-md mx-auto">
                  Meta Sync Notice: {syncWarnings[0]}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {connectedChannelsCount === 0 && (
                  <Link
                    href="/accounts"
                    className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white text-xs font-semibold no-underline"
                  >
                    Connect Social Channels →
                  </Link>
                )}
                {process.env.NODE_ENV !== "production" && <button
                  type="button"
                  onClick={() => setSimOpen(true)}
                  className="px-4 py-2 rounded-xl border border-[#E9EAF3] bg-white hover:bg-[#F7F8FC] text-[#17172E] text-xs font-semibold cursor-pointer"
                >
                  Test Comment Auto-Reply Rule
                </button>}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredComments.map((c) => (
                <div
                  key={c.id}
                  className={`bg-white rounded-2xl border p-5 shadow-2xs space-y-4 transition-all ${
                    c.hidden ? "border-amber-200 opacity-75" : "border-[#E9EAF3]"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <img
                        src={c.postThumbnail || "/images/hero-creator-3d.jpg"}
                        alt={c.postTitle}
                        className="w-12 h-12 rounded-xl object-cover border border-[#E9EAF3] shrink-0"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#17172E]">{c.authorName}</span>
                          <span className="text-xs text-[#667085]">{c.authorHandle}</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F7F8FC] border border-[#E9EAF3] text-[10px] font-semibold capitalize text-[#17172E]">
                            <PlatformIcon platform={c.platform} className="w-3 h-3" /> {c.platform}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              c.status === "resolved"
                                ? "bg-emerald-50 text-[#16A36A]"
                                : c.status === "replied"
                                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {c.status}
                          </span>
                          {c.hidden && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-600">
                              Hidden
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#98A2B3]">
                          On post: <span className="font-medium text-[#667085]">{c.postTitle}</span> ·{" "}
                          {new Date(c.createdAt).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit"
                          })}
                        </p>
                        <p className="text-sm text-[#17172E] leading-relaxed pt-1">{c.text}</p>
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePatchComment(c.id, { liked: !c.liked })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          c.liked
                            ? "bg-rose-50 border-rose-200 text-rose-600"
                            : "bg-white border-[#E9EAF3] text-[#667085] hover:text-rose-600"
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${c.liked ? "fill-rose-600" : ""}`} />
                        {c.liked ? "Liked" : "Like"}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDmTarget(c);
                          setDmText(`Hi ${c.authorName.split(" ")[0]}! Following up on your comment — here are the details you asked for.`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#1D4ED8] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Private DM
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handlePatchComment(
                            c.id,
                            { hidden: !c.hidden },
                            c.hidden ? "Comment unhidden" : "Comment hidden"
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] text-xs font-semibold cursor-pointer"
                      >
                        {c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {c.hidden ? "Unhide" : "Hide"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handlePatchComment(
                            c.id,
                            { status: c.status === "resolved" ? "replied" : "resolved" },
                            c.status === "resolved" ? "Reopened" : "Marked resolved"
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {c.status === "resolved" ? "Resolved" : "Resolve"}
                      </button>
                    </div>
                  </div>

                  {/* Existing Replies */}
                  {Array.isArray(c.replies) && c.replies.length > 0 && (
                    <div className="pl-4 sm:pl-14 space-y-2">
                      {c.replies.map((rep) => (
                        <div
                          key={rep.id}
                          className="p-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#1D4ED8] flex items-center gap-1.5">
                              {rep.isAutoReply ? (
                                <>
                                  <Zap className="w-3 h-3" /> Auto-Reply ({rep.ruleName || "Rule"})
                                </>
                              ) : (
                                "Your Reply"
                              )}
                            </span>
                            <span className="text-[10px] text-[#98A2B3]">
                              {new Date(rep.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit"
                              })}
                            </span>
                          </div>
                          <p className="text-[#17172E]">{rep.text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inline Public Reply Composer */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendReply(c.id);
                    }}
                    className="flex items-center gap-2 pt-2 border-t border-[#E9EAF3]"
                  >
                    <input
                      type="text"
                      value={replyDrafts[c.id] || ""}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder={`Write a public reply to ${c.authorName}...`}
                      className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
                    />
                    <button
                      type="submit"
                      disabled={replyingId === c.id || !(replyDrafts[c.id] || "").trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {replyingId === c.id ? "Sending..." : "Reply"}
                    </button>
                  </form>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* TAB 2: COMMENT AUTO-REPLY RULES */
        <div>
          {rules.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E9EAF3] bg-white p-12 text-center">
              <div className="w-12 h-12 bg-[#EFF6FF] rounded-2xl flex items-center justify-center mx-auto mb-3">
                <MessageSquareQuote className="w-6 h-6 text-[#1D4ED8]" />
              </div>
              <h3 className="text-base font-bold text-[#17172E] mb-1">No comment automation rules yet</h3>
              <p className="text-xs text-[#667085] max-w-sm mx-auto mb-5">
                Create a keyword rule to automatically reply to comments and send instant private DMs whenever someone comments "price", "info", or "link".
              </p>
              <Link
                href="/rules/new"
                className="px-4 py-2.5 bg-[#1D4ED8] hover:bg-[#4338CA] text-white rounded-xl text-xs font-semibold no-underline inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Create First Comment Rule
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {rules.map((rule) => {
                const isActive = rule.status === "active";
                return (
                  <div
                    key={rule._id}
                    className="bg-white border border-[#E9EAF3] rounded-2xl p-5 hover:border-[#1D4ED8]/40 hover:shadow-md transition-all flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-[#17172E] text-sm truncate">{rule.name}</h3>
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F8FC] text-[#17172E] text-[10px] font-semibold border border-[#E9EAF3] capitalize">
                              <PlatformIcon platform={rule.platform} className="w-3 h-3" />
                              {rule.platform}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] text-[10px] font-semibold">
                              {rule.type === "both" ? "Comment + Private DM" : "Public Reply"}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteRule(rule._id, rule.name)}
                          className="p-1 text-[#98A2B3] hover:text-rose-600 cursor-pointer"
                          title="Delete Rule"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="p-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] space-y-1.5">
                        <span className="text-[10px] font-bold uppercase text-[#98A2B3]">Keywords</span>
                        <div className="flex flex-wrap gap-1">
                          {(rule.trigger?.keywords || []).length > 0 ? (
                            rule.trigger.keywords.map((kw, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded-md bg-white border border-[#E9EAF3] text-[11px] font-semibold text-[#17172E]"
                              >
                                {kw}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-[#667085]">Any comment</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-[#E9EAF3]">
                      <span className="text-xs font-semibold text-[#667085]">
                        Sent: <strong className="text-[#17172E]">{rule.stats?.totalRepliesSent || 0}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleRuleStatus(rule._id, rule.status)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          isActive
                            ? "bg-emerald-50 text-[#059669] border border-emerald-200"
                            : "bg-slate-100 text-[#667085]"
                        }`}
                      >
                        {isActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {isActive ? "Active" : "Paused"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Private DM Modal */}
      {dmTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E9EAF3] shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#17172E]">
                Send Private DM to {dmTarget.authorName}
              </h3>
              <button type="button" onClick={() => setDmTarget(null)} className="text-[#98A2B3] hover:text-[#17172E] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#667085]">
              Comment: "{dmTarget.text}"
            </div>
            <form onSubmit={handleSendPrivateDm} className="space-y-3">
              <textarea
                rows={4}
                value={dmText}
                onChange={(e) => setDmText(e.target.value)}
                className="w-full p-3 rounded-xl border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDmTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#E9EAF3] text-xs font-semibold text-[#667085] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingDm}
                  className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {sendingDm ? "Sending..." : "Send Private DM"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Simulate Incoming Comment Modal */}
      {simOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E9EAF3] shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#17172E]">Test Incoming Comment &amp; Rules</h3>
              <button type="button" onClick={() => setSimOpen(false)} className="text-[#98A2B3] hover:text-[#17172E] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#667085]">
              Simulate a comment on your post. Matching active Comment / Comment+DM rules will automatically reply and create a DM thread in Social Inbox.
            </p>
            <form onSubmit={handleSimulateComment} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Platform</label>
                  <select
                    value={simPlatform}
                    onChange={(e) => setSimPlatform(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E9EAF3] text-xs font-medium text-[#17172E]"
                  >
                    <option value="instagram">Instagram</option>
                    <option value="facebook">Facebook</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Commenter Name</label>
                  <input
                    type="text"
                    value={simAuthor}
                    onChange={(e) => setSimAuthor(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E9EAF3] text-xs text-[#17172E]"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Comment Text</label>
                <textarea
                  rows={3}
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  placeholder='e.g. "Please send price and link!"'
                  className="w-full p-3 rounded-xl border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSimOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#E9EAF3] text-xs font-semibold text-[#667085] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={simLoading}
                  className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {simLoading ? "Running..." : "Simulate Comment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
