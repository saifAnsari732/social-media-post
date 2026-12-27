const mediaTypes = /^(?:image\/(?:jpe?g|png|webp|gif)|video\/(?:mp4|quicktime|webm|x-msvideo|x-m4v|x-matroska))$/i;
const maxBytes = 100 * 1024 * 1024;

export function mediaUploadError(file, url, env = process.env) {
  if (url && typeof url !== "string") return { status: 400, error: "Invalid media URL." };
  if (file) {
    if (typeof file.arrayBuffer !== "function" || !mediaTypes.test(file.type) ||
        !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes)
      return { status: 400, error: "Select a supported image or video up to 100 MB." };
  } else if (url?.startsWith("data:")) {
    const header = url.slice(0, 64).match(/^data:([^;,]+);base64,/);
    if (!header || !mediaTypes.test(header[1]) || url.length <= header[0].length ||
        url.length > Math.ceil(maxBytes / 3) * 4 + header[0].length ||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(url.slice(header[0].length)))
      return { status: 400, error: "Invalid image or video data." };
  } else {
    if (url && !/^https?:\/\//i.test(url)) return { status: 400, error: "Invalid media URL." };
    return null;
  }
  if (!env.IMAGEKIT_PRIVATE_KEY || !(env.IMAGEKIT_PUBLIC_KEY || env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY) ||
      !(env.IMAGEKIT_URL_ENDPOINT || env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT))
    return { status: 503, error: "Media storage is unavailable. The post was not saved or published." };
  return null;
}

const TEXT_ONLY_PLATFORMS = new Set(["gmb", "facebook", "linkedin", "twitter", "threads"]);

export function allowsTextOnly(accounts, ids) {
  return ids.length > 0 && ids.every(id =>
    accounts.some(a => String(a._id) === String(id) && TEXT_ONLY_PLATFORMS.has(String(a.platform || "").toLowerCase()))
  );
}
