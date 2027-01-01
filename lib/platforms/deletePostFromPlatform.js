import { googleChannelClient } from "../providerConfig.mjs";
// Platform Delete API Handler
// Allows PostFly to remotely delete published posts, videos, reels, and tweets
// from Facebook, Instagram, YouTube, X (Twitter), LinkedIn, Pinterest, and Threads.

import { updateAccountTokens } from "../db";
import { version } from "../social/meta.mjs";
import { linkedInHeaders } from "./linkedin.js";

async function tryRefreshForDelete(account) {
  if (!account?._id || !process.env.DATABASE_URL) return { handled: false, token: null };
  let refreshSocialAccessToken = null;
  try {
    ({ refreshSocialAccessToken } = await import("../security/socialIntegration"));
  } catch {
    return { handled: false, token: null };
  }
  if (typeof refreshSocialAccessToken !== "function") return { handled: false, token: null };
  try {
    const refreshed = await refreshSocialAccessToken(account, { includeToken: true });
    return { handled: true, token: refreshed?.accessToken || null };
  } catch (err) {
    console.warn(`[Delete] refreshSocialAccessToken failed for ${account.platform}:`, err?.message);
    return { handled: true, token: null };
  }
}

export async function deletePostFromPlatform({ platform, account, platformPostId }) {
  if (!platformPostId) {
    throw new Error("Missing platform post ID. Cannot identify content on the remote channel.");
  }
  if (!account) {
    throw new Error("Account details missing. Cannot authenticate with platform.");
  }

  const cleanPlatform = (platform || account.platform || "").toLowerCase().trim();
  const graphVersion = version();

  // 1. Facebook Page Post / Photo / Reel
  if (cleanPlatform === "facebook") {
    const pageAccessToken = account.accessToken;
    if (!pageAccessToken) throw new Error("Missing Facebook Page Access Token");

    const res = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(platformPostId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${pageAccessToken}` }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.success !== true && !data.id)) {
      throw new Error(data?.error?.message || "Failed to delete Facebook post from page");
    }
    return { success: true, platform: "facebook", id: platformPostId };
  }

  // 2. Instagram Media / Reel / Photo
  if (cleanPlatform === "instagram") {
    const accessToken = account.accessToken;
    if (!accessToken) throw new Error("Missing Instagram Access Token");

    const res = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(platformPostId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.success !== true && !data.id)) {
      throw new Error(data?.error?.message || "Failed to delete Instagram media");
    }
    return { success: true, platform: "instagram", id: platformPostId };
  }

  // 3. YouTube Video / Short
  if (cleanPlatform === "youtube") {
    let videoId = platformPostId;
    if (videoId.includes("youtu.be/")) {
      videoId = videoId.split("youtu.be/")[1]?.split("?")[0]?.split("/")[0] || videoId;
    } else if (videoId.includes("youtube.com/watch?v=")) {
      videoId = videoId.split("watch?v=")[1]?.split("&")[0] || videoId;
    }

    let currentToken = account.accessToken;
    if (!currentToken) throw new Error("Missing YouTube Access Token");

    let res = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${currentToken}` }
    });

    // Refresh token if expired
    if (res.status === 401) {
      const central = await tryRefreshForDelete(account);
      let refreshedToken = central.token;
      if (!central.handled && !refreshedToken && account.refreshToken) {
        try {
          const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
              client_secret: googleChannelClient("youtube").clientSecret,
              refresh_token: account.refreshToken,
              grant_type: "refresh_token"
            })
          });
          const refreshData = await refreshRes.json().catch(() => ({}));
          if (refreshData.access_token) {
            refreshedToken = refreshData.access_token;
            if (account._id && process.env.DATABASE_URL) {
              await updateAccountTokens(account._id, {
                accessToken: refreshedToken,
                refreshToken: refreshData.refresh_token || account.refreshToken,
                ...(refreshData.expires_in ? { tokenExpiresAt: new Date(Date.now() + Number(refreshData.expires_in) * 1000).toISOString() } : {})
              });
            }
          }
        } catch (refreshErr) {
          console.warn("[YouTube] Token refresh during delete failed:", refreshErr);
        }
      }
      if (refreshedToken) {
        currentToken = refreshedToken;
        res = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${currentToken}` }
        });
      }
    }

    if (!res.ok && res.status !== 204 && res.status !== 200) {
      const errText = await res.text().catch(() => "");
      throw new Error(`YouTube delete failed: ${errText || res.statusText}`);
    }
    return { success: true, platform: "youtube", id: videoId };
  }

  // 4. Twitter / X Tweet
  if (cleanPlatform === "twitter" || cleanPlatform === "x") {
    let accessToken = account.accessToken;
    if (!accessToken) throw new Error("Missing Twitter/X Access Token");

    let res = await fetch(`https://api.twitter.com/2/tweets/${encodeURIComponent(platformPostId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (res.status === 401) {
      const { token: refreshed } = await tryRefreshForDelete(account);
      if (refreshed) {
        accessToken = refreshed;
        res = await fetch(`https://api.twitter.com/2/tweets/${encodeURIComponent(platformPostId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` }
        });
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.data && data.data.deleted === false)) {
      throw new Error(data?.detail || data?.title || "Failed to delete tweet on Twitter/X");
    }
    return { success: true, platform: "twitter", id: platformPostId };
  }

  // 5. LinkedIn Post (UGC or REST API)
  if (cleanPlatform === "linkedin") {
    let accessToken = account.accessToken;
    if (!accessToken) throw new Error("Missing LinkedIn Access Token");

    const encodedUrn = encodeURIComponent(platformPostId);
    let res = await fetch(`https://api.linkedin.com/rest/posts/${encodedUrn}`, {
      method: "DELETE",
      headers: linkedInHeaders(accessToken),
      signal: AbortSignal.timeout(20000),
      redirect: "error"
    });
    if (res.status === 401) {
      const { token: refreshed } = await tryRefreshForDelete(account);
      if (refreshed) {
        accessToken = refreshed;
        res = await fetch(`https://api.linkedin.com/rest/posts/${encodedUrn}`, {
          method: "DELETE",
          headers: linkedInHeaders(accessToken),
          signal: AbortSignal.timeout(20000),
          redirect: "error"
        });
      }
    }
    if (!res.ok) throw new Error(`LinkedIn delete failed (HTTP ${res.status}).`);

    return { success: true, platform: "linkedin", id: platformPostId };
  }

  // 6. Pinterest Pin
  if (cleanPlatform === "pinterest") {
    let accessToken = account.accessToken;
    if (!accessToken) throw new Error("Missing Pinterest Access Token");

    let res = await fetch(`https://api.pinterest.com/v5/pins/${encodeURIComponent(platformPostId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (res.status === 401) {
      const { token: refreshed } = await tryRefreshForDelete(account);
      if (refreshed) {
        accessToken = refreshed;
        res = await fetch(`https://api.pinterest.com/v5/pins/${encodeURIComponent(platformPostId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` }
        });
      }
    }
    if (!res.ok && res.status !== 204 && res.status !== 200) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.message || "Failed to delete Pin on Pinterest");
    }
    return { success: true, platform: "pinterest", id: platformPostId };
  }

  // 7. Threads Post
  if (cleanPlatform === "threads") {
    let accessToken = account.accessToken;
    if (!accessToken) throw new Error("Missing Threads Access Token");

    let res = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(platformPostId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (res.status === 401) {
      const { token: refreshed } = await tryRefreshForDelete(account);
      if (refreshed) {
        accessToken = refreshed;
        res = await fetch(`https://graph.threads.net/v1.0/${encodeURIComponent(platformPostId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` }
        });
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.success !== true && !data.id)) {
      throw new Error(data?.error?.message || "Failed to delete post on Threads");
    }
    return { success: true, platform: "threads", id: platformPostId };
  }

  // 8. Google Business Profile Local Post
  if (cleanPlatform === "gmb") {
    const { deleteGmbPost } = await import("./gmb");
    return deleteGmbPost({ account, postName: platformPostId });
  }

  // 9. TikTok (Notice)
  if (cleanPlatform === "tiktok") {
    throw new Error("TikTok Content Posting API does not support automated video deletion via API. Please delete the video directly within the TikTok app.");
  }

  throw new Error(`Remote delete not supported for platform: ${cleanPlatform}`);
}
