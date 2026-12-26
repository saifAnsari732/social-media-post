"use client";

import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Info, ShieldAlert, X } from "lucide-react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";

const STATUS_STYLES = {
  verified: { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Verified" },
  active: { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Connected" },
  done: { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Completed" },
  success: { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Success" },
  LIVE: { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Live" },
  verification_pending: { bg: "bg-amber-50 text-amber-800 border-amber-200", label: "Verification pending" },
  verification_required: { bg: "bg-amber-50 text-amber-800 border-amber-200", label: "Verification required" },
  pending_review: { bg: "bg-blue-50 text-blue-700 border-blue-200", label: "Pending review" },
  pending: { bg: "bg-blue-50 text-blue-700 border-blue-200", label: "Pending" },
  processing: { bg: "bg-blue-50 text-blue-700 border-blue-200", label: "Processing" },
  partial: { bg: "bg-amber-50 text-amber-800 border-amber-200", label: "Partial sync" },
  no_profiles: { bg: "bg-slate-100 text-slate-700 border-slate-200", label: "No profiles yet" },
  created: { bg: "bg-slate-100 text-slate-700 border-slate-200", label: "Created" },
  duplicate: { bg: "bg-orange-50 text-orange-800 border-orange-200", label: "Duplicate" },
  suspended: { bg: "bg-red-50 text-red-700 border-red-200", label: "Suspended" },
  access_required: { bg: "bg-red-50 text-red-700 border-red-200", label: "Access required" },
  approval_required: { bg: "bg-red-50 text-red-700 border-red-200", label: "API approval required" },
  permission_denied: { bg: "bg-red-50 text-red-700 border-red-200", label: "Permission denied" },
  reconnect_required: { bg: "bg-red-50 text-red-700 border-red-200", label: "Reconnect required" },
  unconfirmed: { bg: "bg-amber-50 text-amber-800 border-amber-200", label: "Unconfirmed" },
  failed: { bg: "bg-red-50 text-red-700 border-red-200", label: "Failed" },
  dead: { bg: "bg-red-50 text-red-700 border-red-200", label: "Dead letter" },
  denied: { bg: "bg-red-50 text-red-700 border-red-200", label: "Denied" }
};

export function GmbStatusBadge({ status, label }) {
  const meta = STATUS_STYLES[status] || { bg: "bg-slate-100 text-slate-700 border-slate-200", label: status || "Unknown" };
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${meta.bg}`}>
      {status === "verified" || status === "active" || status === "done" || status === "success" || status === "LIVE" ? (
        <CheckCircle2 className="w-3.5 h-3.5" />
      ) : ["suspended", "failed", "dead", "approval_required", "permission_denied", "reconnect_required"].includes(status) ? (
        <ShieldAlert className="w-3.5 h-3.5" />
      ) : ["verification_required", "verification_pending", "partial", "duplicate", "unconfirmed"].includes(status) ? (
        <AlertTriangle className="w-3.5 h-3.5" />
      ) : (
        <Clock className="w-3.5 h-3.5" />
      )}
      {label || meta.label}
    </span>
  );
}

export function GmbEmptyState({ icon: Icon = Info, title, description, actionLabel, onAction, secondaryHref, secondaryLabel }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-sm text-slate-600">{description}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
        {secondaryHref && secondaryLabel && (
          <a
            href={secondaryHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"
          >
            {secondaryLabel}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}

export function GmbSkeleton({ rows = 3 }) {
  return (
    <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading Google Business Profile data">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-4 bg-slate-200 rounded w-1/3" />
            <div className="h-3 bg-slate-100 rounded w-2/3" />
          </div>
          <div className="h-7 w-24 bg-slate-200 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function GmbConfirmModal({ open, title, description, details, confirmLabel = "Confirm & Apply", danger = false, busy = false, onCancel, onConfirm }) {
  const dialogRef = useDialogFocus(open, () => { if (!busy) onCancel(); });
  if (!open) return null;
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmb-confirm-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 id="gmb-confirm-title" className="text-base font-bold text-slate-900">
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-sm text-slate-600">{description}</p>
          {details && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 max-h-56 overflow-y-auto whitespace-pre-wrap font-mono">
              {typeof details === "string" ? details : JSON.stringify(details, null, 2)}
            </div>
          )}
        </div>
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 rounded-lg text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              danger ? "bg-red-600 hover:bg-red-700" : "bg-blue-700 hover:bg-blue-800"
            }`}
          >
            {busy ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
