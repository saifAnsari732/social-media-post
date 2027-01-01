import { version, metaPublishingPermissions } from "./social/meta.mjs";

const RATE_LIMIT_META_CODES = new Set([4, 17, 32, 613]);
const PERMISSION_META_CODES = new Set([10, 200, 294]);

async function fetchJson(endpoint, accessToken, fetcher) {
  const response = await fetcher(endpoint, {
    headers: { Authorization: "Bearer " + accessToken },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

function buildResult(account, status, { canPublish = null, missingPermissions = [], reason = "" } = {}) {
  const connected = Boolean(account?.accessToken && !account?.decryptionFailed &&
    !["reconnect", "mismatch", "unsupported"].includes(status));
  return {
    status,
    connected,
    reachable: status === "reachable",
    canPublish,
    missingPermissions,
    reason
  };
}

/**
 * Rich connection check that separates profile reachability from publishing permissions/Page tasks.
 * Returns { status, connected, reachable, canPublish, missingPermissions, reason }.
 * Status values: "reachable" | "permission" | "reconnect" | "mismatch" | "unavailable" | "unsupported".
 */
export async function inspectSocialConnection(account, fetcher = fetch) {
  const { platform, accessToken } = account || {};
  if (!["youtube", "facebook", "instagram", "threads", "twitter", "linkedin", "pinterest", "gmb"].includes(platform)) {
    return buildResult(account, "unsupported", { canPublish: false, reason: "Platform connection check is not supported." });
  }
  if (!accessToken || account.decryptionFailed) {
    return buildResult(account, "reconnect", {
      canPublish: false,
      reason: account?.decryptionFailed ? "Stored credentials could not be decrypted; reconnect required." : "Missing access token; reconnect required."
    });
  }

  const storedScopes = Array.isArray(account.grantedScopes) ? account.grantedScopes : null;
  const storedTasks = Array.isArray(account.tasks) ? account.tasks : null;

  try {
    if (platform === "youtube") {
      const destination = String(account.providerAccountId || "");
      if (!/^UC[A-Za-z0-9_-]{22}$/.test(destination)) {
        return buildResult(account, "reconnect", { canPublish: false, reason: "Invalid YouTube channel ID; reconnect required." });
      }
      let pageToken = "";
      for (let page = 0; page < 5; page++) {
        const suffix = pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "";
        const { response, data } = await fetchJson(
          "https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&maxResults=50" + suffix,
          accessToken,
          fetcher
        );
        if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "YouTube token expired or revoked." });
        if (response.status === 429) return buildResult(account, "unavailable", { reason: "YouTube rate limit reached." });
        if (response.status === 403) {
          const reason = data?.error?.errors?.[0]?.reason || "";
          return /quota|rateLimit/i.test(reason)
            ? buildResult(account, "unavailable", { reason: "YouTube API quota temporarily exhausted." })
            : buildResult(account, "permission", { canPublish: null, reason: "YouTube denied channel lookup. Check YouTube Data API access and channel read permissions." });
        }
        if (!response.ok) return buildResult(account, "unavailable", { reason: `YouTube returned HTTP ${response.status}.` });
        if (Array.isArray(data.items) && data.items.some(item => item.id === destination)) {
          if (storedScopes && !storedScopes.some(s => ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube"].includes(s))) {
            return buildResult(account, "permission", {
              canPublish: false,
              missingPermissions: ["https://www.googleapis.com/auth/youtube.upload"],
              reason: "Channel is reachable, but upload permission (youtube.upload) was not granted."
            });
          }
          return buildResult(account, "reachable", {
            canPublish: storedScopes ? true : null,
            reason: "Channel verified and accessible."
          });
        }
        if (!data.nextPageToken || data.nextPageToken === pageToken) {
          return buildResult(account, "mismatch", { canPublish: false, reason: "Token no longer has access to the stored YouTube channel." });
        }
        pageToken = data.nextPageToken;
      }
      return buildResult(account, "mismatch", { canPublish: false, reason: "Stored YouTube channel was not found in the first 250 channels." });
    }

    if (platform === "facebook" || platform === "instagram") {
      const destination = String(
        platform === "facebook"
          ? account.pageId || account.providerAccountId || ""
          : account.igUserId || account.providerAccountId || ""
      );
      if (!/^\d+$/.test(destination)) {
        return buildResult(account, "reconnect", { canPublish: false, reason: "Invalid Meta destination ID; reconnect required." });
      }
      const queryFields = "id";
      const { response, data } = await fetchJson(
        "https://graph.facebook.com/" + version() + "/" + destination + "?fields=" + queryFields,
        accessToken,
        fetcher
      );
      const code = Number(data?.error?.code || 0);
      if (response.status === 401 || code === 190) {
        return buildResult(account, "reconnect", { canPublish: false, reason: "Meta access token expired or revoked." });
      }
      if (response.status === 429 || RATE_LIMIT_META_CODES.has(code)) {
        return buildResult(account, "unavailable", { reason: "Meta rate limit reached; try again shortly." });
      }
      if (response.status === 403 || PERMISSION_META_CODES.has(code)) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: [platform === "instagram" ? "instagram_content_publish" : "pages_manage_posts"],
          reason: data?.error?.message || "Meta denied permission for this destination."
        });
      }
      if (!response.ok) return buildResult(account, "unavailable", { reason: `Meta returned HTTP ${response.status}.` });
      if (String(data.id || "") !== destination) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "Meta returned a different destination ID." });
      }
      const liveTasks = Array.isArray(data.tasks) ? data.tasks : storedTasks;
      const perm = metaPublishingPermissions(platform, liveTasks, storedScopes);
      if (perm.canPublish === false) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: perm.missingPermissions,
          reason: `Destination is reachable, but publishing requires: ${perm.missingPermissions.join(", ")}.`
        });
      }
      return buildResult(account, "reachable", {
        canPublish: perm.canPublish,
        reason: perm.canPublish ? "Destination reachable with publishing permissions verified." : "Destination reachable; verify Meta publishing scopes when posting."
      });
    }

    if (platform === "threads") {
      const { response, data } = await fetchJson("https://graph.threads.net/v1.0/me?fields=id", accessToken, fetcher);
      const code = Number(data?.error?.code || 0);
      if (response.status === 401 || code === 190) return buildResult(account, "reconnect", { canPublish: false, reason: "Threads token expired or revoked." });
      if (response.status === 429 || RATE_LIMIT_META_CODES.has(code)) return buildResult(account, "unavailable", { reason: "Threads rate limit reached." });
      if (response.status === 403 || PERMISSION_META_CODES.has(code)) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["threads_content_publish"], reason: "Threads denied permission." });
      if (!response.ok) return buildResult(account, "unavailable", { reason: `Threads returned HTTP ${response.status}.` });
      if (!data.id) return buildResult(account, "mismatch", { canPublish: false, reason: "Threads did not return a user ID." });
      if (account.providerAccountId && String(account.providerAccountId) !== String(data.id)) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "Threads returned a different user ID." });
      }
      if (storedScopes && !storedScopes.includes("threads_content_publish")) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: ["threads_content_publish"],
          reason: "Threads profile is reachable, but publishing permission (threads_content_publish) was not granted."
        });
      }
      return buildResult(account, "reachable", { canPublish: storedScopes ? true : null, reason: storedScopes ? "Threads profile and publishing scope verified." : "Threads profile reachable." });
    }

    if (platform === "twitter") {
      const { response, data } = await fetchJson("https://api.twitter.com/2/users/me", accessToken, fetcher);
      if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "X/Twitter token expired or revoked." });
      if (response.status === 429) return buildResult(account, "unavailable", { reason: "X/Twitter rate limit reached." });
      if (response.status === 403) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["tweet.write"], reason: "X/Twitter denied permission." });
      if (!response.ok) return buildResult(account, "unavailable", { reason: `X/Twitter returned HTTP ${response.status}.` });
      if (!data?.data?.id) return buildResult(account, "mismatch", { canPublish: false, reason: "X/Twitter did not return a user ID." });
      if (account.providerAccountId && String(account.providerAccountId) !== String(data.data.id)) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "X/Twitter returned a different user ID." });
      }
      if (storedScopes && !storedScopes.includes("tweet.write")) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: ["tweet.write"],
          reason: "X/Twitter profile is reachable, but posting permission (tweet.write) was not granted."
        });
      }
      return buildResult(account, "reachable", { canPublish: storedScopes ? true : null, reason: storedScopes ? "X/Twitter profile and posting scope verified." : "X/Twitter profile reachable." });
    }

    if (platform === "linkedin") {
      if (account.isOrganization || account.orgUrn || account.accountType === "Company Page") {
        const rawOrgId =
          account.linkedinOrgId ||
          (account.orgUrn ? String(account.orgUrn).match(/urn:li:(?:organization|organizationBrand):(\d+)/)?.[1] : null) ||
          (String(account.providerAccountId || "").startsWith("org_") ? String(account.providerAccountId).slice(4) : null);
        const orgUrn = account.orgUrn || (rawOrgId ? `urn:li:organization:${rawOrgId}` : null);
        const elements = [];
        for (let page = 0; page < 10; page++) {
          const start = page * 100;
          const { response, data } = await fetchJson(
            `https://api.linkedin.com/v2/organizationalEntityAcls?q=roleAssignee&state=APPROVED&count=100&start=${start}`,
            accessToken,
            fetcher
          );
          if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "LinkedIn token expired or revoked." });
          if (response.status === 429) return buildResult(account, "unavailable", { reason: "LinkedIn rate limit reached." });
          if (response.status === 403) {
            return buildResult(account, "permission", {
              canPublish: false,
              missingPermissions: ["rw_organization_admin", "w_organization_social"],
              reason: "LinkedIn denied access to organization admin roles."
            });
          }
          if (!response.ok) return buildResult(account, "unavailable", { reason: `LinkedIn returned HTTP ${response.status}.` });
          const pageItems = Array.isArray(data?.elements) ? data.elements : [];
          elements.push(...pageItems);
          const total = Number(data?.paging?.total);
          if (pageItems.length < 100 || (Number.isFinite(total) && elements.length >= total)) break;
        }
        const extractOrgId = (el) => {
          const target = String(el?.organizationalTarget || el?.organization || "");
          const m = target.match(/urn:li:(?:organization|organizationBrand):(\d+)/);
          return m ? m[1] : null;
        };
        const matches = rawOrgId
          ? elements.filter((el) => {
              const target = String(el?.organizationalTarget || el?.organization || "");
              const elOrgId = extractOrgId(el);
              return (elOrgId && elOrgId === String(rawOrgId)) || (orgUrn && target === orgUrn);
            })
          : elements.slice(0, 1);
        if (matches.length === 0) {
          return buildResult(account, "mismatch", { canPublish: false, reason: "Approved role for this LinkedIn Company Page was not found." });
        }
        const roles = matches.map((m) => String(m.role || "")).filter(Boolean);
        if (roles.length === 0) {
          return buildResult(account, "reachable", { canPublish: null, reason: "LinkedIn Company Page found; role permissions could not be confirmed." });
        }
        const canPost = matches.some((m) => ["ADMINISTRATOR", "CONTENT_ADMIN"].includes(String(m.role || "")));
        if (!canPost) {
          return buildResult(account, "permission", {
            canPublish: false,
            missingPermissions: ["ADMINISTRATOR or CONTENT_ADMIN role"],
            reason: `LinkedIn role "${roles.join(", ")}" cannot publish organic posts to this Company Page.`
          });
        }
        if (storedScopes && !storedScopes.includes("w_organization_social")) {
          return buildResult(account, "permission", {
            canPublish: false,
            missingPermissions: ["w_organization_social"],
            reason: "LinkedIn Company Page role verified, but w_organization_social scope was not granted."
          });
        }
        return buildResult(account, "reachable", { canPublish: true, reason: "LinkedIn Company Page role verified." });
      }
      let { response, data } = await fetchJson("https://api.linkedin.com/v2/userinfo", accessToken, fetcher);
      let memberId = data?.sub ? String(data.sub) : null;
      if (response.status === 403) {
        const meResult = await fetchJson("https://api.linkedin.com/v2/me", accessToken, fetcher);
        response = meResult.response;
        data = meResult.data;
        memberId = data?.id ? String(data.id) : null;
      }
      if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "LinkedIn token expired or revoked." });
      if (response.status === 429) return buildResult(account, "unavailable", { reason: "LinkedIn rate limit reached." });
      if (response.status === 403) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["w_member_social"], reason: "LinkedIn denied access." });
      if (!response.ok) return buildResult(account, "unavailable", { reason: `LinkedIn returned HTTP ${response.status}.` });
      if (!memberId) return buildResult(account, "mismatch", { canPublish: false, reason: "LinkedIn did not return a member identity." });
      const expectedMemberId = account.providerAccountId
        ? String(account.providerAccountId)
        : account.personUrn
          ? String(account.personUrn).replace(/^urn:li:person:/, "")
          : null;
      if (expectedMemberId && expectedMemberId !== memberId) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "LinkedIn returned a different member identity." });
      }
      if (storedScopes && !storedScopes.includes("w_member_social")) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: ["w_member_social"],
          reason: "LinkedIn profile reachable, but w_member_social publishing scope was not granted."
        });
      }
      return buildResult(account, "reachable", { canPublish: storedScopes ? true : null, reason: storedScopes ? "LinkedIn profile and publishing scope verified." : "LinkedIn profile reachable." });
    }

    if (platform === "pinterest") {
      const { response, data } = await fetchJson("https://api.pinterest.com/v5/user_account", accessToken, fetcher);
      if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "Pinterest token expired or revoked." });
      if (response.status === 429) return buildResult(account, "unavailable", { reason: "Pinterest rate limit reached." });
      if (response.status === 403) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["pins:write", "boards:read"], reason: "Pinterest denied permission." });
      if (!response.ok) return buildResult(account, "unavailable", { reason: `Pinterest returned HTTP ${response.status}.` });
      if (!data?.username) return buildResult(account, "mismatch", { canPublish: false, reason: "Pinterest did not return a username." });
      const rawStoredUser = account.username
        ? String(account.username).replace(/^@/, "").split("/")[0].trim()
        : String(account.providerAccountId || "").startsWith("pin_")
          ? String(account.providerAccountId).slice(4).trim()
          : "";
      if (rawStoredUser && rawStoredUser.toLowerCase() !== String(data.username).trim().toLowerCase()) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "Pinterest token belongs to a different username." });
      }
      const isBoardAccount = Boolean(
        account.isBoard ||
        String(account.providerAccountId || "").startsWith("board_") ||
        (account.boardId && !account.isPrimary)
      );
      if (isBoardAccount) {
        const boardId = String(
          account.boardId ||
          (String(account.providerAccountId || "").startsWith("board_") ? String(account.providerAccountId).slice(6) : "")
        ).trim();
        if (!boardId || !/^[\w-]+$/.test(boardId)) {
          return buildResult(account, "mismatch", { canPublish: false, reason: "Invalid or missing Pinterest board ID." });
        }
        const boardCheck = await fetchJson(
          "https://api.pinterest.com/v5/boards/" + encodeURIComponent(boardId),
          accessToken,
          fetcher
        );
        if (boardCheck.response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "Pinterest token expired or revoked." });
        if (boardCheck.response.status === 429) return buildResult(account, "unavailable", { reason: "Pinterest rate limit reached." });
        if (boardCheck.response.status === 403) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["boards:read"], reason: "Pinterest denied access to this board." });
        if (boardCheck.response.status === 404) return buildResult(account, "mismatch", { canPublish: false, reason: "Pinterest board no longer exists or is inaccessible." });
        if (!boardCheck.response.ok) return buildResult(account, "unavailable", { reason: `Pinterest board check returned HTTP ${boardCheck.response.status}.` });
        if (boardCheck.data?.id && String(boardCheck.data.id) !== boardId) {
          return buildResult(account, "mismatch", { canPublish: false, reason: "Pinterest returned a different board ID." });
        }
      }
      if (storedScopes && !storedScopes.includes("pins:write")) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: ["pins:write"],
          reason: "Pinterest account reachable, but pins:write scope was not granted."
        });
      }
      return buildResult(account, "reachable", { canPublish: storedScopes ? true : null, reason: storedScopes ? "Pinterest account and publishing scope verified." : "Pinterest account reachable." });
    }

    if (platform === "gmb") {
      const { response, data } = await fetchJson("https://www.googleapis.com/oauth2/v2/userinfo", accessToken, fetcher);
      if (response.status === 401) return buildResult(account, "reconnect", { canPublish: false, reason: "Google Business token expired or revoked." });
      if (response.status === 429) return buildResult(account, "unavailable", { reason: "Google rate limit reached." });
      if (response.status === 403) return buildResult(account, "permission", { canPublish: false, missingPermissions: ["business.manage"], reason: "Google denied Business Profile access." });
      if (!response.ok) return buildResult(account, "unavailable", { reason: `Google returned HTTP ${response.status}.` });
      if (!data?.email) return buildResult(account, "mismatch", { canPublish: false, reason: "Google did not return an email identity." });
      const expectedEmail = String(
        account.googleProfile?.email ||
        account.email ||
        (String(account.providerAccountId || "").includes("@") ? account.providerAccountId : "")
      ).trim().toLowerCase();
      if (expectedEmail && expectedEmail !== String(data.email).trim().toLowerCase()) {
        return buildResult(account, "mismatch", { canPublish: false, reason: "Google token belongs to a different Google account email." });
      }
      if (storedScopes && !storedScopes.some((s) => /business\.manage/.test(s))) {
        return buildResult(account, "permission", {
          canPublish: false,
          missingPermissions: ["https://www.googleapis.com/auth/business.manage"],
          reason: "Google identity reachable, but business.manage scope was not granted."
        });
      }
      return buildResult(account, "reachable", { canPublish: null, reason: "Google identity reachable; Business Profile API approval and location publishing eligibility must be checked in /gmb." });
    }

    return buildResult(account, "unsupported", { canPublish: false, reason: "Platform check unsupported." });
  } catch {
    return buildResult(account, "unavailable", { reason: "Provider check failed or timed out." });
  }
}

export async function checkSocialConnection(account, fetcher = fetch) {
  const result = await inspectSocialConnection(account, fetcher);
  return result.status;
}
