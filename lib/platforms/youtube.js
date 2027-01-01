import { googleChannelClient } from "../providerConfig.mjs";
import { updateAccountTokens } from "../db";

export async function postToYouTube({ 
  accessToken, 
  refreshToken, 
  accountId, 
  account,
  platform, 
  providerAccountId, 
  name, 
  videoBuffer, 
  title, 
  description, 
  tags,
  youtubeFormat = "auto",
  privacyStatus = "public",
  madeForKids = false,
  categoryId = "22"
}) {
  if (!videoBuffer || videoBuffer.length === 0) {
    throw new Error("YouTube video buffer is missing or empty. Please ensure video uploaded successfully.");
  }
  if (!accessToken) {
    throw new Error("YouTube Access Token is missing. Please reconnect your YouTube channel.");
  }

  // Format Title and Description based on YouTube Shorts vs Standard Video
  let finalTitle = (title || "YouTube Video").trim();
  let finalDescription = (description || "").trim();
  let finalTags = Array.isArray(tags) ? [...tags] : (typeof tags === "string" ? tags.split(",").map(t => t.trim()).filter(Boolean) : []);

  if (youtubeFormat === "shorts") {
    // Force Shorts: Guarantee #Shorts is present in title or description and tags
    if (!finalTitle.toLowerCase().includes("#shorts") && !finalDescription.toLowerCase().includes("#shorts")) {
      finalTitle = `${finalTitle} #Shorts`.trim();
    }
    if (!finalTags.some(t => t.toLowerCase() === "shorts")) {
      finalTags.push("Shorts", "YouTubeShorts");
    }
  } else if (youtubeFormat === "standard") {
    // Explicit standard long-form: remove #Shorts hashtag
    finalTitle = finalTitle.replace(/#shorts/gi, "").trim();
  } else {
    // Auto-detect mode: if title or description includes #shorts, add tag
    if (finalTitle.toLowerCase().includes("#shorts") || finalDescription.toLowerCase().includes("#shorts")) {
      if (!finalTags.some(t => t.toLowerCase() === "shorts")) {
        finalTags.push("Shorts", "YouTubeShorts");
      }
    }
  }

  // YouTube allows max 100 characters in video title
  if (finalTitle.length > 100) {
    finalTitle = finalTitle.slice(0, 97) + "...";
  }

  let currentToken = accessToken;

  // Helper to attempt upload
  async function attemptUpload(token) {
    const initRes = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Upload-Content-Type": "video/*",
          "X-Upload-Content-Length": videoBuffer.length.toString()
        },
        body: JSON.stringify({
          snippet: { 
            title: finalTitle, 
            description: finalDescription,
            categoryId: categoryId || "22",
            ...(finalTags && finalTags.length > 0 ? { tags: finalTags } : {})
          },
          status: { 
            privacyStatus: privacyStatus || "public",
            selfDeclaredMadeForKids: Boolean(madeForKids)
          }
        })
      }
    );

    if (initRes.status === 401) {
      return { status: 401 }; // Unauthorized, needs refresh
    }

    if (!initRes.ok) {
      throw new Error(`YouTube init failed: ${await initRes.text()}`);
    }

    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) {
      throw new Error("YouTube did not return a resumable upload location.");
    }
    let uploadRes;
    try {
      uploadRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "video/*" },
        body: videoBuffer,
        signal: AbortSignal.timeout(60000)
      });
    } catch (err) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError") {
        const uncertain = new Error("YouTube upload outcome uncertain (request timed out). Check YouTube Studio before retrying.");
        uncertain.unconfirmed = true;
        throw uncertain;
      }
      throw err;
    }

    if (!uploadRes.ok) {
      const err = new Error(`YouTube upload failed: ${await uploadRes.text()}`);
      if (uploadRes.status >= 500) err.unconfirmed = true;
      throw err;
    }

    const data = await uploadRes.json().catch(() => null);
    if (!data?.id) {
      const uncertain = new Error("YouTube upload did not return a confirmed video ID. Check YouTube Studio before retrying.");
      uncertain.unconfirmed = true;
      throw uncertain;
    }
    return { status: 200, url: `https://youtu.be/${data.id}`, id: data.id };
  }

  let res = await attemptUpload(currentToken);

  // If unauthorized, try refreshing via centralized refreshSocialAccessToken (syncs sibling channels) or direct OAuth fallback
  if (res.status === 401) {
    let refreshedToken = null;
    let handledCentralRefresh = false;
    if (account && account._id && process.env.DATABASE_URL) {
      let refreshSocialAccessToken = null;
      try {
        ({ refreshSocialAccessToken } = await import("../security/socialIntegration"));
      } catch {}
      if (typeof refreshSocialAccessToken === "function") {
        handledCentralRefresh = true;
        try {
          const refreshed = await refreshSocialAccessToken(account, { includeToken: true });
          if (refreshed?.accessToken) refreshedToken = refreshed.accessToken;
        } catch (err) {
          console.warn("[YouTube] refreshSocialAccessToken failed:", err?.message);
        }
      }
    }
    if (!handledCentralRefresh && !refreshedToken && refreshToken) {
      const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
          client_secret: googleChannelClient("youtube").clientSecret,
          refresh_token: refreshToken,
          grant_type: "refresh_token"
        })
      });

      const refreshData = await refreshRes.json().catch(() => ({}));
      if (refreshData.access_token) {
        refreshedToken = refreshData.access_token;
        if (accountId && process.env.DATABASE_URL) {
          await updateAccountTokens(accountId, {
            accessToken: refreshedToken,
            refreshToken: refreshData.refresh_token || refreshToken,
            ...(refreshData.expires_in ? { tokenExpiresAt: new Date(Date.now() + Number(refreshData.expires_in) * 1000).toISOString() } : {})
          });
        }
      } else {
        throw new Error("Failed to refresh YouTube token. Please reconnect the account.");
      }
    }
    if (refreshedToken) {
      currentToken = refreshedToken;
      res = await attemptUpload(currentToken);
    }
  }

  if (res.status === 401) {
    throw new Error("YouTube token expired. Please reconnect the account.");
  }

  return { success: true, url: res.url, id: res.id };
}
