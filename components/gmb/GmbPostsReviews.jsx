"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbConfirmModal, GmbEmptyState, GmbSkeleton, GmbStatusBadge } from "./GmbStatusBadge";

function createUuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `post_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function GmbPostsPanel({ locations = [], selectedLocationId }) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [posts, setPosts] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [targetLocationIds, setTargetLocationIds] = useState(() =>
    selectedLocationId ? [selectedLocationId] : locations[0]?.locationId ? [locations[0].locationId] : []
  );

  const [topicType, setTopicType] = useState("STANDARD");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [ctaType, setCtaType] = useState("LEARN_MORE");
  const [ctaUrl, setCtaUrl] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [terms, setTerms] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [languageCode, setLanguageCode] = useState("en");
  const [scheduledAt, setScheduledAt] = useState("");
  const [requestId, setRequestId] = useState(() => createUuid());
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [aiDrafting, setAiDrafting] = useState(false);

  async function loadPosts(live = false) {
    setLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_posts",
          locationId: selectedLocationId || undefined,
          live
        })
      });
      const data = await res.json();
      if (res.ok) {
        setPosts(data.posts || []);
        setDrafts(data.draftsAndScheduled || []);
      }
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    loadPosts(false);
  }, [selectedLocationId]);

  useEffect(() => {
    if (!targetLocationIds.length && locations[0]?.locationId) {
      setTargetLocationIds([selectedLocationId || locations[0].locationId]);
    }
  }, [locations.length, selectedLocationId]);

  if (!locations.length) {
    return (
      <GmbEmptyState
        icon={Send}
        title="No Business Locations Connected for Posting"
        description="Connect and sync a Google Business Profile location to compose, preview, schedule, and publish local updates, offers, and events."
      />
    );
  }

  function buildPostBody() {
    return {
      topicType,
      languageCode,
      summary: summary.trim(),
      ...(ctaType
        ? { callToAction: ctaType === "CALL" ? { actionType: "CALL" } : ctaUrl.trim() ? { actionType: ctaType, url: ctaUrl.trim() } : undefined }
        : {}),
      ...((topicType === "EVENT" || topicType === "OFFER") && title.trim() && startDate
        ? {
            event: {
              title: title.trim().slice(0, 58),
              schedule: { startDate, endDate: endDate || startDate }
            }
          }
        : {}),
      ...(topicType === "OFFER" && (couponCode.trim() || terms.trim())
        ? { offer: { ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}), ...(terms.trim() ? { termsConditions: terms.trim() } : {}) } }
        : {}),
      ...(mediaUrl.trim() ? { media: [{ mediaFormat: "PHOTO", sourceUrl: mediaUrl.trim() }] } : {})
    };
  }

  async function handleSubmit(mode = "publish") {
    if (!targetLocationIds.length) {
      toast.error("Select at least one target Google Business location.");
      return;
    }
    if (!summary.trim()) {
      toast.error("Enter post summary copy first.");
      return;
    }
    let scheduledIso;
    if (mode === "schedule") {
      const parsed = scheduledAt ? new Date(scheduledAt) : null;
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        toast.error("Select a valid future date and time before scheduling.");
        return;
      }
      scheduledIso = parsed.toISOString();
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_post",
          mode,
          locationIds: targetLocationIds,
          post: buildPostBody(),
          scheduledAt: mode === "schedule" ? scheduledIso : undefined,
          requestId,
          approved: mode === "publish"
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Post action failed.");

      if (mode === "publish") {
        toast.success(`Published to ${data.publishedCount}/${data.totalTargeted} location(s).`);
      } else {
        toast.success(mode === "schedule" ? "Post scheduled via Postflyr publishing worker." : "Saved as GBP draft.");
      }
      setSummary("");
      setTitle("");
      setRequestId(createUuid());
      setConfirmPublish(false);
      await loadPosts(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAiDraft() {
    setAiDrafting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ai_assistant",
          task: "offer_event_draft",
          locationId: targetLocationIds[0] || locations[0]?.locationId,
          topic: title || summary || `${topicType} local update`
        })
      });
      const data = await res.json();
      if (data.draftPost) {
        if (data.draftPost.topicType) setTopicType(data.draftPost.topicType);
        if (data.draftPost.title) setTitle(data.draftPost.title);
        if (data.draftPost.summary) setSummary(data.draftPost.summary);
        if (data.draftPost.couponCodeSuggestion) setCouponCode(data.draftPost.couponCodeSuggestion);
        if (data.draftPost.termsSuggestion) setTerms(data.draftPost.termsSuggestion);
        toast.success("AI draft loaded for review & editing.");
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAiDrafting(false);
    }
  }

  async function handleDeletePost() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_post",
          locationId: deleteTarget.locationId,
          postName: deleteTarget.name,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete post.");
      toast.success("Post deleted from Google Business Profile.");
      setDeleteTarget(null);
      await loadPosts(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Composer */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Compose Google Business Post</h3>
              <p className="text-xs text-slate-500">Supports STANDARD updates, OFFERs, and EVENTs with per-location targeting.</p>
            </div>
            <button
              type="button"
              onClick={handleAiDraft}
              disabled={aiDrafting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {aiDrafting ? "Drafting..." : "AI Draft Offer/Update"}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Post Type</label>
              <select
                value={topicType}
                onChange={(e) => setTopicType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="STANDARD">Standard Update</option>
                <option value="OFFER">Special Offer</option>
                <option value="EVENT">Local Event</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CTA Button</label>
              <select
                value={ctaType}
                onChange={(e) => setCtaType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">None</option>
                <option value="LEARN_MORE">Learn More</option>
                <option value="BOOK">Book</option>
                <option value="ORDER">Order Online</option>
                <option value="SHOP">Shop</option>
                <option value="SIGN_UP">Sign Up</option>
                <option value="CALL">Call Now</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Language</label>
              <select
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="es">Spanish (es)</option>
                <option value="fr">French (fr)</option>
                <option value="de">German (de)</option>
              </select>
            </div>
          </div>

          {(topicType === "EVENT" || topicType === "OFFER") && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{topicType} Title * (max 58)</label>
                <input
                  type="text"
                  maxLength={58}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Spring 20% Off Special"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date *</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">End Date</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
          )}

          {topicType === "OFFER" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Coupon Code</label>
                <input type="text" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="LOCAL20" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Terms & Conditions</label>
                <input type="text" value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Valid in-store through end of month." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">Post Summary *</label>
              <span className={`text-xs ${summary.length > 1500 ? "text-red-600 font-semibold" : "text-slate-500"}`}>
                {summary.length}/1500
              </span>
            </div>
            <textarea
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Write a helpful, policy-compliant local update for Google Search & Maps..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ctaType && ctaType !== "CALL" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">CTA URL</label>
                <input
                  type="url"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  placeholder="https://yourbusiness.com/book"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Photo URL (optional HTTPS)</label>
              <input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://cdn.example.com/promo.jpg"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Target Locations */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Target Locations ({targetLocationIds.length} selected)
            </label>
            <div className="flex flex-wrap gap-2">
              {locations.map((loc) => {
                const checked = targetLocationIds.includes(loc.locationId);
                return (
                  <button
                    key={loc.locationId}
                    type="button"
                    onClick={() =>
                      setTargetLocationIds((prev) =>
                        checked ? prev.filter((id) => id !== loc.locationId) : [...prev, loc.locationId]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      checked ? "bg-blue-700 text-white border-blue-700" : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {loc.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions: Draft / Schedule / Publish */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={submitting || !scheduledAt}
                onClick={() => handleSubmit("schedule")}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                Schedule
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit("draft")}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={submitting || !summary.trim()}
                onClick={() => setConfirmPublish(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Publish to Google
              </button>
            </div>
          </div>
        </div>

        {/* Live Google Search Preview */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Google Search & Maps Preview</h3>
          <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
            {mediaUrl && (
              <div className="aspect-video bg-slate-200 overflow-hidden">
                <img src={mediaUrl} alt="Post preview" className="w-full h-full object-cover" />
              </div>
            )}
            <div className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  {locations.find((l) => l.locationId === targetLocationIds[0])?.title || "Your Business"}
                </span>
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                  {topicType}
                </span>
              </div>
              {title && <p className="text-sm font-bold text-slate-900">{title}</p>}
              <p className="text-xs text-slate-700 whitespace-pre-wrap">
                {summary || "Your Google Business update preview will appear here..."}
              </p>
              {couponCode && (
                <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 font-mono">
                  Code: {couponCode}
                </div>
              )}
              {ctaType && (
                <div className="pt-1">
                  <span className="inline-block px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold">
                    {ctaType.replace("_", " ")}
                  </span>
                </div>
              )}
            </div>
          </div>
          {drafts.length > 0 && (
            <div className="pt-2 space-y-2">
              <p className="text-xs font-bold text-slate-700">Drafts & Scheduled ({drafts.length})</p>
              {drafts.slice(0, 5).map((d) => (
                <div key={d.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex items-center justify-between gap-2">
                  <div className="truncate">
                    <p className="font-semibold text-slate-800 truncate">{d.title}</p>
                    <p className="text-[11px] text-slate-500">{d.scheduledAt ? `Scheduled: ${new Date(d.scheduledAt).toLocaleString()}` : "Draft"}</p>
                  </div>
                  <GmbStatusBadge status={String(d.status || "pending").toLowerCase()} label={d.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Published Posts Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Published Google Business Posts ({posts.length})</h3>
          <button
            type="button"
            onClick={() => loadPosts(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Sync Live Posts
          </button>
        </div>
        {loading ? (
          <GmbSkeleton rows={2} />
        ) : posts.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No published Google Business posts synced yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {posts.map((p) => (
              <div key={p.name || p.postId} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">{p.locationTitle || p.locationId}</span>
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">{p.topicType}</span>
                    <GmbStatusBadge status={p.state || "LIVE"} label={p.state || "LIVE"} />
                    <span className="text-[11px] text-slate-500">{p.createTime ? new Date(p.createTime).toLocaleDateString() : ""}</span>
                  </div>
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{p.summary}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.searchUrl && (
                    <a href={p.searchUrl} target="_blank" rel="noopener noreferrer" className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-blue-700">
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    aria-label="Delete Google Business post"
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <GmbConfirmModal
        open={confirmPublish}
        title="Confirm Google Business Post Publication"
        description={`Publish this ${topicType} post to ${targetLocationIds.length} selected Google Business location(s)?`}
        details={summary}
        confirmLabel="Approve & Publish"
        busy={submitting}
        onCancel={() => setConfirmPublish(false)}
        onConfirm={() => handleSubmit("publish")}
      />

      <GmbConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Google Business Post"
        description="Permanently delete this post from Google Business Profile?"
        details={deleteTarget?.summary || ""}
        confirmLabel="Delete Post"
        danger
        busy={submitting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeletePost}
      />
    </div>
  );
}

export function GmbReviewsPanel({ locations = [], selectedLocationId }) {
  const [loading, setLoading] = useState(false);
  const [reviews, setReviews] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [filters, setFilters] = useState({
    locationId: selectedLocationId || "",
    replyStatus: "all",
    rating: "",
    flaggedOnly: false,
    search: ""
  });
  const [drafts, setDrafts] = useState({});
  const [draftingId, setDraftingId] = useState("");
  const [confirmReply, setConfirmReply] = useState(null);
  const [confirmDeleteReply, setConfirmDeleteReply] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function loadReviews(page = 1, live = false) {
    setLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_reviews",
          locationId: filters.locationId || undefined,
          replyStatus: filters.replyStatus === "all" ? undefined : filters.replyStatus,
          rating: filters.rating ? Number(filters.rating) : undefined,
          flaggedOnly: filters.flaggedOnly || undefined,
          search: filters.search || undefined,
          page,
          pageSize: 15,
          live
        })
      });
      const data = await res.json();
      if (res.ok) {
        setReviews(data.reviews || []);
        setSummary(data.summary || null);
        setPagination(data.pagination || { page: 1, totalPages: 1, total: 0 });
      }
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    loadReviews(1, false);
  }, [filters.locationId, filters.replyStatus, filters.rating, filters.flaggedOnly]);

  async function handleAiDraftReply(rev) {
    setDraftingId(rev.reviewId);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ai_assistant",
          task: "review_reply",
          locationId: rev.locationId,
          reviewId: rev.reviewId
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not draft review reply.");
      setDrafts((prev) => ({ ...prev, [rev.reviewId]: data.draftReply || "" }));
      toast.success(
        data.flaggedForHumanReview
          ? "Draft ready — please carefully review this sensitive complaint before publishing."
          : "AI draft loaded. Edit and approve before publishing."
      );
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDraftingId("");
    }
  }

  async function submitReply() {
    if (!confirmReply) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "publish_review_reply",
          locationId: confirmReply.review.locationId,
          reviewId: confirmReply.review.reviewId,
          comment: confirmReply.comment,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to publish review reply.");
      toast.success("Owner reply published to Google Business Profile.");
      setConfirmReply(null);
      await loadReviews(pagination.page, false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDeleteReply() {
    if (!confirmDeleteReply) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_review_reply",
          locationId: confirmDeleteReply.locationId,
          reviewId: confirmDeleteReply.reviewId,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete reply.");
      toast.success("Owner reply removed from Google.");
      setConfirmDeleteReply(null);
      await loadReviews(pagination.page, false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Reputation Summary & Recurring Topics */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-500">Average Rating</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 flex items-center gap-1.5">
              {summary.averageRating ?? "—"}
              <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-500">Total Reviews</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{summary.totalReviews}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-500">Unanswered</p>
            <p className="text-2xl font-bold text-blue-700 mt-1">{summary.unansweredCount}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-500">Flagged for Human Review</p>
            <p className="text-2xl font-bold text-amber-700 mt-1">{summary.flaggedCount}</p>
          </div>
        </div>
      )}

      {summary?.topics?.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 mr-1">Recurring Feedback Topics:</span>
          {summary.topics.map((t) => (
            <span key={t.topic} className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800">
              {t.topic} ({t.count})
            </span>
          ))}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-center">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && loadReviews(1, false)}
            placeholder="Search review text or reviewer..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900"
          />
        </div>
        <select
          value={filters.locationId}
          onChange={(e) => setFilters({ ...filters, locationId: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
        >
          <option value="">All Locations</option>
          {locations.map((l) => (
            <option key={l.locationId} value={l.locationId}>
              {l.title}
            </option>
          ))}
        </select>
        <select
          value={filters.replyStatus}
          onChange={(e) => setFilters({ ...filters, replyStatus: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
        >
          <option value="all">All Statuses</option>
          <option value="unanswered">Unanswered</option>
          <option value="replied">Replied</option>
        </select>
        <select
          value={filters.rating}
          onChange={(e) => setFilters({ ...filters, rating: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
        >
          <option value="">All Ratings</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} Stars
            </option>
          ))}
        </select>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => loadReviews(1, Boolean(filters.locationId))}
            disabled={loading}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Review Inbox List */}
      {loading ? (
        <GmbSkeleton rows={3} />
      ) : reviews.length === 0 ? (
        <GmbEmptyState
          icon={MessageSquare}
          title="No Google Reviews Match Your Filters"
          description="Real customer reviews appear here once synced from your connected Google Business Profile locations. Postflyr never fabricates reviews."
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => {
            const draftText = drafts[rev.reviewId] ?? rev.reviewReply?.comment ?? "";
            return (
              <div key={`${rev.locationId}:${rev.reviewId}`} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{rev.reviewer?.displayName || "Google User"}</span>
                      <span className="text-xs text-amber-500 font-bold">
                        {"★".repeat(rev.rating || 0)}
                        {"☆".repeat(Math.max(0, 5 - (rev.rating || 0)))}
                      </span>
                      <span className="text-xs text-slate-500">{rev.locationTitle}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {rev.updateTime ? new Date(rev.updateTime).toLocaleString() : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {rev.flaggedForHumanReview && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Human Review Flagged
                      </span>
                    )}
                    <GmbStatusBadge status={rev.replied ? "verified" : "verification_required"} label={rev.replied ? "Replied" : "Unanswered"} />
                  </div>
                </div>

                <p className="text-sm text-slate-800 bg-slate-50 border border-slate-100 rounded-lg p-3">
                  {rev.comment || <span className="italic text-slate-400">(Star rating only — no text comment provided)</span>}
                </p>

                {rev.flaggedForHumanReview && rev.flagReasons?.length > 0 && (
                  <p className="text-xs text-amber-800">Flagged: {rev.flagReasons.join(" · ")}</p>
                )}

                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      {rev.replied ? "Published Owner Reply (editable)" : "Draft Owner Reply"}
                    </label>
                    <button
                      type="button"
                      onClick={() => handleAiDraftReply(rev)}
                      disabled={draftingId === rev.reviewId}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {draftingId === rev.reviewId ? "Drafting..." : "AI Draft Reply"}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={draftText}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [rev.reviewId]: e.target.value }))}
                    placeholder="Write or generate a polite, factual owner reply..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    {rev.replied && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteReply(rev)}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                      >
                        Delete Reply
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!draftText.trim()}
                      onClick={() => setConfirmReply({ review: rev, comment: draftText.trim() })}
                      className="px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {rev.replied ? "Approve & Update Reply" : "Approve & Publish Reply"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs">
              <span className="text-slate-600">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} reviews)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => loadReviews(pagination.page - 1, false)}
                  className="px-3 py-1 rounded border border-slate-300 disabled:opacity-50 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadReviews(pagination.page + 1, false)}
                  className="px-3 py-1 rounded border border-slate-300 disabled:opacity-50 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <GmbConfirmModal
        open={Boolean(confirmReply)}
        title="Confirm Public Google Review Reply"
        description={`Publish this owner reply publicly on Google Business Profile for ${confirmReply?.review?.reviewer?.displayName || "this customer"}?`}
        details={confirmReply?.comment || ""}
        confirmLabel="Publish Owner Reply"
        busy={submitting}
        onCancel={() => setConfirmReply(null)}
        onConfirm={submitReply}
      />

      <GmbConfirmModal
        open={Boolean(confirmDeleteReply)}
        title="Delete Owner Review Reply"
        description="Remove your public owner reply from this Google review?"
        details={confirmDeleteReply?.reviewReply?.comment || ""}
        confirmLabel="Delete Reply"
        danger
        busy={submitting}
        onCancel={() => setConfirmDeleteReply(null)}
        onConfirm={submitDeleteReply}
      />
    </div>
  );
}
