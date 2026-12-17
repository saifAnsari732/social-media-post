"use client";

import { useEffect,useState } from "react";
import { cropImageGeometry } from "@/lib/contentSafetyCrop.mjs";

async function createJpeg(blob,fix,position) {
  const image = await createImageBitmap(blob);
  try {
    const crop = cropImageGeometry(image.width,image.height,fix,position);
    if (!crop) throw new Error("This image is too small to crop at the suggested ratio.");
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const context = canvas.getContext("2d",{ alpha:false });
    if (!context) throw new Error("Image editing is unavailable in this browser.");
    context.fillStyle = "#ffffff";
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,crop.x,crop.y,crop.sourceWidth,crop.sourceHeight,0,0,canvas.width,canvas.height);
    const jpeg = await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.92));
    if (jpeg?.type !== "image/jpeg") throw new Error("Could not create a JPEG preview.");
    return { jpeg,width:crop.width,height:crop.height };
  } finally {
    image.close();
  }
}

export default function ImageCropSuggestion({ file,source,fix,onReplace }) {
  const [open,setOpen] = useState(false);
  const [position,setPosition] = useState(50);
  const [preview,setPreview] = useState(null);
  const [error,setError] = useState("");
  const [saving,setSaving] = useState(false);

  useEffect(()=>{
    if (!open) return;
    const controller = new AbortController();
    let previewUrl;
    setPreview(null);
    setError("");
    async function prepare() {
      try {
        let original = file;
        if (!original && /^https:\/\//i.test(source || "")) {
          const response = await fetch(source,{ credentials:"omit",redirect:"error",signal:controller.signal });
          if (!response.ok) throw new Error("Could not load the original image.");
          original = await response.blob();
        }
        if (!original) throw new Error("Choose an image before cropping.");
        const result = await createJpeg(original,fix,position);
        if (controller.signal.aborted) return;
        previewUrl = URL.createObjectURL(result.jpeg);
        setPreview({ ...result,url:previewUrl,position });
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem.message || "Could not preview the crop.");
      }
    }
    void prepare();
    return ()=>{
      controller.abort();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  },[open,file,source,fix,position]);

  async function apply() {
    if (!preview || preview.position !== position || saving) return;
    setSaving(true);
    setError("");
    try {
      const name = (file?.name || "instagram-image").replace(/\.[^.]+$/,"");
      await onReplace(new File([preview.jpeg],`${name}-instagram.jpg`,{ type:"image/jpeg" }),{ file,source });
      setOpen(false);
    } catch (problem) {
      setError(problem.message || "Could not upload the revised image.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="mt-2 rounded-lg border border-indigo-100 p-3">
    <button type="button" className="font-medium text-indigo-700 underline" disabled={saving} onClick={()=>setOpen(value=>!value)}>
      {open ? "Close image preview" : "Preview Instagram image fix"}
    </button>
    {open && <div className="mt-3 space-y-2">
      {fix.widthUnits > 0 && <label className="grid gap-1">
        Crop position
        <input type="range" min="0" max="100" value={position} disabled={saving} onChange={event=>setPosition(Number(event.target.value))} />
      </label>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!preview && !error && <p role="status">Preparing preview…</p>}
      {preview && <>
        <img src={preview.url} alt="Proposed Instagram crop" className="max-h-56 w-full rounded-md bg-slate-100 object-contain" />
        <p className="text-slate-600">{preview.width} × {preview.height} px · JPEG</p>
        <button type="button" className="rounded-lg border border-indigo-200 px-3 py-2 font-semibold text-indigo-700"
          disabled={saving || preview.position !== position} onClick={apply}>{saving ? "Uploading…" : "Apply and rescan"}</button>
      </>}
    </div>}
  </div>;
}
