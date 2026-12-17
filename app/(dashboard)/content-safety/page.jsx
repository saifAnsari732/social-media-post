"use client";

import { useEffect, useState } from "react";
import ContentSafetyScanner from "../publisher/ContentSafetyScanner";

const noDestinations = [];

const referenceSlots = {
  logo:"Approved logo",
  product:"Product or packaging reference",
  visual:"Visual style reference"
};

export default function ContentSafetyPage() {
  const [audio,setAudio] = useState(null);
  const [audioCaption,setAudioCaption] = useState("");
  const [brand,setBrand] = useState({ name:"",guidelines:"" });
  const [reports,setReports] = useState([]);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const [reasons,setReasons] = useState({});
  const [canManage,setCanManage] = useState(false);
  const [colors,setColors] = useState("");
  const [assetBusy,setAssetBusy] = useState(null);
  const [credits,setCredits] = useState(null);
  const [creditPolicy,setCreditPolicy] = useState({ monthlyLimit:0,quickCost:1,fullCost:3 });

  function showCredits(info) {
    if (!info) return;
    setCredits(info);
    const { monthlyLimit,quickCost,fullCost } = info;
    setCreditPolicy({ monthlyLimit,quickCost,fullCost });
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/content-safety",{ signal:controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load scan history.");
        if (data.brand) {
          setBrand({ name:"",guidelines:"",...data.brand });
          setColors((data.brand.identity?.colors || []).join(", "));
        }
        setCanManage(data.canManage);
        showCredits(data.credits);
        setReports(data.reports);
      } catch (error) {
        if (!controller.signal.aborted) setNotice(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  },[]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch("/api/content-safety",{ method:"PUT",headers:{ "Content-Type":"application/json" },body:JSON.stringify({
        ...brand,identity:{ ...brand.identity,colors:colors.split(",").map(value=>value.trim()).filter(Boolean) },
        scanCredits:Object.fromEntries(Object.entries(creditPolicy).map(([key,value])=>[key,Number(value)]))
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save guidelines.");
      setNotice("Brand guidelines saved. New scans will use them.");
      const refreshed = await fetch("/api/copyright-scan?settings=1",{ cache:"no-store" }).catch(()=>null);
      if (refreshed?.ok) showCredits((await refreshed.json()).credits);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function changeAsset(slot,file) {
    setAssetBusy(slot);
    setNotice("");
    try {
      const form = new FormData();
      form.set("slot",slot);
      if (file) form.set("file",file);
      const response = await fetch("/api/content-safety",file ? { method:"POST",body:form } : {
        method:"PUT",headers:{ "Content-Type":"application/json" },body:JSON.stringify({ action:"remove_asset",slot })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the reference image.");
      setBrand(current=>{
        const assets = { ...current.assets };
        if (data.asset) assets[slot] = data.asset;
        else delete assets[slot];
        return { ...current,assets };
      });
      setNotice(file ? "Reference image saved. New scans will use it." : "Reference image removed.");
    } catch (error) {
      setNotice(error.message);
    } finally { setAssetBusy(null); }
  }

  async function review(fingerprint,decision) {
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch("/api/content-safety",{
        method:"PUT",headers:{ "Content-Type":"application/json" },
        body:JSON.stringify({ action:"review",fingerprint,decision,reason:reasons[fingerprint] })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this review.");
      setReports(current => current.map(item => item.report.fingerprint === fingerprint ? { ...item,review:data.review } : item));
      setNotice("Review saved.");
    } catch (error) {
      setNotice(error.message);
    } finally { setSaving(false); }
  }

  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <h1 className="text-2xl font-semibold">Content safety</h1>
    <section className="space-y-3 rounded-xl border bg-white p-5">
      <h2 className="font-semibold">Scan a standalone audio file</h2>
      <label className="grid gap-1 text-sm">WAV file up to 10 MB
        <input type="file" accept=".wav,audio/wav" onChange={event=>setAudio(event.target.files?.[0] || null)} />
      </label>
      {audio && <>
        <label className="grid gap-1 text-sm">Caption or context
          <textarea value={audioCaption} onChange={event=>setAudioCaption(event.target.value)} className="rounded-lg border p-2" />
        </label>
        <ContentSafetyScanner file={audio} title={audio.name} description={audioCaption} tags="" selectedIds={noDestinations}
          onCaptionChange={setAudioCaption} onScanComplete={report=>setReports(current=>{
            const existing = current.find(item=>item.report.fingerprint === report.fingerprint);
            return [{ ...existing,report,createdAt:existing?.createdAt || new Date().toISOString() },
              ...current.filter(item=>item.report.fingerprint !== report.fingerprint)].slice(0,30);
          })} />
      </>}
    </section>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {loading ? <p role="status">Loading content safety…</p> : <>
      <form onSubmit={save} className="grid gap-3 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Brand guidelines</h2>
        <fieldset disabled={!canManage || saving} className="grid gap-3">
        <label className="grid gap-1 text-sm">Brand name<input required maxLength={150} value={brand.name} onChange={event=>setBrand({ ...brand,name:event.target.value })} className="rounded-lg border p-2" /></label>
        <label className="grid gap-1 text-sm">Additional guidelines
          <textarea required rows={5} maxLength={6000} value={brand.guidelines} onChange={event=>setBrand({ ...brand,guidelines:event.target.value })} className="rounded-lg border p-2" />
        </label>
        <label className="grid gap-1 text-sm">Brand colors
          <input value={colors} onChange={event=>setColors(event.target.value)} placeholder="#124BB8, #F4D000" maxLength={90} className="rounded-lg border p-2" />
        </label>
        {[["typography","Typography",200],["voice","Brand voice",300],["restrictedClaims","Claims to avoid",1200]].map(([field,label,maxLength])=>
          <label key={field} className="grid gap-1 text-sm">{label}
            <input value={brand.identity?.[field] || ""} maxLength={maxLength} className="rounded-lg border p-2"
              onChange={event=>setBrand(current=>({ ...current,identity:{ ...current.identity,[field]:event.target.value } }))} />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(brand.requireApproval)} onChange={event=>setBrand({ ...brand,requireApproval:event.target.checked })} />
          Require content safety review before publishing or scheduling media
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(brand.specialistScanning)} onChange={event=>setBrand({ ...brand,specialistScanning:event.target.checked })} />
          Allow configured specialist providers to analyze uploaded media
        </label>
        {brand.requireApproval && brand.specialistScanning && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(brand.requireFullScan)} onChange={event=>setBrand({ ...brand,requireFullScan:event.target.checked })} />
          Require Full Scan for media publishing approval
        </label>}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <h3 className="font-medium">Scan credits</h3>
          {credits && <p className="text-sm text-slate-600">{credits.remaining === null ? "No monthly scan limit." : `${credits.remaining} of ${credits.monthlyLimit} credits remaining for ${credits.period} UTC.`}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            {[["monthlyLimit","Monthly limit (0 for no limit)",0,5000],["quickCost","Quick Scan cost",1,100],["fullCost","Full Scan cost",1,100]].map(([key,label,min,max])=>
              <label key={key} className="grid gap-1 text-sm">{label}
                <input type="number" required min={min} max={max} step={1} value={creditPolicy[key]}
                  className="rounded-lg border p-2" onChange={event=>setCreditPolicy(current=>({ ...current,[key]:event.target.value }))} />
              </label>
            )}
          </div>
        </div>
        {canManage && <button disabled={saving} className="w-fit rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving…" : "Save guidelines"}</button>}
        </fieldset>
      </form>
      <section className="space-y-3 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Brand reference images</h2>
        {canManage && <p className="text-sm text-slate-600">JPEG, PNG, or WebP up to 512 KB per reference.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          {Object.entries(referenceSlots).map(([slot,label])=>{
            const asset = brand.assets?.[slot];
            return <div key={slot} className="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
              <h3 className="font-medium">{label}</h3>
              {asset ? <>
                <img src={`/api/content-safety?asset=${slot}&v=${encodeURIComponent(asset.uploadedAt || "")}`} alt={label}
                  className="h-24 w-full rounded-md bg-slate-50 object-contain" />
                <p className="truncate text-slate-600">{asset.name}</p>
              </> : <p className="text-slate-600">No image added</p>}
              {canManage && <>
                <label className="block">{asset ? "Replace image" : "Upload image"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(assetBusy)} className="mt-1 block w-full text-xs"
                    onChange={event=>{ const file = event.target.files?.[0];event.target.value = "";if (file) void changeAsset(slot,file); }} />
                </label>
                {asset && <button type="button" className="text-indigo-700 underline" disabled={Boolean(assetBusy)} onClick={()=>changeAsset(slot,null)}>Remove image</button>}
              </>}
              {assetBusy === slot && <p role="status">Updating reference…</p>}
            </div>;
          })}
        </div>
      </section>
      <section className="space-y-3 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Recent scans</h2>
        {!reports.length && <p className="text-sm text-slate-600">Run a scan in the post composer to see it here.</p>}
        {reports.map(({ report,createdAt,review:recordedReview }) => <details key={report.fingerprint} className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer">{new Date(createdAt).toLocaleString()} · {report.mode === "full" ? "Full Scan" : report.mode === "quick" ? "Quick Scan" : "Scan"} · {report.score === null ? "Score unavailable" : `${report.score}/100`} {report.reviewRequired && "· Review needed"}</summary>
          {report.checks.map(check=><div className="mt-2" key={check.label}>
            <p><strong>{check.label}</strong> · {check.status}{check.source && ` · ${check.source}`}{check.evidence && ` · ${check.evidence}`}{check.suggestion && ` · ${check.suggestion}`}</p>
            {check.links?.map((url,index)=><a key={url} href={url} target="_blank" rel="noopener noreferrer" className="mr-3 text-indigo-700 underline">Match {index+1}</a>)}
          </div>)}
          {recordedReview && <p className="mt-3">{recordedReview.decision === "approved" ? "Approved" : "Changes requested"} · {recordedReview.reason}</p>}
          {canManage && <><label className="mt-3 grid gap-1">Review reason
            <textarea maxLength={1000} value={reasons[report.fingerprint] || ""} className="rounded-lg border p-2"
              onChange={event=>setReasons(current=>({ ...current,[report.fingerprint]:event.target.value }))} />
          </label>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" disabled={saving || !reasons[report.fingerprint]?.trim() || (report.score !== null && report.score < 40)}
              className="rounded-lg border px-3 py-1 disabled:opacity-50" onClick={()=>review(report.fingerprint,"approved")}>Approve</button>
            <button type="button" disabled={saving || !reasons[report.fingerprint]?.trim()}
              className="rounded-lg border px-3 py-1 disabled:opacity-50" onClick={()=>review(report.fingerprint,"changes_requested")}>Request changes</button>
          </div></>}
        </details>)}
      </section>
    </>}
  </main>;
}
