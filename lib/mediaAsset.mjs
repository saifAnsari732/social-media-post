export function verifiedMediaType(file, fileId, folder) {
  const ext = String(file?.name || "").match(/\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i)?.[1]?.toLowerCase();
  if (!ext) return null;
  const type = ["mp4", "mov", "webm"].includes(ext) ? "video" : "image";
  if (file.fileId !== fileId || file.isPrivateFile || file.fileType !== (type === "image" ? "image" : "non-image") ||
      !String(file.filePath || "").startsWith(folder + "/") || !Number.isFinite(file.size) ||
      file.size <= 0 || file.size > 100 * 1024 * 1024) return null;
  try { if (new URL(file.url).protocol !== "https:") return null; } catch { return null; }
  return type;
}
