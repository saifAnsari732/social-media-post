"use client";
import { useState } from "react";

const fields = [
  ["objective", "Campaign objective", "Awareness, leads or engagement"],
  ["audience", "Target audience", "Who should this reach?"],
  ["language", "Language", "e.g. Hindi or English"],
  ["keywords", "Keywords", "Terms to include"],
  ["offer", "Offer or call to action", "Use approved offer details"]
];

export default function CreativeBrief({ value, onChange, image, onImageChange }) {
  const [error, setError] = useState("");
  function selectImage(file) {
    setError(""); onImageChange(null);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 3 * 1024 * 1024) {
      setError("Choose a JPEG, PNG or WebP image up to 3 MB."); return;
    }
    const reader = new FileReader();
    reader.onload = () => onImageChange(String(reader.result));
    reader.onerror = () => setError("Could not read the image.");
    reader.readAsDataURL(file);
  }
  return <details className="rounded-xl border border-slate-200 bg-white p-3">
    <summary className="cursor-pointer text-sm font-semibold text-slate-800">Creative brief · optional</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {fields.map(([key, label, hint]) => <label key={key} className="text-sm text-slate-700">{label}
        <input className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" value={value[key] || ""}
          maxLength={300} placeholder={hint} onChange={e => onChange({ ...value, [key]: e.target.value })}/>
      </label>)}
      <div className="space-y-2 sm:col-span-2">
        <label className="block text-sm text-slate-700">Approved image context
          <input className="mt-1 block w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { selectImage(e.target.files?.[0]); e.target.value = ""; }}/>
        </label>
        <p className="text-xs text-slate-600">Optional. Generate sends this image to your selected AI provider. Maximum 3 MB.</p>
        {image && <div className="flex items-center gap-3"><img src={image} alt="Selected AI context" className="h-14 w-14 rounded object-cover"/>
          <button type="button" className="pf-button pf-secondary" onClick={() => onImageChange(null)}>Remove image</button></div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
    </div>
  </details>;
}
