// Pinterest API v5 - Create Pin
// Docs: https://developers.pinterest.com/docs/api/v5/#tag/pins

export async function postToPinterest({ accessToken, refreshToken, accountId, account, title, description, mediaUrl, boardId }) {
  let effectiveBoardId = boardId;
  let currentToken = accessToken;
  let refreshedOnce = false;

  async function tryRefreshPinterestToken() {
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
        } catch (err) {
          console.warn("[Pinterest] refreshSocialAccessToken failed:", err?.message);
        }
        return false;
      }
    }
    const activeRefresh = refreshToken || account?.refreshToken;
    if (!activeRefresh || !process.env.PINTEREST_CLIENT_ID || !process.env.PINTEREST_CLIENT_SECRET) return false;
    const basic = Buffer.from(`${process.env.PINTEREST_CLIENT_ID}:${process.env.PINTEREST_CLIENT_SECRET}`).toString("base64");
    const res = await fetch("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basic}`
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: activeRefresh
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.access_token) {
      currentToken = data.access_token;
      if (accountId && process.env.DATABASE_URL) {
        const { updateAccountTokens } = await import("../db");
        await updateAccountTokens(accountId, {
          accessToken: currentToken,
          refreshToken: data.refresh_token || activeRefresh,
          ...(data.expires_in ? { tokenExpiresAt: new Date(Date.now() + Number(data.expires_in) * 1000).toISOString() } : {})
        });
      }
      return true;
    }
    return false;
  }

  // If no boardId supplied, resolve the user's primary or first board automatically
  if (!effectiveBoardId) {
    try {
      let boardsRes = await fetch("https://api.pinterest.com/v5/boards", {
        headers: { Authorization: `Bearer ${currentToken}` }
      });
      if (boardsRes.status === 401 && await tryRefreshPinterestToken()) {
        boardsRes = await fetch("https://api.pinterest.com/v5/boards", {
          headers: { Authorization: `Bearer ${currentToken}` }
        });
      }
      const boardsData = await boardsRes.json();
      if (boardsData.items && boardsData.items.length > 0) {
        effectiveBoardId = boardsData.items[0].id;
      } else {
        // Auto-create a default board if user has none
        const createBoardRes = await fetch("https://api.pinterest.com/v5/boards", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${currentToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ name: "Postfly Social Pins", privacy: "PUBLIC" })
        });
        const newBoard = await createBoardRes.json();
        if (newBoard.id) effectiveBoardId = newBoard.id;
      }
    } catch (e) {
      console.warn("[Pinterest] Failed to auto-resolve board ID:", e);
    }
  }

  if (!effectiveBoardId) {
    throw new Error("Pinterest requires a Board to publish pins. Please create a board on Pinterest first.");
  }

  if (!mediaUrl) {
    throw new Error("Pinterest requires an image URL to publish a pin. Attach an image before publishing.");
  }
  const directUrl = mediaUrl;

  const payload = {
    title: title || description || "New Pin",
    description: description || "",
    board_id: effectiveBoardId,
    media_source: {
      source_type: "image_url",
      url: directUrl
    }
  };

  let res;
  try {
    res = await fetch("https://api.pinterest.com/v5/pins", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${currentToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
    if (res.status === 401 && await tryRefreshPinterestToken()) {
      res = await fetch("https://api.pinterest.com/v5/pins", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${currentToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000)
      });
    }
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      const uncertain = new Error("Pinterest publish outcome uncertain (request timed out). Check Pinterest before retrying.");
      uncertain.unconfirmed = true;
      throw uncertain;
    }
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Pinterest publish failed: ${JSON.stringify(data)}`);
    if (res.status >= 500) err.unconfirmed = true;
    throw err;
  }

  return { success: true, id: data.id, boardId: effectiveBoardId };
}
