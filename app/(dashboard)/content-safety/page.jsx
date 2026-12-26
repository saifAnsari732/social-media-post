"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, FileAudio, Image as ImageIcon, CheckCircle2, AlertCircle } from "lucide-react";
import ContentSafetyScanner from "../publisher/ContentSafetyScanner";
import { ListSkeleton } from "@/components/ui/Skeletons";

const noDestinations = [];

const referenceSlots = {
  logo: "Approved logo",
  product: "Product or packaging reference",
  visual: "Visual style reference"
};

const fieldClass =
  "w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3.5 py-2.5 text-[13px] text-[#17172E] outline-none focus:border-[#1D4ED8] focus:bg-white transition-all";

export default function ContentSafetyPage() {
  const [audio, setAudio] = useState(null);
  const [audioCaption, setAudioCaption] = useState("");
  const [brand, setBrand] = useState({ name: "", guidelines: "" });
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [isError, setIsError] = useState(false);
  const [reasons, setReasons] = useState({});
  const [canManage, setCanManage] = useState(false);
  const [colors, setColors] = useState("");
  const [assetBusy, setAssetBusy] = useState(null);
  const [credits, setCredits] = useState(null);
  const [creditPolicy, setCreditPolicy] = useState({ monthlyLimit: 0, quickCost: 1, fullCost: 3 });

  function showCredits(info) {
    if (!info) return;
    setCredits(info);
    const { monthlyLimit, quickCost, fullCost } = info;
    setCreditPolicy({ monthlyLimit, quickCost, fullCost });
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/content-safety", { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load scan history.");
        if (data.brand) {
          setBrand({ name: "", guidelines: "", ...data.brand });
          setColors((data.brand.identity?.colors || []).join(", "));
        }
        setCanManage(data.canManage);
        showCredits(data.credits);
        setReports(data.reports || []);
      } catch (error) {
        if (!controller.signal.aborted) {
          setIsError(true);
          setNotice(error.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    setIsError(false);
    try {
      const response = await fetch("/api/content-safety", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...brand,
          identity: {
            ...brand.identity,
            colors: colors
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean)
          },
          scanCredits: Object.fromEntries(
            Object.entries(creditPolicy).map(([key, value]) => [key, Number(value)])
          )
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save guidelines.");
      setNotice("Brand guidelines saved. New scans will use them.");
      const refreshed = await fetch("/api/copyright-scan?settings=1", { cache: "no-store" }).catch(() => null);
      if (refreshed?.ok) showCredits((await refreshed.json()).credits);
    } catch (error) {
      setIsError(true);
      setNotice(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function changeAsset(slot, file) {
    setAssetBusy(slot);
    setNotice("");
    setIsError(false);
    try {
      const form = new FormData();
      form.set("slot", slot);
      if (file) form.set("file", file);
      const response = await fetch(
        "/api/content-safety",
        file
          ? { method: "POST", body: form }
          : {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "remove_asset", slot })
            }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the reference image.");
      setBrand((current) => {
        const assets = { ...current.assets };
        if (data.asset) assets[slot] = data.asset;
        else delete assets[slot];
        return { ...current, assets };
      });
      setNotice(file ? "Reference image saved. New scans will use it." : "Reference image removed.");
    } catch (error) {
      setIsError(true);
      setNotice(error.message);
    } finally {
      setAssetBusy(null);
    }
  }

  async function review(fingerprint, decision) {
    setSaving(true);
    setNotice("");
    setIsError(false);
    try {
      const response = await fetch("/api/content-safety", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", fingerprint, decision, reason: reasons[fingerprint] })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this review.");
      setReports((current) =>
        current.map((item) =>
          item.report.fingerprint === fingerprint ? { ...item, review: data.review } : item
        )
      );
      setNotice("Review saved.");
    } catch (error) {
      setIsError(true);
      setNotice(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex items-center gap-3.5">
        <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Content Safety
          </h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Configure brand guidelines, upload visual references, scan standalone audio, and review media before publishing.
          </p>
        </div>
      </section>

      {/* Audio Scanner */}
      <section className="space-y-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
            <FileAudio className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold text-[#17172E]">Scan a standalone audio file</h2>
            <p className="text-xs text-[#667085]">WAV file up to 10 MB</p>
          </div>
        </div>
        <input
          type="file"
          aria-label="Select WAV audio to scan"
          accept=".wav,audio/wav"
          onChange={(event) => setAudio(event.target.files?.[0] || null)}
          className="block w-full text-xs text-[#667085] file:mr-4 file:rounded-xl file:border-0 file:bg-[#EFF6FF] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-[#1D4ED8] hover:file:bg-[#DBEAFE] cursor-pointer"
        />
        {audio && (
          <>
            <label className="grid gap-1 text-xs font-semibold text-[#667085]">
              Caption or context
              <textarea
                value={audioCaption}
                onChange={(event) => setAudioCaption(event.target.value)}
                className={fieldClass}
              />
            </label>
            <ContentSafetyScanner
              file={audio}
              title={audio.name}
              description={audioCaption}
              tags=""
              selectedIds={noDestinations}
              onCaptionChange={setAudioCaption}
              onScanComplete={(report) =>
                setReports((current) => {
                  const existing = current.find((item) => item.report.fingerprint === report.fingerprint);
                  return [
                    { ...existing, report, createdAt: existing?.createdAt || new Date().toISOString() },
                    ...current.filter((item) => item.report.fingerprint !== report.fingerprint)
                  ].slice(0, 30);
                })
              }
            />
          </>
        )}
      </section>

      {notice && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[13px] font-medium ${
            isError
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {isError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div>
          <span role="status" className="sr-only">
            Loading content safety…
          </span>
          <ListSkeleton rows={3} />
        </div>
      ) : (
        <>
          <form onSubmit={save} className="grid gap-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs">
            <h2 className="text-[16px] font-semibold text-[#17172E]">Brand guidelines</h2>
            <fieldset disabled={!canManage || saving} className="grid gap-4">
              <label className="grid gap-1 text-xs font-semibold text-[#667085]">
                Brand name
                <input
                  required
                  maxLength={150}
                  value={brand.name}
                  onChange={(event) => setBrand({ ...brand, name: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-[#667085]">
                Additional guidelines
                <textarea
                  required
                  rows={4}
                  maxLength={6000}
                  value={brand.guidelines}
                  onChange={(event) => setBrand({ ...brand, guidelines: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-[#667085]">
                Brand colors
                <input
                  value={colors}
                  onChange={(event) => setColors(event.target.value)}
                  placeholder="#124BB8, #F4D000"
                  maxLength={90}
                  className={fieldClass}
                />
              </label>
              {[
                ["typography", "Typography", 200],
                ["voice", "Brand voice", 300],
                ["restrictedClaims", "Claims to avoid", 1200]
              ].map(([field, label, maxLength]) => (
                <label key={field} className="grid gap-1 text-xs font-semibold text-[#667085]">
                  {label}
                  <input
                    value={brand.identity?.[field] || ""}
                    maxLength={maxLength}
                    className={fieldClass}
                    onChange={(event) =>
                      setBrand((current) => ({
                        ...current,
                        identity: { ...current.identity, [field]: event.target.value }
                      }))
                    }
                  />
                </label>
              ))}
              <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#17172E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(brand.requireApproval)}
                  onChange={(event) => setBrand({ ...brand, requireApproval: event.target.checked })}
                  className="h-4 w-4 accent-[#1D4ED8]"
                />
                Require content safety review before publishing or scheduling media
              </label>
              <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#17172E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(brand.specialistScanning)}
                  onChange={(event) => setBrand({ ...brand, specialistScanning: event.target.checked })}
                  className="h-4 w-4 accent-[#1D4ED8]"
                />
                Allow configured specialist providers to analyze uploaded media
              </label>
              {brand.requireApproval && brand.specialistScanning && (
                <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#17172E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(brand.requireFullScan)}
                    onChange={(event) => setBrand({ ...brand, requireFullScan: event.target.checked })}
                    className="h-4 w-4 accent-[#1D4ED8]"
                  />
                  Require Full Scan for media publishing approval
                </label>
              )}

              <div className="space-y-2 border-t border-[#F1F2F8] pt-4">
                <h3 className="text-[14px] font-semibold text-[#17172E]">Scan credits</h3>
                {credits && (
                  <p className="text-xs text-[#667085]">
                    {credits.remaining === null
                      ? "No monthly scan limit."
                      : `${credits.remaining} of ${credits.monthlyLimit} credits remaining for ${credits.period} UTC.`}
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ["monthlyLimit", "Monthly limit (0 for no limit)", 0, 5000],
                    ["quickCost", "Quick Scan cost", 1, 100],
                    ["fullCost", "Full Scan cost", 1, 100]
                  ].map(([key, label, min, max]) => (
                    <label key={key} className="grid gap-1 text-xs font-semibold text-[#667085]">
                      {label}
                      <input
                        type="number"
                        required
                        min={min}
                        max={max}
                        step={1}
                        value={creditPolicy[key]}
                        className={fieldClass}
                        onChange={(event) =>
                          setCreditPolicy((current) => ({ ...current, [key]: event.target.value }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              {canManage && (
                <button
                  type="submit"
                  disabled={saving}
                  className="w-fit rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                >
                  {saving ? "Saving…" : "Save guidelines"}
                </button>
              )}
            </fieldset>
          </form>

          <section className="space-y-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-[16px] font-semibold text-[#17172E]">Brand reference images</h2>
            </div>
            {canManage && <p className="text-xs text-[#667085]">JPEG, PNG, or WebP up to 512 KB per reference.</p>}
            <div className="grid gap-4 sm:grid-cols-3">
              {Object.entries(referenceSlots).map(([slot, label]) => {
                const asset = brand.assets?.[slot];
                return (
                  <div key={slot} className="min-w-0 space-y-2.5 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4 text-xs">
                    <h3 className="font-semibold text-[#17172E]">{label}</h3>
                    {asset ? (
                      <>
                        <img
                          src={`/api/content-safety?asset=${slot}&v=${encodeURIComponent(asset.uploadedAt || "")}`}
                          alt={label}
                          className="h-24 w-full rounded-lg bg-white border border-[#E9EAF3] object-contain"
                        />
                        <p className="truncate text-[#667085]">{asset.name}</p>
                      </>
                    ) : (
                      <p className="text-[#98A2B3]">No image added</p>
                    )}
                    {canManage && (
                      <>
                        <label className="block font-medium text-[#1D4ED8] cursor-pointer">
                          {asset ? "Replace image" : "Upload image"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={Boolean(assetBusy)}
                            className="mt-1 block w-full text-xs text-[#667085]"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (file) void changeAsset(slot, file);
                            }}
                          />
                        </label>
                        {asset && (
                          <button
                            type="button"
                            className="text-rose-600 font-semibold hover:underline cursor-pointer"
                            disabled={Boolean(assetBusy)}
                            onClick={() => changeAsset(slot, null)}
                          >
                            Remove image
                          </button>
                        )}
                      </>
                    )}
                    {assetBusy === slot && (
                      <p role="status" className="text-[#1D4ED8] font-medium">
                        Updating reference…
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs">
            <h2 className="text-[16px] font-semibold text-[#17172E]">Recent scans</h2>
            {!reports.length && (
              <p className="text-xs text-[#667085]">Run a scan in the post composer to see it here.</p>
            )}
            {reports.map(({ report, createdAt, review: recordedReview }) => (
              <details
                key={report.fingerprint}
                className="rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] p-4 text-xs"
              >
                <summary className="cursor-pointer font-semibold text-[#17172E]">
                  {new Date(createdAt).toLocaleString()} ·{" "}
                  {report.mode === "full" ? "Full Scan" : report.mode === "quick" ? "Quick Scan" : "Scan"} ·{" "}
                  {report.score === null ? "Score unavailable" : `${report.score}/100`}{" "}
                  {report.reviewRequired && "· Review needed"}
                </summary>
                <div className="mt-3 space-y-2">
                  {report.checks.map((check) => (
                    <div key={check.label} className="rounded-lg bg-white border border-[#E9EAF3] p-3">
                      <p>
                        <strong>{check.label}</strong> · {check.status}
                        {check.source && ` · ${check.source}`}
                        {check.evidence && ` · ${check.evidence}`}
                        {check.suggestion && ` · ${check.suggestion}`}
                      </p>
                      {check.links?.map((url, index) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mr-3 text-[#1D4ED8] underline"
                        >
                          Match {index + 1}
                        </a>
                      ))}
                    </div>
                  ))}
                  {recordedReview && (
                    <p className="font-semibold text-[#1D4ED8]">
                      {recordedReview.decision === "approved" ? "Approved" : "Changes requested"} ·{" "}
                      {recordedReview.reason}
                    </p>
                  )}
                  {canManage && (
                    <>
                      <label className="mt-2 grid gap-1 font-semibold text-[#667085]">
                        Review reason
                        <textarea
                          maxLength={1000}
                          value={reasons[report.fingerprint] || ""}
                          className={fieldClass}
                          onChange={(event) =>
                            setReasons((current) => ({ ...current, [report.fingerprint]: event.target.value }))
                          }
                        />
                      </label>
                      <div className="mt-2 flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          disabled={
                            saving ||
                            !reasons[report.fingerprint]?.trim() ||
                            (report.score !== null && report.score < 40)
                          }
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
                          onClick={() => review(report.fingerprint, "approved")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={saving || !reasons[report.fingerprint]?.trim()}
                          className="rounded-xl border border-[#DCE4F0] bg-white hover:bg-rose-50 text-[#17172E] hover:text-rose-700 font-semibold px-3.5 py-1.5 disabled:opacity-50 cursor-pointer"
                          onClick={() => review(report.fingerprint, "changes_requested")}
                        >
                          Request changes
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </details>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
