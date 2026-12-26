"use client";

import { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  Search,
  Send,
  Zap,
  RefreshCw,
  CheckCheck,
  CheckCircle2,
  RotateCcw,
  UserCheck,
  Tag,
  StickyNote,
  PanelRight,
  Plus,
  X,
  Inbox
} from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { ListSkeleton } from "@/components/ui/Skeletons";
import { checkPlanAccess, getStoredUser } from "@/lib/user";

export default function InboxPage() {
  const [conversations, setConversations] = useState([]);
  const [selectedConv, setSelectedConv] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState("all"); // all | unread | instagram | facebook | resolved
  const [searchQuery, setSearchQuery] = useState("");
  const [sending, setSending] = useState(false);
  const [user, setUser] = useState(null);
  const [connectedChannelsCount, setConnectedChannelsCount] = useState(0);
  const [teamMembers, setTeamMembers] = useState([]);
  const [syncWarnings, setSyncWarnings] = useState([]);
  const [showDetails, setShowDetails] = useState(true);

  // Right-panel editable fields
  const [notesDraft, setNotesDraft] = useState("");
  const [newTagInput, setNewTagInput] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  // Simulate incoming DM modal
  const [simOpen, setSimOpen] = useState(false);
  const [simPlatform, setSimPlatform] = useState("instagram");
  const [simName, setSimName] = useState("Priya Sharma");
  const [simHandle, setSimHandle] = useState("priya.sharma");
  const [simText, setSimText] = useState("");
  const [simLoading, setSimLoading] = useState(false);

  const messagesEndRef = useRef(null);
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
    fetchConversations(u.userId, false);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selectedConv?.messages?.length]);

  useEffect(() => {
    setNotesDraft(selectedConv?.notes || "");
  }, [selectedConv?.externalId]);

  async function fetchConversations(userId, fresh = true) {
    const uid = userId || user?.userId;
    if (!uid) return;
    try {
      setLoading(true);
      const res = await fetch(`/api/conversations${fresh ? "?sync=1" : ""}`, {
        headers: { "x-user-id": uid }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load inbox messages");
      const list = data.conversations || [];
      setConversations(list);
      setConnectedChannelsCount(data.connectedChannelsCount || 0);
      setTeamMembers(Array.isArray(data.teamMembers) ? data.teamMembers : []);
      setSyncWarnings(data.syncWarnings || []);
      if (list.length > 0) {
        setSelectedConv((prev) => {
          if (!prev) return list[0];
          const refreshed = list.find((c) => c.externalId === prev.externalId);
          return refreshed || list[0];
        });
      } else {
        setSelectedConv(null);
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to load inbox messages");
    } finally {
      setLoading(false);
    }
  }

  async function selectConversation(conv) {
    setSelectedConv(conv);
    if ((conv.unreadCount || 0) > 0 && user?.userId) {
      const updated = { ...conv, unreadCount: 0 };
      setSelectedConv(updated);
      setConversations((prev) =>
        prev.map((c) => (c.externalId === conv.externalId ? updated : c))
      );
      fetch("/api/conversations", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({ externalId: conv.externalId, unreadCount: 0 })
      }).catch(() => {});
    }
  }

  async function handleSend() {
    if (!replyText.trim() || !selectedConv || !user?.userId) return;

    const textToSend = replyText.trim();
    setReplyText("");
    setSending(true);

    const newMessage = {
      sender: "agent",
      text: textToSend,
      timestamp: new Date().toISOString()
    };

    const updatedConv = {
      ...selectedConv,
      unreadCount: 0,
      lastMessageAt: newMessage.timestamp,
      messages: [...(selectedConv.messages || []), newMessage]
    };

    setSelectedConv(updatedConv);
    setConversations((prev) =>
      prev.map((c) => (c.externalId === updatedConv.externalId ? updatedConv : c))
    );

    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({
          externalId: selectedConv.externalId,
          platform: selectedConv.platform,
          recipientId: selectedConv.recipientId,
          text: textToSend
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Send failed");
      if (data.message) {
        const confirmedConv = {
          ...selectedConv,
          unreadCount: 0,
          lastMessageAt: data.message.timestamp,
          messages: [...(selectedConv.messages || []), data.message]
        };
        setSelectedConv(confirmedConv);
        setConversations((prev) => prev.map((c) => (c.externalId === confirmedConv.externalId ? confirmedConv : c)));
      }
      toast.success("Delivered via Meta API!");
    } catch (err) {
      console.error(err);
      setSelectedConv((current) => current?.externalId === selectedConv.externalId ? selectedConv : current);
      setConversations((prev) => prev.map((c) => c.externalId === selectedConv.externalId ? selectedConv : c));
      setReplyText(textToSend);
      toast.error(err.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  async function updateConvMeta(patch, successToast) {
    if (!selectedConv || !user?.userId) return;
    setSavingMeta(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({ externalId: selectedConv.externalId, ...patch })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Update failed");

      const updated = { ...selectedConv, ...patch };
      setSelectedConv(updated);
      setConversations((prev) =>
        prev.map((c) => (c.externalId === updated.externalId ? updated : c))
      );
      if (successToast) toast.success(successToast);
    } catch (err) {
      toast.error(err.message || "Failed to update conversation");
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleAddTag(e) {
    e.preventDefault();
    const tag = newTagInput.trim();
    if (!tag || !selectedConv) return;
    const currentTags = Array.isArray(selectedConv.tags) ? selectedConv.tags : [];
    if (currentTags.includes(tag)) {
      setNewTagInput("");
      return;
    }
    setNewTagInput("");
    await updateConvMeta({ tags: [...currentTags, tag] }, `Tag "${tag}" added`);
  }

  async function handleRemoveTag(tagToRemove) {
    if (!selectedConv) return;
    const nextTags = (selectedConv.tags || []).filter((t) => t !== tagToRemove);
    await updateConvMeta({ tags: nextTags });
  }

  async function handleSimulateIncoming(e) {
    e.preventDefault();
    if (!simText.trim() || !user?.userId) return;
    setSimLoading(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": user.userId
        },
        body: JSON.stringify({
          action: "simulate_incoming",
          platform: simPlatform,
          participantName: simName,
          participantUsername: simHandle,
          text: simText.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed");

      setSimText("");
      setSimOpen(false);
      await fetchConversations(user.userId, true);
      if (data.conversation) {
        setSelectedConv(data.conversation);
      }

      if (data.matchedRule) {
        toast.success(`Auto-DM Rule "${data.matchedRule.name}" matched & replied!`);
      } else {
        toast.success("Incoming DM received in Social Inbox");
      }
    } catch (err) {
      toast.error(err.message || "Failed to simulate incoming DM");
    } finally {
      setSimLoading(false);
    }
  }

  const handleQuickReply = (type) => {
    if (type === "thanks") {
      setReplyText("Thank you for reaching out! We truly appreciate your message. How can we help further?");
    } else if (type === "order") {
      setReplyText("Your order is being processed and will ship shortly. We will share tracking details right here.");
    } else if (type === "promo") {
      setReplyText("Yes! Use code SAVE20 at checkout for 20% off your order today.");
    } else if (type === "pricing") {
      setReplyText("Our plans start at ₹2,999/mo with a 5-day free trial. Would you like the direct link to get started?");
    }
  };

  const unreadTotal = conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0);

  const filteredConversations = conversations.filter((conv) => {
    const lastText = conv.messages?.[conv.messages.length - 1]?.text || "";
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (conv.participant?.name || "").toLowerCase().includes(q) ||
      (conv.participant?.username || "").toLowerCase().includes(q) ||
      lastText.toLowerCase().includes(q);
    if (!matchesSearch) return false;

    if (filterTab === "unread") return (conv.unreadCount || 0) > 0;
    if (filterTab === "resolved") return conv.status === "resolved";
    if (filterTab === "instagram" || filterTab === "facebook") {
      return (conv.platform || "").toLowerCase() === filterTab;
    }
    return true;
  });

  const getInitials = (name) =>
    (name || "U")
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

  return (
    <div className="space-y-5 w-full max-w-full font-sans">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#17172E] tracking-tight flex items-center gap-2.5">
            <MessageCircle className="w-6 h-6 text-[#1D4ED8]" />
            <span>Social Inbox</span>
            {unreadTotal > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-xs font-bold">
                {unreadTotal} Unread
              </span>
            )}
          </h1>
          <p className="text-xs sm:text-[13px] text-[#667085] mt-1">
            Manage Instagram &amp; Facebook direct messages, trigger automated DM rules, and collaborate with team notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {process.env.NODE_ENV !== "production" && <button
            type="button"
            onClick={() => setSimOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Test Incoming DM
          </button>}
          <button
            type="button"
            onClick={() => fetchConversations(user?.userId, true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E9EAF3] bg-white hover:bg-[#F7F8FC] text-[#17172E] text-xs font-semibold transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Main 3-Column Non-Clipping Inbox Shell */}
      <div className="h-[calc(100vh-14.5rem)] min-h-[480px] flex w-full min-w-0 bg-white border border-[#E9EAF3] rounded-2xl overflow-hidden shadow-2xs">
        {/* LEFT COLUMN: Conversations List */}
        <div className={`${selectedConv ? "hidden md:flex" : "flex"} w-full md:w-64 lg:w-72 xl:w-80 border-r border-[#E9EAF3] flex-col bg-[#F7F8FC]/60 shrink-0 min-w-0`}>
          <div className="p-3.5 border-b border-[#E9EAF3] bg-white space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#98A2B3] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search conversations" placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-[#F7F8FC] border border-[#E9EAF3] rounded-xl text-xs text-[#17172E] focus:outline-none focus:bg-white focus:border-[#1D4ED8] transition-all placeholder:text-[#98A2B3]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {[
                { id: "all", label: "All" },
                { id: "unread", label: "Unread" },
                { id: "instagram", label: "Instagram" },
                { id: "facebook", label: "Facebook" },
                { id: "resolved", label: "Resolved" }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                    filterTab === tab.id
                      ? "bg-[#1D4ED8] text-white"
                      : "bg-[#F7F8FC] text-[#667085] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {loading && conversations.length === 0 ? (
              <div className="p-2">
                <ListSkeleton rows={4} compact />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#667085] space-y-2">
                <Inbox className="w-7 h-7 text-[#98A2B3] mx-auto" />
                <p className="font-semibold text-[#17172E]">No conversations</p>
                {process.env.NODE_ENV !== "production" && <p className="text-[11px]">Use "Test Incoming DM" to test auto-replies in development.</p>}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = selectedConv?.externalId === conv.externalId;
                const lastMsg = conv.messages?.[conv.messages.length - 1];
                const unread = conv.unreadCount || 0;
                return (
                  <button
                    key={conv.externalId}
                    type="button"
                    onClick={() => selectConversation(conv)}
                    className={`w-full text-left p-3 rounded-xl transition-all cursor-pointer border ${
                      isSelected
                        ? "bg-white border-[#1D4ED8]/40 shadow-xs ring-1 ring-[#EFF6FF]"
                        : "bg-transparent border-transparent hover:bg-white/80"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#1D4ED8] text-white font-bold text-xs flex items-center justify-center">
                          {getInitials(conv.participant?.name)}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 bg-white rounded-full p-0.5 shadow-xs">
                          <PlatformIcon platform={conv.platform} className="w-3.5 h-3.5" />
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-[#17172E] truncate">
                            {conv.participant?.name || "Customer"}
                          </span>
                          <span className="text-[10px] text-[#98A2B3] shrink-0">
                            {conv.lastMessageAt
                              ? new Date(conv.lastMessageAt).toLocaleDateString(undefined, {
                                  month: "short",
                                  day: "numeric"
                                })
                              : ""}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1.5 mt-0.5">
                          <p className="text-[11px] text-[#667085] truncate">
                            {lastMsg?.text || "No messages yet"}
                          </p>
                          {unread > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#1D4ED8] text-white text-[10px] font-bold shrink-0">
                              {unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* CENTER COLUMN: Active Conversation Thread */}
        <div className={`${selectedConv ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col bg-white`}>
          {selectedConv ? (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-[#E9EAF3] flex items-center justify-between gap-3 bg-white shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button type="button" className="md:hidden rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-700" onClick={() => setSelectedConv(null)}>Back</button>
                  <div className="relative shrink-0">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#1D4ED8] text-white font-bold text-xs flex items-center justify-center">
                      {getInitials(selectedConv.participant?.name)}
                    </div>
                    <span className="absolute -bottom-0.5 -right-0.5 bg-white rounded-full p-0.5">
                      <PlatformIcon platform={selectedConv.platform} className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[#17172E] truncate">
                      {selectedConv.participant?.name}
                    </h2>
                    <p className="text-[11px] text-[#667085] truncate">
                      @{selectedConv.participant?.username} · via{" "}
                      <span className="capitalize font-medium">{selectedConv.platform}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateConvMeta(
                        { status: selectedConv.status === "resolved" ? "open" : "resolved" },
                        selectedConv.status === "resolved"
                          ? "Conversation reopened"
                          : "Marked as resolved"
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      selectedConv.status === "resolved"
                        ? "bg-emerald-50 text-[#059669] border-emerald-200 hover:bg-emerald-100"
                        : "bg-[#F7F8FC] text-[#17172E] border-[#E9EAF3] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                    }`}
                  >
                    {selectedConv.status === "resolved" ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" /> Reopen
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" /> Resolve
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDetails((v) => !v)}
                    className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                      showDetails
                        ? "bg-[#EFF6FF] text-[#1D4ED8] border-[#1D4ED8]/30"
                        : "bg-white text-[#667085] border-[#E9EAF3] hover:text-[#17172E]"
                    }`}
                    title="Toggle customer details"
                  >
                    <PanelRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F7F8FC]/60">
                {(selectedConv.messages || []).map((msg, idx) => {
                  const isAgent = msg.sender === "agent";
                  return (
                    <div key={idx} className={`flex ${isAgent ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed shadow-2xs ${
                          isAgent
                            ? "bg-[#1D4ED8] text-white rounded-br-sm"
                            : "bg-white border border-[#E9EAF3] text-[#17172E] rounded-bl-sm"
                        }`}
                      >
                        {msg.isAutoReply && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-semibold mb-1.5">
                            <Zap className="w-3 h-3" /> Auto-Reply{msg.ruleName ? ` · ${msg.ruleName}` : ""}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                        <div
                          className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${
                            isAgent ? "text-white/75" : "text-[#98A2B3]"
                          }`}
                        >
                          <span>
                            {msg.timestamp
                              ? new Date(msg.timestamp).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit"
                                })
                              : ""}
                          </span>
                          {isAgent && <CheckCheck className="w-3 h-3" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Replies + Composer */}
              <div className="p-3.5 border-t border-[#E9EAF3] bg-white space-y-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#98A2B3] flex items-center gap-1 mr-1">
                    <Zap className="w-3 h-3 text-[#1D4ED8]" /> Quick Replies:
                  </span>
                  {[
                    { id: "thanks", label: "Thank you" },
                    { id: "order", label: "Order Status" },
                    { id: "promo", label: "Discount Code" },
                    { id: "pricing", label: "Share Pricing" }
                  ].map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleQuickReply(q.id)}
                      className="px-2.5 py-1 rounded-lg bg-[#F7F8FC] hover:bg-[#EFF6FF] border border-[#E9EAF3] text-[11px] font-medium text-[#17172E] hover:text-[#1D4ED8] transition-colors cursor-pointer"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    placeholder={`Reply to ${selectedConv.participant?.name}...`}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs sm:text-[13px] text-[#17172E] focus:outline-none focus:bg-white focus:border-[#1D4ED8] transition-all placeholder:text-[#98A2B3]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#667085] space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] flex items-center justify-center">
                <MessageCircle className="w-7 h-7 text-[#1D4ED8]" />
              </div>
              <p className="text-sm font-bold text-[#17172E]">
                {connectedChannelsCount === 0
                  ? "Connect Instagram or Facebook to receive real DMs"
                  : "No direct messages yet"}
              </p>
              <p className="text-xs max-w-sm leading-relaxed">
                {connectedChannelsCount === 0
                  ? "Link your official Instagram Business or Facebook Page via OAuth 2.0 to sync live customer conversations here — zero dummy data."
                  : "Real customer DMs from your connected Meta channels will appear here automatically via webhooks & live sync."}
              </p>
              {syncWarnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 max-w-md">
                  Meta Sync Notice: {syncWarnings[0]}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {connectedChannelsCount === 0 && (
                  <Link
                    href="/accounts"
                    className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#4338CA] text-white text-xs font-semibold no-underline transition-colors"
                  >
                    Connect Social Channels →
                  </Link>
                )}
                {process.env.NODE_ENV !== "production" && <button
                  type="button"
                  onClick={() => setSimOpen(true)}
                  className="px-4 py-2 rounded-xl border border-[#E9EAF3] bg-white hover:bg-[#F7F8FC] text-[#17172E] text-xs font-semibold cursor-pointer"
                >
                  Test DM Automation Rule
                </button>}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Customer Profile, Assignment, Tags & Internal Notes */}
        {showDetails && selectedConv && (
          <div className="hidden lg:flex w-64 xl:w-72 border-l border-[#E9EAF3] bg-[#F7F8FC]/50 flex-col shrink-0 overflow-y-auto p-4 space-y-5">
            {/* Customer Profile */}
            <div className="text-center space-y-2 pb-4 border-b border-[#E9EAF3]">
              <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#1D4ED8] text-white font-bold text-base flex items-center justify-center mx-auto shadow-sm">
                {getInitials(selectedConv.participant?.name)}
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#17172E]">{selectedConv.participant?.name}</h3>
                <p className="text-xs text-[#667085]">@{selectedConv.participant?.username}</p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#E9EAF3] text-[11px] font-semibold text-[#17172E] capitalize">
                  <PlatformIcon platform={selectedConv.platform} className="w-3 h-3" />
                  {selectedConv.platform}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                    selectedConv.status === "resolved"
                      ? "bg-emerald-50 text-[#059669]"
                      : "bg-[#EFF6FF] text-[#1D4ED8]"
                  }`}
                >
                  {selectedConv.status || "open"}
                </span>
              </div>
            </div>

            {/* Assignee */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-[#1D4ED8]" /> Assigned To
              </label>
              <select
                value={selectedConv.assignedTo || "Unassigned"}
                onChange={(e) => {
                  const val = e.target.value;
                  const member = teamMembers.find((m) => m.userId === val);
                  updateConvMeta({ assignedTo: val }, val === "Unassigned" ? "Conversation unassigned" : `Assigned to ${member?.name || val}`);
                }}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E9EAF3] text-xs font-medium text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="Unassigned">Unassigned</option>
                {teamMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name || m.userId}
                  </option>
                ))}
                {selectedConv.assignedTo &&
                  selectedConv.assignedTo !== "Unassigned" &&
                  !teamMembers.some((m) => m.userId === selectedConv.assignedTo) && (
                    <option value={selectedConv.assignedTo}>{selectedConv.assignedTo}</option>
                  )}
              </select>
            </div>

            {/* Tags */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#1D4ED8]" /> Conversation Tags
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(selectedConv.tags || []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] text-[11px] font-semibold"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(t)}
                      className="hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddTag} className="flex gap-1.5">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  placeholder="Add tag (e.g. VIP)..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </form>
            </div>

            {/* Internal Notes */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-[#1D4ED8]" /> Internal Notes
              </label>
              <textarea
                rows={4}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Private team notes about this lead..."
                className="w-full p-2.5 rounded-xl bg-white border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:border-[#1D4ED8] resize-none"
              />
              <button
                type="button"
                disabled={savingMeta}
                onClick={() => updateConvMeta({ notes: notesDraft }, "Internal note saved")}
                className="w-full py-2 rounded-xl bg-white hover:bg-[#EFF6FF] border border-[#E9EAF3] text-xs font-semibold text-[#1D4ED8] transition-colors cursor-pointer"
              >
                {savingMeta ? "Saving..." : "Save Note"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Simulate Incoming DM Modal (Tests Real Automation Rules!) */}
      {simOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E9EAF3] shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#17172E]">Test Incoming DM &amp; Auto-Reply</h3>
              <button type="button" onClick={() => setSimOpen(false)} className="text-[#98A2B3] hover:text-[#17172E] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#667085]">
              Simulate a customer sending a direct message. Any active DM Automation Rule matching your keywords will automatically trigger and reply!
            </p>
            <form onSubmit={handleSimulateIncoming} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Platform</label>
                  <select
                    value={simPlatform}
                    onChange={(e) => setSimPlatform(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E9EAF3] text-xs font-medium text-[#17172E]"
                  >
                    <option value="instagram">Instagram Direct</option>
                    <option value="facebook">Facebook Messenger</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Sender Name</label>
                  <input
                    type="text"
                    value={simName}
                    onChange={(e) => setSimName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E9EAF3] text-xs text-[#17172E]"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#17172E] mb-1">Incoming Message Text</label>
                <textarea
                  rows={3}
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  placeholder='e.g. "Hi! Can you share the price and discount link?"'
                  className="w-full p-3 rounded-xl border border-[#E9EAF3] text-xs text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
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
                  {simLoading ? "Processing..." : "Simulate DM"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
