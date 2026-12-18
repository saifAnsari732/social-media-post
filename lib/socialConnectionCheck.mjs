import { version } from "./social/meta.mjs";

export async function checkSocialConnection(account, fetcher = fetch) {
  const { platform, accessToken } = account;
  if (!["youtube", "facebook", "instagram"].includes(platform)) return "unsupported";
  if (!accessToken) return "reconnect";
  const destination = String(platform === "facebook"
    ? account.pageId || account.providerAccountId || ""
    : platform === "instagram"
      ? account.igUserId || account.providerAccountId || ""
      : account.providerAccountId || "");
  let endpoint;
  if (platform === "youtube") {
    if (!/^UC[A-Za-z0-9_-]{22}$/.test(destination)) return "reconnect";
    endpoint = "https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&maxResults=50";
  } else {
    if (!/^\d+$/.test(destination)) return "reconnect";
    endpoint = "https://graph.facebook.com/" + version() + "/" + destination + "?fields=id";
  }
  try {
    const response = await fetcher(endpoint, {
      headers: { Authorization: "Bearer " + accessToken },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || data.error?.code === 190) return "reconnect";
    if (response.status === 403) return "permission";
    if (!response.ok) return "unavailable";
    const matched = platform === "youtube"
      ? Array.isArray(data.items) && data.items.some(item => item.id === destination)
      : String(data.id || "") === destination;
    return matched ? "reachable" : "mismatch";
  } catch {
    return "unavailable";
  }
}
