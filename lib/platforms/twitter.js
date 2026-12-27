// X (Twitter) API v2 - chunked media upload + tweet create
// Docs: https://docs.x.com/x-api/media/media-upload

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

  // Ensure native binary attachment:
  // If videoBuffer is not directly provided but mediaUrl exists, fetch it into a buffer
  // so X processes it as an actual media upload rather than a link preview.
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
  let currentRefreshToken = refreshToken || account?.refreshToken || null;
  let refreshedOnce = false;

  async function tryRefreshTwitterToken() {
    if (refreshedOnce) return false;
    refreshedOnce = true;

    if (account && account._id && process.env.DATABASE_URL) {
      let refreshSocialAccessToken = null;
      try {
        ({ refreshSocialAccessToken } = await import("../security/socialIntegration"));
      } catch {}
      if (typeof refreshSocialAccessToken === "function") {
        try {
          const refreshed = await refreshSocialAccessToken(account, { includeToken: true });
          if (refreshed?.accessToken) {
            currentToken = refreshed.accessToken;
            return true;
          }
        } catch (refreshErr) {
          console.warn("[Twitter] refreshSocialAccessToken failed:", refreshErr?.message);
        }
        return false;
      }
    }

    if (!currentRefreshToken) return false;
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
      if (accountId && process.env.DATABASE_URL) {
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
      const mediaType = isVideo ? "video/mp4" : (mimeType || "image/jpeg");
      const mediaCategory = isVideo
        ? "tweet_video"
        : /^image\/gif$/i.test(mediaType)
          ? "tweet_gif"
          : "tweet_image";
      const initPayload = JSON.stringify({
        media_type: mediaType,
        total_bytes: totalBytes,
        media_category: mediaCategory
      });

      const doInit = () =>
        fetch("https://api.x.com/2/media/upload/initialize", {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" },
          body: initPayload,
          signal: AbortSignal.timeout(15000)
        });

      let initRes = await doInit();
      if (initRes.status === 401 && await tryRefreshTwitterToken()) {
        initRes = await doInit();
      }

      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => "");
        throw new Error(`Twitter media upload INIT failed (HTTP ${initRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
      }

      const initData = await initRes.json().catch(() => ({}));
      const candidateId = initData?.data?.id || initData?.media_id_string || initData?.id;
      if (!candidateId) {
        throw new Error("Twitter media upload INIT failed: missing media ID.");
      }

      const CHUNK_SIZE = 4 * 1024 * 1024;
      for (let offset = 0, seg = 0; offset < totalBytes; offset += CHUNK_SIZE, seg++) {
        const chunk = activeBuffer.subarray(offset, Math.min(offset + CHUNK_SIZE, totalBytes));
        const buildForm = () => {
          const form = new FormData();
          form.append("segment_index", String(seg));
          form.append("media", new Blob([chunk], { type: mediaType }));
          return form;
        };
        const appendUrl = `https://api.x.com/2/media/upload/${encodeURIComponent(candidateId)}/append`;
        let appendRes = await fetch(appendUrl, {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}` },
          body: buildForm(),
          signal: AbortSignal.timeout(30000)
        });
        if (appendRes.status === 401 && await tryRefreshTwitterToken()) {
          appendRes = await fetch(appendUrl, {
            method: "POST",
            headers: { Authorization: `Bearer ${currentToken}` },
            body: buildForm(),
            signal: AbortSignal.timeout(30000)
          });
        }
        if (!appendRes.ok) {
          const errText = await appendRes.text().catch(() => "");
          throw new Error(`Twitter media upload APPEND failed at segment ${seg} (HTTP ${appendRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
        }
      }

      const finalizeUrl = `https://api.x.com/2/media/upload/${encodeURIComponent(candidateId)}/finalize`;
      let finalizeRes = await fetch(finalizeUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken}` },
        signal: AbortSignal.timeout(20000)
      });
      if (finalizeRes.status === 401 && await tryRefreshTwitterToken()) {
        finalizeRes = await fetch(finalizeUrl, {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}` },
          signal: AbortSignal.timeout(20000)
        });
      }
      if (!finalizeRes.ok) {
        const errText = await finalizeRes.text().catch(() => "");
        throw new Error(`Twitter media upload FINALIZE failed (HTTP ${finalizeRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
      }
      const finalizeData = await finalizeRes.json().catch(() => ({}));
      let proc = finalizeData?.data?.processing_info || finalizeData?.processing_info || null;
      let pollCount = 0;
      // Videos return processing_info and must reach state="succeeded" before tweeting.
      while (proc && ["pending", "in_progress"].includes(proc.state) && pollCount < 10) {
        const waitMs = Math.min(10000, Math.max(1000, (Number(proc.check_after_secs) || 2) * 1000));
        await new Promise((r) => setTimeout(r, waitMs));
        const statusUrl = `https://api.x.com/2/media/upload?command=STATUS&media_id=${encodeURIComponent(candidateId)}`;
        let statusRes = await fetch(statusUrl, {
          headers: { Authorization: `Bearer ${currentToken}` },
          signal: AbortSignal.timeout(15000)
        });
        if (statusRes.status === 401 && await tryRefreshTwitterToken()) {
          statusRes = await fetch(statusUrl, {
            headers: { Authorization: `Bearer ${currentToken}` },
            signal: AbortSignal.timeout(15000)
          });
        }
        if (!statusRes.ok) {
          const errText = await statusRes.text().catch(() => "");
          throw new Error(`Twitter media processing status check failed (HTTP ${statusRes.status})${errText ? `: ${errText.slice(0, 300)}` : ""}`);
        }
        const statusData = await statusRes.json().catch(() => null);
        const nextProc = statusData?.data?.processing_info || statusData?.processing_info || null;
        if (!nextProc?.state) {
          throw new Error("Twitter media processing status check returned invalid processing_info.");
        }
        proc = nextProc;
        pollCount++;
      }
      if (proc && proc.state && proc.state !== "succeeded") {
        const detail = proc.error?.message ? ` (${proc.error.message})` : "";
        throw new Error(`Twitter media processing failed with state "${proc.state}"${detail}.`);
      }
      mediaId = String(candidateId);
    } catch (uploadErr) {
      if (String(uploadErr?.message || "").startsWith("Twitter media ")) throw uploadErr;
      throw new Error(`Twitter media upload failed: ${uploadErr?.message || "unknown error"}`);
    }
  }

  if (hasExplicitMedia && !mediaId) {
    throw new Error("Twitter media upload did not return a ready media ID.");
  }

  // X (Twitter) Standard Post Guarantee:
  // Sanitize URLs out of text so entities.urls is empty and never append mediaUrl as text.
  const tweetText = sanitizeForStandardTweetTier(text);

  const tweetBody = { text: tweetText };
  if (mediaId) {
    tweetBody.media = { media_ids: [mediaId] };
  }
  if (disableComments) {
    tweetBody.reply_settings = "mentionedUsers";
  }

  console.log("[Twitter Cost Optimizer] Sanitized tweet for standard tier:", {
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
    if (tweetRes.status === 401) {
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
