"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  XCircle
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbConfirmModal, GmbEmptyState, GmbSkeleton } from "./GmbStatusBadge";

const ACTION_LINK_LABELS = {
  APPOINTMENT: "Appointment Booking",
  ONLINE_APPOINTMENT: "Online Appointment",
  DINING_RESERVATION: "Dining Reservation",
  FOOD_ORDERING: "Order Food Online",
  FOOD_DELIVERY: "Food Delivery",
  FOOD_TAKEOUT: "Takeout / Pickup",
  SHOP_ONLINE: "Shop Online"
};

const SUB_TABS = [
  { id: "seo", label: "Local SEO Audit", icon: ShieldCheck },
  { id: "qa", label: "Google Q&A", icon: HelpCircle },
  { id: "actions", label: "Booking & Action Links", icon: Link2 },
  { id: "bulk", label: "Multi-Location Bulk Post", icon: Layers }
];

export default function GmbGrowthSuite({
  locations = [],
  selectedLocationId,
  onSelectLocation,
  onNavigateTab,
  onRefreshWorkspace
}) {
  const [subTab, setSubTab] = useState("seo");
  const currentLocation = locations.find((l) => l.locationId === selectedLocationId) || locations[0] || null;
  const activeLocationId = currentLocation?.locationId || "";

  // Local SEO Audit state
  const [seoLoading, setSeoLoading] = useState(false);
  const [scorecard, setScorecard] = useState(null);

  // Q&A state
  const [qaLoading, setQaLoading] = useState(false);
  const [questions, setQuestions] = useState([]);
  const [qaWarning, setQaWarning] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [draftingQaId, setDraftingQaId] = useState("");
  const [newFaqQuestion, setNewFaqQuestion] = useState("");
  const [newFaqAnswer, setNewFaqAnswer] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Place Action Links state
  const [linksLoading, setLinksLoading] = useState(false);
  const [actionLinks, setActionLinks] = useState([]);
  const [linksWarning, setLinksWarning] = useState("");
  const [newLinkType, setNewLinkType] = useState("APPOINTMENT");
  const [newLinkUri, setNewLinkUri] = useState("");
  const [newLinkPreferred, setNewLinkPreferred] = useState(true);

  // Multi-Location Bulk Post state
  const [selectedBulkIds, setSelectedBulkIds] = useState([]);
  const [bulkPostType, setBulkPostType] = useState("STANDARD");
  const [bulkTitle, setBulkTitle] = useState("");
  const [bulkStartDate, setBulkStartDate] = useState("");
  const [bulkEndDate, setBulkEndDate] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const [bulkCtaType, setBulkCtaType] = useState("LEARN_MORE");
  const [bulkCtaUrl, setBulkCtaUrl] = useState("");
  const [bulkCoupon, setBulkCoupon] = useState("");
  const [bulkBatchId, setBulkBatchId] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `batch_${Date.now()}_${Math.random().toString(16).slice(2)}`
  );
  const [bulkResults, setBulkResults] = useState(null);

  const loadSeoAudit = useCallback(async () => {
    if (!activeLocationId) return;
    setSeoLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get_local_seo_audit", locationId: activeLocationId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not compute Local SEO audit.");
      setScorecard(data.scorecard || null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSeoLoading(false);
    }
  }, [activeLocationId]);

  const loadQuestions = useCallback(async () => {
    if (!activeLocationId) return;
    setQaLoading(true);
    setQaWarning("");
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list_questions", locationId: activeLocationId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load Google Q&A.");
      setQuestions(data.questions || []);
      if (data.warning) setQaWarning(data.warning);
    } catch (err) {
      setQaWarning(err.message);
    } finally {
      setQaLoading(false);
    }
  }, [activeLocationId]);

  const loadActionLinks = useCallback(async () => {
    if (!activeLocationId) return;
    setLinksLoading(true);
    setLinksWarning("");
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list_place_action_links", locationId: activeLocationId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load Place Action links.");
      setActionLinks(data.placeActionLinks || []);
      if (data.warning) setLinksWarning(data.warning);
    } catch (err) {
      setLinksWarning(err.message);
    } finally {
      setLinksLoading(false);
    }
  }, [activeLocationId]);

  useEffect(() => {
    if (!activeLocationId) return;
    if (subTab === "seo") loadSeoAudit();
    if (subTab === "qa") loadQuestions();
    if (subTab === "actions") loadActionLinks();
  }, [activeLocationId, subTab, loadSeoAudit, loadQuestions, loadActionLinks]);

  async function handleAiDraftAnswer(question) {
    setDraftingQaId(question.questionId);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "draft_qa_answer",
          locationId: activeLocationId,
          questionText: question.text
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not draft answer.");
      setAnswerDrafts((prev) => ({ ...prev, [question.questionId]: data.draftAnswer || "" }));
      toast.success("AI draft ready — review and approve before publishing.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDraftingQaId("");
    }
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pendingAction.payload, approved: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Operation failed.");

      if (pendingAction.type === "bulk_post") {
        setBulkResults(data);
        if (data.failedCount > 0) {
          toast.error(`Published to ${data.publishedCount} of ${pendingAction.payload.locationIds.length} location(s); ${data.failedCount} failed. You can safely retry failed locations.`);
        } else {
          toast.success(`Published to ${data.publishedCount} of ${pendingAction.payload.locationIds.length} location(s).`);
        }
        if (data.publishedCount > 0 && !data.failedCount) {
          setBulkSummary("");
          setBulkTitle("");
          setBulkStartDate("");
          setBulkEndDate("");
          setBulkCoupon("");
          setBulkBatchId(
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `batch_${Date.now()}_${Math.random().toString(16).slice(2)}`
          );
          onRefreshWorkspace?.();
        } else if (data.publishedCount > 0) {
          onRefreshWorkspace?.();
        }
      } else if (pendingAction.type === "faq_create") {
        toast.success("Public FAQ question published to Google Business Profile.");
        setNewFaqQuestion("");
        setNewFaqAnswer("");
        await loadQuestions();
      } else if (pendingAction.type === "qa_answer") {
        toast.success("Official owner answer published.");
        setAnswerDrafts((prev) => ({ ...prev, [pendingAction.questionId]: "" }));
        await loadQuestions();
      } else if (pendingAction.type === "qa_delete_answer" || pendingAction.type === "qa_delete_question") {
        toast.success("Q&A item removed from Google Business Profile.");
        await loadQuestions();
      } else if (pendingAction.type === "link_create") {
        toast.success("Booking / action link added to Google Search & Maps.");
        setNewLinkUri("");
        await loadActionLinks();
      } else if (pendingAction.type === "link_delete") {
        toast.success("Action link removed.");
        await loadActionLinks();
      }
      setPendingAction(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function toggleBulkLocation(locId) {
    setSelectedBulkIds((prev) => (prev.includes(locId) ? prev.filter((id) => id !== locId) : [...prev, locId]));
  }

  if (!locations.length) {
    return (
      <GmbEmptyState
        icon={ShieldCheck}
        title="No Google Business Locations Connected"
        description="Connect your Google Business Profile account and sync at least one location to unlock Local SEO Audits, Google Q&A, Booking Action Links, and Multi-Location Bulk Publishing."
        actionLabel="View Google Accounts"
        onAction={() => onNavigateTab?.("accounts")}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Location Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-2.5 py-1 rounded-full mb-2">
            <CalendarCheck className="w-3.5 h-3.5" /> Enterprise Local Growth Suite
          </div>
          <h2 className="text-lg font-bold text-slate-900">Local SEO, Google Q&A, Action Links & Multi-Location Publishing</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Official Google Business Profile APIs (`mybusinessqanda`, `mybusinessplaceactions`, and `localPosts`) with explicit owner approval and audit logs.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            aria-label="Select business location"
            value={activeLocationId}
            onChange={(e) => onSelectLocation?.(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
          >
            {locations.map((loc) => (
              <option key={loc.locationId} value={loc.locationId}>
                {loc.title} ({loc.statusLabel || loc.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-navigation pills */}
      <div className="flex flex-wrap gap-2">
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all border ${
                active
                  ? "bg-blue-700 text-white border-blue-700 shadow-xs"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: LOCAL SEO AUDIT */}
      {subTab === "seo" && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Deterministic Local SEO Scorecard</h3>
              <p className="text-xs text-slate-500">
                Real-time completeness & activity audit for <strong className="text-slate-700">{currentLocation?.title}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={loadSeoAudit}
              disabled={seoLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${seoLoading ? "animate-spin" : ""}`} /> Recalculate
            </button>
          </div>

          {seoLoading ? (
            <GmbSkeleton rows={4} />
          ) : scorecard ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200/80">
                  <div className="text-xs font-semibold text-blue-700 uppercase tracking-wider">Power Score</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-blue-800">{scorecard.overallScore}</span>
                    <span className="text-sm font-semibold text-slate-500">/ 100</span>
                    <span className="ml-auto px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-700 text-white">
                      Grade {scorecard.grade}
                    </span>
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Checks Passed</div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900">
                    {scorecard.passedCount} / {scorecard.totalChecks}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Actionable profile health factors</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Transparency Note</div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{scorecard.note}</p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {(scorecard.checks || []).map((chk) => (
                  <div key={chk.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/60">
                    <div className="flex items-start gap-3">
                      {chk.passed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {chk.label}{" "}
                          <span className="text-xs font-medium text-slate-400">({chk.weight} pts)</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{chk.detail}</p>
                      </div>
                    </div>
                    {!chk.passed && chk.targetTab && (
                      <button
                        type="button"
                        onClick={() => {
                          if (chk.targetTab === "growth") {
                            setSubTab(chk.id === "qa_coverage" ? "qa" : "actions");
                          } else {
                            onNavigateTab?.(chk.targetTab);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shrink-0"
                      >
                        Fix now <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* SUB-TAB 2: GOOGLE Q&A MANAGER */}
      {subTab === "qa" && (
        <div className="space-y-5">
          {qaWarning && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Google Q&A API status:</strong> {qaWarning}
              </div>
            </div>
          )}

          {/* Seed Proactive FAQ */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Publish Official Owner FAQ</h3>
                <p className="text-xs text-slate-500">
                  Proactively publish common customer questions and official answers directly on Google Search & Maps.
                </p>
              </div>
              <button
                type="button"
                onClick={loadQuestions}
                disabled={qaLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${qaLoading ? "animate-spin" : ""}`} /> Refresh Q&A
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <textarea
                rows={2}
                value={newFaqQuestion}
                onChange={(e) => setNewFaqQuestion(e.target.value)}
                placeholder="Customer question (e.g., Do you offer weekend consultations or free parking?)"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
              <textarea
                rows={2}
                value={newFaqAnswer}
                onChange={(e) => setNewFaqAnswer(e.target.value)}
                placeholder="Optional official owner answer to publish immediately with the question"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={newFaqQuestion.trim().length < 5}
                onClick={() =>
                  setPendingAction({
                    type: "faq_create",
                    title: "Publish FAQ to Google Business Profile",
                    description: `Publish this public question${newFaqAnswer.trim() ? " and official owner answer" : ""} on "${currentLocation?.title}"?`,
                    payload: {
                      action: "create_question",
                      locationId: activeLocationId,
                      text: newFaqQuestion.trim(),
                      answerText: newFaqAnswer.trim()
                    }
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> Publish FAQ
              </button>
            </div>
          </div>

          {/* Existing Q&A list */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Customer Questions ({questions.length})</h3>
            {qaLoading ? (
              <GmbSkeleton rows={3} />
            ) : questions.length === 0 ? (
              <p className="text-xs text-slate-500">
                No questions found for this location yet. Use the FAQ publisher above to answer frequent buyer questions upfront.
              </p>
            ) : (
              <div className="space-y-4">
                {questions.map((q) => (
                  <div key={q.questionId || q.name} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800">{q.authorName}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              q.answeredByOwner
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                            }`}
                          >
                            {q.answeredByOwner ? "Answered by Owner" : "Needs Answer"}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{q.text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAction({
                            type: "qa_delete_question",
                            title: "Delete Google Q&A Question",
                            description: "Delete this question from your Google Business Profile (only owner-created questions can be deleted)?",
                            danger: true,
                            payload: { action: "delete_question", locationId: activeLocationId, questionName: q.name }
                          })
                        }
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                        title="Delete question"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {q.ownerAnswer && (
                      <div className="p-3 rounded-lg bg-white border border-emerald-200/80 text-xs text-slate-700 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-emerald-700 mb-0.5">Official Owner Answer</div>
                          <p>{q.ownerAnswer.text}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              type: "qa_delete_answer",
                              title: "Remove Owner Answer",
                              description: "Remove your published owner answer from this Google Q&A question?",
                              danger: true,
                              payload: { action: "delete_question_answer", locationId: activeLocationId, questionName: q.name }
                            })
                          }
                          className="text-rose-600 hover:underline text-[11px] font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={answerDrafts[q.questionId] ?? ""}
                        onChange={(e) => setAnswerDrafts((prev) => ({ ...prev, [q.questionId]: e.target.value }))}
                        placeholder={q.ownerAnswer ? "Update your official owner answer..." : "Write your official owner answer..."}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                      <div className="flex flex-wrap items-center gap-2 justify-end">
                        <button
                          type="button"
                          disabled={draftingQaId === q.questionId}
                          onClick={() => handleAiDraftAnswer(q)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold disabled:opacity-50"
                        >
                          {draftingQaId === q.questionId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                          AI Draft Answer
                        </button>
                        <button
                          type="button"
                          disabled={!(answerDrafts[q.questionId] || "").trim()}
                          onClick={() =>
                            setPendingAction({
                              type: "qa_answer",
                              questionId: q.questionId,
                              title: "Approve & Publish Owner Answer",
                              description: `Publish this official owner answer on Google Search & Maps for "${currentLocation?.title}"?`,
                              payload: {
                                action: "upsert_question_answer",
                                locationId: activeLocationId,
                                questionName: q.name,
                                answerText: (answerDrafts[q.questionId] || "").trim()
                              }
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" /> Approve & Publish
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: BOOKING & PLACE ACTION LINKS */}
      {subTab === "actions" && (
        <div className="space-y-5">
          {linksWarning && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Google Place Actions API status:</strong> {linksWarning}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Add Direct Booking / Action Link</h3>
                <p className="text-xs text-slate-500">
                  Add verified Appointment, Online Booking, Reservation, Order, or Shop buttons directly to your Google Search & Maps card.
                </p>
              </div>
              <button
                type="button"
                onClick={loadActionLinks}
                disabled={linksLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${linksLoading ? "animate-spin" : ""}`} /> Refresh
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Action Type</label>
                <select
                  value={newLinkType}
                  onChange={(e) => setNewLinkType(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                >
                  {Object.entries(ACTION_LINK_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-6">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Public HTTPS Destination URL</label>
                <input
                  type="url"
                  value={newLinkUri}
                  onChange={(e) => setNewLinkUri(e.target.value)}
                  placeholder="https://yourbusiness.com/book"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  disabled={!newLinkUri.trim().startsWith("https://")}
                  onClick={() =>
                    setPendingAction({
                      type: "link_create",
                      title: "Add Google Place Action Link",
                      description: `Add "${ACTION_LINK_LABELS[newLinkType]}" pointing to ${newLinkUri.trim()} on "${currentLocation?.title}"?`,
                      payload: {
                        action: "create_place_action_link",
                        locationId: activeLocationId,
                        placeActionType: newLinkType,
                        uri: newLinkUri.trim(),
                        isPreferred: newLinkPreferred
                      }
                    })
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Link
                </button>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={newLinkPreferred}
                onChange={(e) => setNewLinkPreferred(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              Mark as preferred merchant link for this action type
            </label>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Configured Action Links ({actionLinks.length})</h3>
            {linksLoading ? (
              <GmbSkeleton rows={2} />
            ) : actionLinks.length === 0 ? (
              <p className="text-xs text-slate-500">No Place Action links configured for this location yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {actionLinks.map((lnk) => (
                  <div key={lnk.name || lnk.linkId} className="p-3.5 flex items-center justify-between gap-3 bg-white">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                          {ACTION_LINK_LABELS[lnk.placeActionType] || lnk.placeActionType}
                        </span>
                        {lnk.isPreferred && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                            Preferred
                          </span>
                        )}
                      </div>
                      <a
                        href={lnk.uri}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-xs text-slate-700 hover:text-blue-700 truncate max-w-md"
                      >
                        {lnk.uri} <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({
                          type: "link_delete",
                          title: "Remove Place Action Link",
                          description: `Remove "${ACTION_LINK_LABELS[lnk.placeActionType] || lnk.placeActionType}" (${lnk.uri}) from Google Search & Maps?`,
                          danger: true,
                          payload: { action: "delete_place_action_link", locationId: activeLocationId, linkName: lnk.name }
                        })
                      }
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: MULTI-LOCATION BULK POST PUBLISHER */}
      {subTab === "bulk" && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Multi-Location Bulk Google Business Publisher</h3>
              <p className="text-xs text-slate-500">
                Publish one Update, Offer, or Event across up to 25 authorized locations with per-location idempotency and live provider verification.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSelectedBulkIds(locations.filter((l) => l.verified).map((l) => l.locationId))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Select Verified ({locations.filter((l) => l.verified).length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedBulkIds(locations.map((l) => l.locationId))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Select All ({locations.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {locations.map((loc) => {
              const checked = selectedBulkIds.includes(loc.locationId);
              return (
                <label
                  key={loc.locationId}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                    checked ? "bg-blue-50/70 border-blue-600" : "bg-slate-50/60 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleBulkLocation(loc.locationId)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{loc.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{loc.city || loc.formattedAddress || loc.statusLabel}</div>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Post Type</label>
              <select
                value={bulkPostType}
                onChange={(e) => setBulkPostType(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
              >
                <option value="STANDARD">Business Update (STANDARD)</option>
                <option value="OFFER">Special Offer (OFFER)</option>
                <option value="EVENT">Local Event (EVENT)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CTA Button</label>
              <select
                value={bulkCtaType}
                onChange={(e) => setBulkCtaType(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
              >
                <option value="LEARN_MORE">Learn More</option>
                <option value="BOOK">Book</option>
                <option value="ORDER">Order Online</option>
                <option value="SHOP">Shop</option>
                <option value="SIGN_UP">Sign Up</option>
                <option value="CALL">Call Now</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CTA URL (HTTPS)</label>
              <input
                type="url"
                value={bulkCtaUrl}
                onChange={(e) => setBulkCtaUrl(e.target.value)}
                placeholder="https://yourbusiness.com/offer"
                disabled={bulkCtaType === "CALL"}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 disabled:bg-slate-100"
              />
            </div>
          </div>

          {(bulkPostType === "OFFER" || bulkPostType === "EVENT") && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Offer / Event Title * (max 58 chars)</label>
                  <input
                    type="text"
                    maxLength={58}
                    value={bulkTitle}
                    onChange={(e) => setBulkTitle(e.target.value)}
                    placeholder="Weekend Local Showcase"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date *</label>
                  <input
                    type="date"
                    value={bulkStartDate}
                    onChange={(e) => setBulkStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    min={bulkStartDate || undefined}
                    value={bulkEndDate}
                    onChange={(e) => setBulkEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              {bulkPostType === "OFFER" && (
                <div className="max-w-sm">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Optional Coupon Code</label>
                  <input
                    type="text"
                    value={bulkCoupon}
                    onChange={(e) => setBulkCoupon(e.target.value)}
                    placeholder="LOCAL20"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Post Description ({bulkSummary.length} / 1500 chars)
            </label>
            <textarea
              rows={4}
              maxLength={1500}
              value={bulkSummary}
              onChange={(e) => setBulkSummary(e.target.value)}
              placeholder="Write your update, offer, or event announcement to publish across all selected locations..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={
                !selectedBulkIds.length ||
                bulkSummary.trim().length < 5 ||
                ((bulkPostType === "OFFER" || bulkPostType === "EVENT") &&
                  (!bulkTitle.trim() || !bulkStartDate || (Boolean(bulkEndDate) && bulkEndDate < bulkStartDate)))
              }
              onClick={() =>
                setPendingAction({
                  type: "bulk_post",
                  title: `Publish to ${selectedBulkIds.length} Google Business Location(s)`,
                  description: `Confirm live publication of this ${bulkPostType} post across ${selectedBulkIds.length} selected Google Business location(s). Each location uses an independent idempotency key to prevent duplicates.`,
                  payload: {
                    action: "bulk_create_posts",
                    batchId: bulkBatchId,
                    locationIds: selectedBulkIds,
                    post: {
                      topicType: bulkPostType,
                      summary: bulkSummary.trim(),
                      ...((bulkPostType === "OFFER" || bulkPostType === "EVENT") && bulkTitle.trim() && bulkStartDate
                        ? {
                            event: {
                              title: bulkTitle.trim().slice(0, 58),
                              schedule: { startDate: bulkStartDate, endDate: bulkEndDate || bulkStartDate }
                            }
                          }
                        : {}),
                      ...(bulkPostType === "OFFER" && bulkCoupon.trim()
                        ? { offer: { couponCode: bulkCoupon.trim() } }
                        : {}),
                      callToAction:
                        bulkCtaType === "CALL"
                          ? { actionType: "CALL" }
                          : bulkCtaUrl.trim()
                            ? { actionType: bulkCtaType, url: bulkCtaUrl.trim() }
                            : undefined
                    }
                  }
                })
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" /> Publish to {selectedBulkIds.length} Location(s)
            </button>
          </div>

          {bulkResults && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="text-xs font-bold text-slate-800">
                Batch Result: {bulkResults.publishedCount} Published · {bulkResults.failedCount} Failed/Uncertain
              </div>
              <div className="space-y-1.5">
                {(bulkResults.results || []).map((r, i) => (
                  <div key={`${r.locationId}-${i}`} className="flex items-center justify-between text-xs bg-white px-3 py-2 rounded-lg border border-slate-200">
                    <span className="font-medium text-slate-800">{r.locationTitle || r.locationId}</span>
                    {r.status === "published" ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Published
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                        <XCircle className="w-3.5 h-3.5" /> {r.error || r.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Explicit Owner Approval Confirmation Modal */}
      <GmbConfirmModal
        open={Boolean(pendingAction)}
        title={pendingAction?.title || "Confirm Action"}
        description={pendingAction?.description || ""}
        confirmLabel={pendingAction?.danger ? "Confirm Delete" : "Approve & Execute"}
        danger={Boolean(pendingAction?.danger)}
        busy={submitting}
        onCancel={() => !submitting && setPendingAction(null)}
        onConfirm={executePendingAction}
      />
    </div>
  );
}
