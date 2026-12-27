"use client";
import { useState } from "react";

export default function CaptionRevision({ values, onApply }) {
  const [field, setField] = useState("description");
  const [action, setAction] = useState("Improve");
  const [instruction, setInstruction] = useState("");
  const [variants, setVariants] = useState(false);
  const [proposal, setProposal] = useState(null);
  const [undo, setUndo] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate(e) {
    e.preventDefault();
    if (busy || !values[field]?.trim()) return;
    const original = values[field];
    setBusy(true);
    setError("");
    setProposal(null);
    try {
      const r = await fetch("/api/ai-revise", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ field, action, instruction, text: original, variants })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Revision failed.");
      setProposal({ field, original, suggestions: d.suggestions || [d.suggestion], selected: 0 });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (values[proposal.field] !== proposal.original) {
      setError("The field changed. Generate a new suggestion.");
      return;
    }
    const suggestion = proposal.suggestions[proposal.selected];
    onApply(proposal.field, suggestion);
    setUndo({ field: proposal.field, before: proposal.original, after: suggestion });
    setProposal(null);
    setError("");
  }

  function revert() {
    if (values[undo.field] !== undo.after) {
      setError("The field changed. Undo would overwrite your edits.");
      return;
    }
    onApply(undo.field, undo.before);
    setUndo(null);
    setError("");
  }

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-3.5">
      <summary className="cursor-pointer text-xs font-semibold text-slate-800 select-none">
        Review &amp; refine existing copy · optional
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-600">
          Generate a revision suggestion for your title, caption, or hashtags, compare side-by-side, and apply when ready.
        </p>
        <form onSubmit={generate} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <label className="sm:col-span-3 text-xs font-semibold text-slate-700">
            Field
            <select
              className="mt-1 block w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              value={field}
              onChange={(e) => setField(e.target.value)}
            >
              <option value="title">Title</option>
              <option value="description">Caption</option>
              <option value="tags">Hashtags</option>
            </select>
          </label>
          <label className="sm:col-span-3 text-xs font-semibold text-slate-700">
            Action
            <select
              className="mt-1 block w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              {["Improve", "Shorten", "Expand", "Change tone", "Translate", "Correct grammar", "Platform variant"].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-4 text-xs font-semibold text-slate-700">
            Tone, language, or note
            <input
              className="mt-1 block w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              value={instruction}
              maxLength={200}
              placeholder="e.g. Concise LinkedIn tone"
              onChange={(e) => setInstruction(e.target.value)}
            />
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
              disabled={busy || !values[field]?.trim()}
            >
              {busy ? "Working…" : "Suggest"}
            </button>
          </div>
          <label className="sm:col-span-12 flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={variants}
              onChange={(e) => setVariants(e.target.checked)}
              className="rounded border-slate-300 text-blue-700"
            />
            Compare three variants
          </label>
        </form>

        {proposal && (
          <div className="space-y-3 pt-1">
            <div className="grid gap-2.5 md:grid-cols-2">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <h3 className="text-xs font-semibold text-slate-700 mb-1">Original</h3>
                <p className="whitespace-pre-wrap text-xs text-slate-800">{proposal.original}</p>
              </div>
              {proposal.suggestions.map((value, i) => (
                <label
                  key={i}
                  className={`rounded-lg border p-3 cursor-pointer block ${
                    proposal.selected === i ? "bg-blue-50/60 border-blue-600" : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 mb-1">
                    <input
                      type="radio"
                      name="revision-variant"
                      checked={proposal.selected === i}
                      onChange={() => setProposal((p) => ({ ...p, selected: i }))}
                    />
                    Suggestion {i + 1}
                  </span>
                  <p className="whitespace-pre-wrap text-xs text-slate-800">{value}</p>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                onClick={apply}
              >
                Apply suggestion
              </button>
              <button
                type="button"
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                onClick={() => setProposal(null)}
              >
                Discard
              </button>
            </div>
          </div>
        )}
        {undo && (
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            onClick={revert}
          >
            Undo last suggestion
          </button>
        )}
        {error && (
          <p role="alert" className="text-xs font-medium text-red-700">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
