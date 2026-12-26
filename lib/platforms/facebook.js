// Facebook Graph API - Page video/photo/feed publishing
// Docs: https://developers.facebook.com/docs/video-api/guides/publishing

import { version } from "../social/meta.mjs";

export async function postToFacebook({ pageId, pageAccessToken, videoBuffer, mediaUrl, title, description, isVideo, placement = "reels_video" }) {
  if (!pageId) {
    throw new Error("Facebook Page ID is missing");
  }
  if (!pageAccessToken) {
    throw new Error("Facebook Page Access Token is missing");
  }

  const graphVersion = version();
  const postText = title && description ? `${title}\n\n${description}` : (title || description || "");

  // Strategy 1: If mediaUrl is an HTTPS ImageKit URL, try file_url / url directly
  if (mediaUrl && (mediaUrl.startsWith("http://") || mediaUrl.startsWith("https://"))) {
    try {
      const form = new FormData();
      form.append("access_token", pageAccessToken);
      if (isVideo) {
        if (title) form.append("title", title);
        if (description || postText) form.append("description", description || postText);
        form.append("file_url", mediaUrl);
      } else {
        form.append("url", mediaUrl);
        form.append("caption", postText);
        form.append("message", postText);
      }

      const endpoint = isVideo ? "videos" : "photos";
      const url = isVideo 
        ? `https://graph-video.facebook.com/${graphVersion}/${pageId}/${endpoint}`
        : `https://graph.facebook.com/${graphVersion}/${pageId}/${endpoint}`;

      const res = await fetch(url, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(30000)
      });

      if (res.ok) {
        const data = await res.json();
        return { success: true, id: data.id };
      }

      const errText = await res.text();
      console.warn(`[Facebook] file_url upload returned HTTP ${res.status}, checking buffer fallback`);
      // Only fall back to binary upload on explicit 4xx rejection; 5xx/timeouts could double-post.
      if (res.status >= 500 || !videoBuffer || videoBuffer.length === 0) {
        const err = new Error(`Facebook post failed: ${errText}`);
        if (res.status >= 500) err.unconfirmed = true;
        throw err;
      }
    } catch (cdnErr) {
      if (cdnErr?.name === "TimeoutError" || cdnErr?.name === "AbortError" || cdnErr?.unconfirmed || !videoBuffer || videoBuffer.length === 0) {
        if (cdnErr?.name === "TimeoutError" || cdnErr?.name === "AbortError") cdnErr.unconfirmed = true;
        throw cdnErr;
      }
      console.warn(`[Facebook] CDN URL upload error, trying binary buffer fallback:`, cdnErr?.message);
    }
  }

  // Strategy 2: If binary buffer exists, upload directly via source Blob
  if (videoBuffer && videoBuffer.length > 0) {
    const form = new FormData();
    form.append("access_token", pageAccessToken);
    if (isVideo) {
      if (title) form.append("title", title);
      if (description || postText) form.append("description", description || postText);
      form.append("source", new Blob([videoBuffer]), "video.mp4");
    } else {
      form.append("caption", postText);
      form.append("message", postText);
      form.append("source", new Blob([videoBuffer]), "image.png");
    }

    const endpoint = isVideo ? "videos" : "photos";
    const url = isVideo 
      ? `https://graph-video.facebook.com/${graphVersion}/${pageId}/${endpoint}`
      : `https://graph.facebook.com/${graphVersion}/${pageId}/${endpoint}`;

    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60000)
      });
    } catch (err) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError") err.unconfirmed = true;
      throw err;
    }

    if (!res.ok) {
      const err = new Error(`Facebook buffer post failed: ${await res.text()}`);
      if (res.status >= 500) err.unconfirmed = true;
      throw err;
    }

    const data = await res.json();
    return { success: true, id: data.id };
  }

  // Strategy 3: Text-only status feed post
  let feedRes;
  try {
    feedRes = await fetch(`https://graph.facebook.com/${graphVersion}/${pageId}/feed`, {
      method: "POST",
      headers: { Authorization: `Bearer ${pageAccessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: postText }),
      signal: AbortSignal.timeout(20000)
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") err.unconfirmed = true;
    throw err;
  }

  if (!feedRes.ok) {
    const err = new Error(`Facebook text post failed: ${await feedRes.text()}`);
    if (feedRes.status >= 500) err.unconfirmed = true;
    throw err;
  }

  const feedData = await feedRes.json();
  return { success: true, id: feedData.id };
}
