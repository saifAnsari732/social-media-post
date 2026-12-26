// X (Twitter) API v2 - chunked media upload + tweet create
// Docs: https://developer.twitter.com/en/docs/twitter-api/v1/media/upload-media/uploading-media/chunked-media-upload

import { sanitizeForStandardTweetTier } from "../twitterCostOptimizer.js";
import { assertSafeExternalUrlWithDns } from "../security/crypto.js";

export async function postToTwitter({ 
  accessToken, 
  refreshToken, 
  accountId, 
  account, 
  videoBuffer, 
  mediaUrl, 
  text, 
  isVideo, 
  mimeType, 
  disableComments 
}) {
  const normalizedMediaUrl = typeof mediaUrl === "string" ? mediaUrl.trim() : "";
  const hasExplicitMedia = Boolean((videoBuffer && videoBuffer.length > 0) || normalizedMediaUrl);
  let mediaId = null;

  // 🛡️ Ensure native binary attachment:
  // If videoBuffer is not directly provided but mediaUrl exists, fetch it into a buffer
  // so Twitter processes it as an actual media upload ($0.005) rather than a $0.20 URL link!
  let activeBuffer = videoBuffer;
  if ((!activeBuffer || activeBuffer.length === 0) && normalizedMediaUrl) {
    try {
      const safeUrl = await assertSafeExternalUrlWithDns(normalizedMediaUrl);
      const mediaFetch = await fetch(safeUrl, { redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!mediaFetch.ok) {
        throw new Error(`HTTP ${mediaFetch.status}`);
      }
      const arr = await mediaFetch.arrayBuffer();
      if (!arr || arr.byteLength === 0) {
        throw new Error("empty media response");
      }
      activeBuffer = Buffer.from(arr);
    } catch (fetchErr) {
      throw new Error(`Twitter media fetch failed: ${fetchErr?.message || "unable to download media"}`);
    }
  }

  let currentToken = accessToken;
  let currentRefreshToken = refreshToken;
  let refreshedOnce = false;

  async function tryRefreshTwitterToken() {
    if (refreshedOnce || !currentRefreshToken) return false;
    refreshedOnce = true;
    const basicAuth = Buffer.from(
      `${process.env.TWITTER_CLIENT_ID}:${process.env.TWITTER_CLIENT_SECRET}`
    ).toString("base64");
    const refreshRes = await fetch("https://api.twitter.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basicAuth}`
      },
      body: new URLSearchParams({
        refresh_token: currentRefreshToken,
        grant_type: "refresh_token",
        client_id: process.env.TWITTER_CLIENT_ID
      }),
      signal: AbortSignal.timeout(15000)
    });
    const refreshData = await refreshRes.json().catch(() => ({}));
    if (refreshRes.ok && refreshData.access_token) {
      currentToken = refreshData.access_token;
      currentRefreshToken = refreshData.refresh_token || currentRefreshToken;
      if (accountId) {
        const { updateAccountTokens } = await import("../db");
        await updateAccountTokens(accountId, {
          accessToken: currentToken,
          refreshToken: currentRefreshToken,
          ...(refreshData.expires_in ? { tokenExpiresAt: new Date(Date.now() + Number(refreshData.expires_in) * 1000).toISOString() } : {})
        });
      }
      return true;
    }
    return false;
  }

  if (activeBuffer && activeBuffer.length > 0) {
    try {
      const totalBytes = activeBuffer.length;
      let initRes = await fetch("https://upload.twitter.com/1.1/media/upload.json", {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          command: "INIT",
          total_bytes: totalBytes.toString(),
          media_type: isVideo ? "video/mp4" : (mimeType || "image/jpeg"),
          media_category: isVideo ? "tweet_video" : "tweet_image"
        }),
        signal: AbortSignal.timeout(15000)
      });
      if (initRes.status === 401 && await tryRefreshTwitterToken()) {
        initRes = await fetch("https://upload.twitter.com/1.1/media/upload.json", {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            command: "INIT",
            total_bytes: totalBytes.toString(),
            media_type: isVideo ? "video/mp4" : (mimeType || "image/jpeg"),
            media_category: isVideo ? "tweet_video" : "tweet_image"
          }),
          signal: AbortSignal.timeout(15000)
        });
      }

      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => "");
        throw new Error(`Twitter media upload INIT failed (HTTP ${initRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
      }

      const initData = await initRes.json().catch(() => ({}));
      const candidateId = initData.media_id_string;
      if (!candidateId) {
        throw new Error("Twitter media upload INIT failed: missing media_id_string.");
      }
      const CHUNK_SIZE = 4 * 1024 * 1024;
      for (let offset = 0, seg = 0; offset < totalBytes; offset += CHUNK_SIZE, seg++) {
        const chunk = activeBuffer.subarray(offset, Math.min(offset + CHUNK_SIZE, totalBytes));
        const form = new FormData();
        form.append("command", "APPEND");
        form.append("media_id", candidateId);
        form.append("segment_index", String(seg));
        form.append("media", new Blob([chunk]));
        const appendRes = await fetch("https://upload.twitter.com/1.1/media/upload.json", {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}` },
          body: form,
          signal: AbortSignal.timeout(30000)
        });
        if (!appendRes.ok) {
          const errText = await appendRes.text().catch(() => "");
          throw new Error(`Twitter media upload APPEND failed at segment ${seg} (HTTP ${appendRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
        }
      }
      const finalizeRes = await fetch("https://upload.twitter.com/1.1/media/upload.json", {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ command: "FINALIZE", media_id: candidateId }),
        signal: AbortSignal.timeout(20000)
      });
      if (!finalizeRes.ok) {
        const errText = await finalizeRes.text().catch(() => "");
        throw new Error(`Twitter media upload FINALIZE failed (HTTP ${finalizeRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
      }
      const finalizeData = await finalizeRes.json().catch(() => ({}));
      let proc = finalizeData?.processing_info || null;
      let pollCount = 0;
      // Videos return processing_info and must reach state="succeeded" before tweeting.
      while (proc && ["pending", "in_progress"].includes(proc.state) && pollCount < 10) {
        const waitMs = Math.min(10000, Math.max(1000, (Number(proc.check_after_secs) || 2) * 1000));
        await new Promise((r) => setTimeout(r, waitMs));
        const statusRes = await fetch(
          `https://upload.twitter.com/1.1/media/upload.json?command=STATUS&media_id=${encodeURIComponent(candidateId)}`,
          { headers: { Authorization: `Bearer ${currentToken}` }, signal: AbortSignal.timeout(15000) }
        );
        if (!statusRes.ok) {
          const errText = await statusRes.text().catch(() => "");
          throw new Error(`Twitter media processing status check failed (HTTP ${statusRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
        }
        const statusData = await statusRes.json().catch(() => null);
        if (!statusData?.processing_info?.state) {
          throw new Error("Twitter media processing status check returned invalid processing_info.");
        }
        proc = statusData.processing_info;
        pollCount++;
      }
      if (proc && proc.state && proc.state !== "succeeded") {
        const detail = proc.error?.message ? ` (${proc.error.message})` : "";
        throw new Error(`Twitter media processing failed with state "${proc.state}"${detail}.`);
      }
      mediaId = candidateId;
    } catch (uploadErr) {
      if (String(uploadErr?.message || "").startsWith("Twitter media ")) throw uploadErr;
      throw new Error(`Twitter media upload failed: ${uploadErr?.message || "unknown error"}`);
    }
  }

  if (hasExplicitMedia && !mediaId) {
    throw new Error("Twitter media upload did not return a ready media ID.");
  }

  // 🛡️ X (Twitter) $0.015 Standard Post Guarantee:
  // Twitter API charges $0.20 per tweet if it contains ANY link/URL.
  // Standard posts (Text + Media attachment) cost only $0.015 (~₹1.25).
  // We sanitize all URLs out of the text so entities.urls is empty.
  // We NEVER append mediaUrl as text.
  const tweetText = sanitizeForStandardTweetTier(text);

  const tweetBody = { text: tweetText };
  if (mediaId) {
    tweetBody.media = { media_ids: [mediaId] };
  }
  if (disableComments) {
    tweetBody.reply_settings = "mentionedUsers";
  }

  console.log("[Twitter Cost Optimizer] 🛡️ Sanitized tweet for $0.015 standard tier:", {
    length: tweetText.length,
    hasMedia: !!mediaId,
    preview: tweetText.slice(0, 60) + (tweetText.length > 60 ? "..." : "")
  });

  let tweetRes;
  try {
    tweetRes = await fetch("https://api.twitter.com/2/tweets", {
      method: "POST",
      headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(tweetBody),
      signal: AbortSignal.timeout(20000)
    });

    // Handle expired token (401) with automatic refresh
    if (tweetRes.status === 401 && currentRefreshToken) {
      console.log("[Twitter] 401 Unauthorized detected, attempting auto-refresh of token...");
      try {
        if (await tryRefreshTwitterToken()) {
          tweetRes = await fetch("https://api.twitter.com/2/tweets", {
            method: "POST",
            headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(tweetBody),
            signal: AbortSignal.timeout(20000)
          });
        }
      } catch (refreshErr) {
        console.warn("[Twitter] Automatic token refresh failed:", refreshErr?.message);
      }
    }
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      const uncertain = new Error("Twitter publish outcome uncertain (request timed out). Check X before retrying.");
      uncertain.unconfirmed = true;
      throw uncertain;
    }
    throw err;
  }

  const tweetData = await tweetRes.json().catch(() => ({}));
  if (!tweetRes.ok) {
    if (tweetRes.status === 402 || tweetData?.title === "Payment Required" || tweetData?.detail?.includes("credit")) {
      throw new Error("Twitter API Quota Depleted (402): Your X Developer account has run out of monthly API tweet credits. Please upgrade or top-up credits on developer.x.com.");
    }
    if (tweetRes.status === 401) {
      throw new Error("Twitter Session Expired (401): Please reconnect your Twitter profile on the Social Channels (/accounts) page.");
    }
    throw new Error(`Twitter post failed: ${JSON.stringify(tweetData)}`);
  }
  return { success: true, id: tweetData.data?.id || tweetData.id };
}
