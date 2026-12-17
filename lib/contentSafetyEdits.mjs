const MAX_EXCERPT = 600;

export function previewCaptionEdit(caption,edit) {
  if (typeof caption !== "string" || typeof edit?.original !== "string" || typeof edit.replacement !== "string") return null;
  const { original,replacement } = edit;
  if (!original.trim() || original.length > MAX_EXCERPT || replacement.length > MAX_EXCERPT ||
    original === replacement || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(replacement)) return null;
  const start = caption.indexOf(original);
  if (start === -1 || caption.indexOf(original,start+1) !== -1) return null;
  return caption.slice(0,start) + replacement + caption.slice(start+original.length);
}

export function extractCaptionEdit(kind,finding,caption) {
  if (!["brand","claims","safety"].includes(kind) || !Number.isFinite(finding?.risk) || finding.risk < 30) return null;
  const edit = finding.captionEdit;
  return previewCaptionEdit(caption,edit) === null ? null : { original:edit.original,replacement:edit.replacement };
}
