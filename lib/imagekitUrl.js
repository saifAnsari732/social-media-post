export function formatImageKitUrl(url, isVideo = false) {
  if (!url || typeof url !== "string") return url;
  const isVid =
    isVideo ||
    Boolean(url.match(/\.(mp4|mov|webm|avi|m4v|mkv|3gp)(\?|$)/i)) ||
    url.includes("/videos/");
  if (isVid && url.includes("ik.imagekit.io") && !url.includes("tr:orig-true")) {
    return url.replace(/(ik\.imagekit\.io\/[^/]+)\//, "$1/tr:orig-true/");
  }
  return url;
}
