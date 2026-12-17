"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { previewCaptionEdit } from "@/lib/contentSafetyEdits.mjs";
import ImageCropSuggestion from "./ImageCropSuggestion";

async function getScanSettings(signal) {
  const response = await fetch("/api/copyright-scan?settings=1",{ signal,cache:"no-store" });
  return response.ok ? response.json() : null;
}

async function waitForScan(jobId,signal,onStatus) {
  const deadline = Date.now()+12*60_000;
  while (Date.now()<deadline) {
    await new Promise(resolve=>setTimeout(resolve,2500));
    signal.throwIfAborted();
    const response = await fetch(`/api/copyright-scan?job=${encodeURIComponent(jobId)}`,{ signal,cache:"no-store" });
    const data = await response.json();
    if (!response.ok || data.status === "failed") throw new Error(data.error || "Scan failed.");
    if (data.status === "completed") return data.report;
    onStatus(data.status);
  }
  throw new Error("The scan is still running. Completed reports appear in scan history.");
}

export default function ContentSafetyScanner({ file, filePreview, title, description, tags, selectedIds, onCaptionChange,onMediaReplace,onScanComplete }) {
  const [state, setState] = useState({});
  const [settings,setSettings] = useState({});
  const [appliedEdit,setAppliedEdit] = useState(null);
  const request = useRef(null);
  const latest = useRef(null);
  const context = JSON.stringify([filePreview, title, description, tags, [...selectedIds].sort()]);
  const hostedMedia = /^https:\/\//i.test(filePreview || "");
  latest.current = { file, context, title:title || "Social Post", description, tags, selectedIds, mediaUrl:hostedMedia ? filePreview : null };
  const fresh = state.context === context && state.file === file;

  function applyEdit(edit) {
    if (!fresh || !state.report || typeof onCaptionChange !== "function") return;
    const revised = previewCaptionEdit(description,edit);
    if (revised === null) return;
    onCaptionChange(current => current === description ? revised : current);
    setAppliedEdit({ before:description,after:revised,file,media:filePreview });
  }

  async function scan(mode = "quick") {
    const input = latest.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState({ file:input.file, context:input.context, running:true,mode });
    try {
      const body = new FormData();
      body.set("mode",mode);
      if (input.mediaUrl) body.set("mediaUrl",input.mediaUrl);
      else if (input.file) body.set("file",input.file);
      for (const field of ["title","description","tags"]) body.set(field,input[field] || "");
      for (const id of input.selectedIds) body.append("accountId",String(id));
      const response = await fetch("/api/copyright-scan",{ method:"POST",body,signal:controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Scan unavailable.");
      const report = response.status === 202
        ? await waitForScan(data.jobId,controller.signal,jobStatus=>setState({
          file:input.file,context:input.context,running:true,jobStatus,mode
        }))
        : data;
      if (!controller.signal.aborted) {
        setState({ file:input.file, context:input.context, report });
        onScanComplete?.(report);
      }
    } catch (error) {
      if (!controller.signal.aborted) setState({ file:input.file, context:input.context, error:error.message });
    } finally {
      if (!controller.signal.aborted) {
        const updated = await getScanSettings(controller.signal).catch(()=>null);
        if (updated && !controller.signal.aborted) setSettings(updated);
      }
    }
  }

  useEffect(() => {
    if (file && hostedMedia) void scan();
    return () => request.current?.abort();
  },[file,filePreview]);

  useEffect(() => {
    const controller = new AbortController();
    getScanSettings(controller.signal)
      .then(result=>{ if (result && !controller.signal.aborted) setSettings(result); })
      .catch(()=>{});
    return () => controller.abort();
  },[]);

  const canScan = Boolean(hostedMedia || file || title?.trim() || description?.trim() || tags?.trim());
  const report = fresh ? state.report : null;
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Content Safety Scanner</h3>
        <Link href="/content-safety" className="text-xs font-medium text-indigo-700">History and brand settings</Link>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!canScan || (fresh && state.running)}
            className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50" onClick={()=>scan("quick")}>
            Quick Scan
          </button>
          {settings.fullEnabled && (file || hostedMedia) && <button type="button" disabled={fresh && state.running}
            className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" onClick={()=>scan("full")}>
            Full Scan
          </button>}
        </div>
      </div>
      {fresh && state.running && <p role="status" className="text-sm">{state.mode === "full" ? "Full Scan" : "Quick Scan"} {state.jobStatus === "queued" ? "queued…" : "running…"}</p>}
      {settings.fullRequired && (file || hostedMedia) && <p className="text-sm text-slate-600">This workspace requires Full Scan before publishing media.</p>}
      {Number.isFinite(settings.credits?.remaining) && <p className="text-sm text-slate-600">
        {settings.credits.remaining} scan credits left this month · Quick Scan {settings.credits.quickCost}
        {settings.fullEnabled && ` · Full Scan ${settings.credits.fullCost}`}. Cached reports use no additional credits.
      </p>}
      {!fresh && state.report && <p role="status" className="text-sm text-amber-800">The post changed. Run a new scan to review this version.</p>}
      {appliedEdit && appliedEdit.file === file && appliedEdit.media === filePreview && appliedEdit.after === description &&
        <p className="text-sm text-slate-700">
          Caption edit applied.{" "}
          <button type="button" className="text-indigo-700 underline" onClick={()=>{
            onCaptionChange(current => current === appliedEdit.after ? appliedEdit.before : current);
            setAppliedEdit(null);
          }}>Undo caption edit</button>
        </p>}
      {fresh && state.error && <p role="alert" className="text-sm text-rose-700">{state.error}</p>}
      {report && <>
        <p className="text-sm font-medium text-indigo-700">{report.mode === "full" ? "Full Scan" : "Quick Scan"}</p>
        <p role="status" className="text-sm font-semibold">{report.score === null ? "Score unavailable" : `Safety score for completed checks ${report.score}/100`}</p>
        {report.coverage && <p className="text-sm text-slate-600">{report.coverage.completed} of {report.coverage.total} applicable checks completed</p>}
        {report.reviewRequired && <p className="text-sm text-amber-800">{report.review === "approved" ? "Reviewer approved this version." : "Review flagged or unavailable checks before publishing."}</p>}
        <dl className="divide-y divide-slate-100 text-sm">
          {report.checks.map(check => <div key={check.label} className="py-2">
            <dt className="font-medium">{check.label}</dt>
            <dd className="text-slate-600">{check.status}{check.source && ` · ${check.source}`}{Number.isFinite(check.risk) && ` · Risk ${check.risk}/100`}</dd>
            {check.evidence && <dd>{check.evidence}</dd>}
            {check.suggestion && <dd className="text-slate-600">{check.suggestion}</dd>}
            {check.imageFix && onMediaReplace && (file || hostedMedia) && <dd>
              <ImageCropSuggestion file={file} source={filePreview} fix={check.imageFix} onReplace={onMediaReplace} />
            </dd>}
            {onCaptionChange && previewCaptionEdit(description,check.captionEdit) !== null && <dd className="mt-2">
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer font-medium text-indigo-700">Preview caption edit</summary>
                <p className="mt-2 font-medium">Current wording</p>
                <p className="whitespace-pre-wrap break-words text-slate-700">{check.captionEdit.original}</p>
                <p className="mt-2 font-medium">Suggested wording</p>
                <p className="whitespace-pre-wrap break-words text-slate-700">{check.captionEdit.replacement || "Remove this excerpt."}</p>
                <button type="button" className="mt-3 rounded-lg border border-indigo-200 px-3 py-2 font-semibold text-indigo-700"
                  onClick={()=>applyEdit(check.captionEdit)}>Apply caption edit</button>
              </details>
            </dd>}
            {check.links?.length > 0 && <dd>{check.links.map((url,index)=><a key={url} href={url} target="_blank" rel="noopener noreferrer" className="mr-3 text-indigo-700 underline">Match {index+1}</a>)}</dd>}
          </div>)}
        </dl>
      </>}
    </section>
  );
}
