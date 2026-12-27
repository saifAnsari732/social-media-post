import crypto from "node:crypto";

export const version = () => {
  const v = process.env.META_GRAPH_VERSION || "v23.0";
  if (!/^v\d+\.\d+$/.test(v)) throw new Error("Invalid Meta API version");
  return v;
};
export const scopes = [
  "pages_show_list", "pages_read_engagement", "pages_read_user_content", "pages_manage_metadata",
  "pages_manage_engagement", "pages_manage_posts", "pages_messaging", "instagram_basic",
  "instagram_content_publish", "instagram_manage_comments", "instagram_manage_messages"
];
export function oauthScopes() {
  if (process.env.SOCIAL_META_SCOPES) {
    const custom = process.env.SOCIAL_META_SCOPES.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (custom.length) return custom;
  }
  return process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT === "true"
    ? [...scopes, "business_management"]
    : scopes;
}
const PAGE_GRANULAR_SCOPES = new Set([
  "pages_show_list",
  "pages_manage_posts",
  "pages_manage_metadata",
  "pages_read_engagement",
  "pages_messaging",
  "pages_manage_engagement"
]);
function mergeMetaPage(existing, incoming) {
  if (!existing) return { ...incoming };
  const mergedTasks = Array.isArray(existing.tasks) || Array.isArray(incoming.tasks)
    ? Array.from(new Set([...(existing.tasks || []), ...(incoming.tasks || [])]))
    : undefined;
  return {
    ...existing,
    ...incoming,
    access_token: incoming.access_token || existing.access_token || null,
    name: incoming.name || existing.name,
    category: incoming.category || existing.category || null,
    picture: incoming.picture || existing.picture || null,
    fan_count: incoming.fan_count ?? existing.fan_count,
    instagram_business_account: incoming.instagram_business_account || existing.instagram_business_account || null,
    ...(mergedTasks ? { tasks: mergedTasks } : {})
  };
}
export function metaPublishingPermissions(platform, tasks = null, grantedScopes = null) {
  const missingPermissions = [];
  let known = false;
  if (Array.isArray(grantedScopes)) {
    known = true;
    const neededScope = platform === "instagram" ? "instagram_content_publish" : "pages_manage_posts";
    if (!grantedScopes.includes(neededScope)) missingPermissions.push(neededScope);
    if (platform === "instagram" && !grantedScopes.includes("instagram_basic")) {
      missingPermissions.push("instagram_basic");
    }
  }
  if (Array.isArray(tasks)) {
    known = true;
    const canCreate = tasks.includes("CREATE_CONTENT") || tasks.includes("MANAGE");
    if (!canCreate) missingPermissions.push("CREATE_CONTENT");
  }
  return {
    canPublish: missingPermissions.length > 0 ? false : known ? true : null,
    missingPermissions
  };
}
function stripTopLevelField(fields, target = "tasks") {
  const parts = [];
  let depth = 0;
  let start = 0;
  const str = String(fields || "");
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "{") depth++;
    else if (ch === "}" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts.filter((f) => f && f !== target).join(",");
}
/**
 * Discover ALL Facebook Pages (and linked Instagram Professional accounts) accessible
 * to a single Meta user token across:
 *   1. Paginated /me/accounts
 *   2. debug_token granular_scopes across all Page permissions
 *   3. Paginated /me/businesses -> owned_pages + client_pages (bounded concurrency)
 *   4. Post-Strategy-3 hydration pass for pages missing access_token or IG account
 * Always runs all strategies and merges duplicates by Page ID so direct + Business Portfolio
 * pages under the same Meta ID are never dropped.
 */
export async function discoverMetaPages(
  userAccessToken,
  {
    fields = "id,name,access_token,tasks,fan_count,category,picture,instagram_business_account{id,username,name,profile_picture_url,followers_count,biography,website}",
    appId = process.env.META_APP_ID,
    appSecret = process.env.META_APP_SECRET,
    maxPages = 50,
    maxBizPages = 10,
    batchSize = 10,
    bizConcurrency = 5
  } = {}
) {
  // `tasks` is only valid on the /me/accounts edge; querying it on /{pageId} or
  // /{bizId}/owned_pages|client_pages triggers Graph API Error #100.
  const nodeFields = stripTopLevelField(fields, "tasks");
  const wantsIg = /(?:^|,)\s*instagram_business_account(?:\{|\s*,|\s*$)/.test(nodeFields);
  const pageMap = new Map();
  const warnings = [];
  const errorCodes = [];
  let truncated = false;
  const strategyCounts = { accounts: 0, granular: 0, businessOwned: 0, businessClient: 0, hydrated: 0 };
  const strategy1Ids = new Set();
  const hydratedIds = new Set();
  const bizDiscoveredIds = new Set();

  const recordErr = (label, err) => {
    if (err?.metaCode != null) errorCodes.push(Number(err.metaCode));
    warnings.push(`${label}: ${err?.message || "failed"}`);
  };
  const recordPage = (p) => {
    if (!p || !p.id || p.error) return;
    const id = String(p.id);
    pageMap.set(id, mergeMetaPage(pageMap.get(id), { ...p, id }));
  };

  // Strategy 1: /me/accounts (cursor-paginated; keeps `tasks` in `fields`)
  try {
    const res = await graphList("me/accounts", userAccessToken, { fields, limit: 100 }, maxPages);
    strategyCounts.accounts = res.items.length;
    if (res.after) truncated = true;
    for (const p of res.items) {
      if (p?.id) strategy1Ids.add(String(p.id));
      recordPage(p);
    }
  } catch (err) {
    recordErr("me/accounts", err);
  }

  // Strategy 2: debug_token granular_scopes across all Page scopes (uses `nodeFields`)
  if (appId && appSecret) {
    try {
      const debugData = await graph("debug_token", `${appId}|${appSecret}`, {
        params: { input_token: userAccessToken }
      });
      const targetIds = new Set();
      for (const gs of debugData?.data?.granular_scopes || []) {
        if (PAGE_GRANULAR_SCOPES.has(gs?.scope) && Array.isArray(gs?.target_ids)) {
          for (const rawId of gs.target_ids) {
            const id = String(rawId);
            if (/^\d+$/.test(id)) targetIds.add(id);
          }
        }
      }
      const missingOrIncomplete = [...targetIds].filter((id) => {
        const existing = pageMap.get(id);
        return !existing || !existing.access_token || (wantsIg && !existing.instagram_business_account);
      });
      for (let i = 0; i < missingOrIncomplete.length; i += batchSize) {
        const batch = missingOrIncomplete.slice(i, i + batchSize);
        const fetched = await Promise.all(
          batch.map((pageId) => {
            hydratedIds.add(pageId);
            return graph(pageId, userAccessToken, { params: { fields: nodeFields } }).catch((err) => {
              recordErr(`page/${pageId}`, err);
              return null;
            });
          })
        );
        for (const p of fetched) {
          if (p && p.id && !p.error) {
            strategyCounts.granular++;
            recordPage(p);
          }
        }
      }
    } catch (err) {
      recordErr("debug_token", err);
    }
  }

  // Strategy 3: Business Manager portfolios (owned_pages + client_pages, bounded concurrency, uses `nodeFields`)
  try {
    const bizRes = await graphList("me/businesses", userAccessToken, { fields: "id,name", limit: 100 }, maxBizPages);
    if (bizRes.after) truncated = true;
    const validBizIds = bizRes.items
      .map((biz) => String(biz?.id || ""))
      .filter((bizId) => /^\d+$/.test(bizId));
    const step = Math.max(1, Number(bizConcurrency) || 5);
    for (let i = 0; i < validBizIds.length; i += step) {
      const bizBatch = validBizIds.slice(i, i + step);
      await Promise.all(
        bizBatch.map(async (bizId) => {
          for (const [edge, counterKey] of [["owned_pages", "businessOwned"], ["client_pages", "businessClient"]]) {
            try {
              const edgeRes = await graphList(`${bizId}/${edge}`, userAccessToken, { fields: nodeFields, limit: 100 }, maxPages);
              strategyCounts[counterKey] += edgeRes.items.length;
              if (edgeRes.after) truncated = true;
              for (const p of edgeRes.items) {
                if (p?.id) bizDiscoveredIds.add(String(p.id));
                recordPage(p);
              }
            } catch (err) {
              recordErr(`${bizId}/${edge}`, err);
            }
          }
        })
      );
    }
  } catch (err) {
    recordErr("me/businesses", err);
  }

  // Post-Strategy-3 hydration pass: fetch /{pageId}?fields=${nodeFields} for any discovered page
  // missing access_token, or Business Manager pages missing instagram_business_account when requested.
  const needsHydration = Array.from(pageMap.values())
    .filter((p) => {
      if (hydratedIds.has(p.id)) return false;
      if (!p.access_token) return true;
      if (wantsIg && bizDiscoveredIds.has(p.id) && !strategy1Ids.has(p.id) && !p.instagram_business_account) return true;
      return false;
    })
    .map((p) => p.id);

  for (let i = 0; i < needsHydration.length; i += batchSize) {
    const batch = needsHydration.slice(i, i + batchSize);
    const hydrated = await Promise.all(
      batch.map((pageId) => {
        hydratedIds.add(pageId);
        return graph(pageId, userAccessToken, { params: { fields: nodeFields } }).catch((err) => {
          recordErr(`hydrate/${pageId}`, err);
          return null;
        });
      })
    );
    for (const p of hydrated) {
      if (p && p.id && !p.error) {
        strategyCounts.hydrated++;
        recordPage(p);
      }
    }
  }

  return {
    pages: Array.from(pageMap.values()),
    truncated,
    warnings,
    errorCodes,
    strategyCounts
  };
}
export const random = () => crypto.randomBytes(32).toString("base64url");
function deriveKey(raw) {
  const secret = String(raw || "").trim();
  if (!secret) return null;
  return /^[a-f\d]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : crypto.createHash("sha256").update(secret).digest();
}
function key() {
  const derived = deriveKey(process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY);
  if (!derived) throw new Error("Social token encryption key is required");
  return derived;
}
function candidateKeys() {
  const keys = [key()];
  const legacyRaw = process.env.ENCRYPTION_LEGACY_KEYS || "";
  if (legacyRaw) {
    for (const pair of legacyRaw.split(",")) {
      const idx = pair.indexOf(":");
      const secret = idx > 0 ? pair.slice(idx + 1) : pair;
      const derived = deriveKey(secret);
      if (derived) keys.push(derived);
    }
  }
  return keys;
}
export function seal(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(x => x.toString("base64url")).join(".");
}
export function open(value) {
  if (typeof value !== "string") throw new Error("Invalid encrypted token");
  const parts = value.split(".");
  if (parts.length !== 3) throw new Error("Malformed encrypted token");
  const [iv, tag, data] = parts.map(x => Buffer.from(x, "base64url"));
  let lastErr;
  for (const k of candidateKeys()) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", k, iv);
      decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString());
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Unable to decrypt social token");
}

// Social tokens use a separate unversioned envelope. Check the active key
// before rewrapping so a repeated rotation does not rewrite current tokens.
export function rewrapSocialToken(value) {
  const plaintext = open(value);
  try {
    const [iv, tag, data] = value.split(".").map(x => Buffer.from(x, "base64url"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    Buffer.concat([decipher.update(data), decipher.final()]);
    return { changed: false, value };
  } catch {
    return { changed: true, value: seal(plaintext) };
  }
}
export function verifySignature(body, signature, secret = process.env.META_APP_SECRET) {
  if (!secret || !/^sha256=[a-f\d]{64}$/i.test(signature || "")) return false;
  const expected = crypto.createHmac("sha256", secret).update(body).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}
export async function graph(path, token, { method = "GET", params = {}, body } = {}) {
  if (!/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(path) || path.split("/").some(s=>s==="." || s==="..")) throw new Error("Invalid Graph path");
  const url = new URL(`https://graph.facebook.com/${version()}/${path}`);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  const response = await fetch(url, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000), cache: "no-store"
  });
  const rawText = await response.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    if (!response.ok) {
      const error = new Error(`Meta returned non-JSON HTTP ${response.status}`);
      error.httpStatus = response.status;
      throw error;
    }
    throw new Error("Meta returned an unreadable response");
  }
  if (!response.ok || data.error) {
    const error = new Error(data.error?.message || "Meta request failed");
    error.metaCode = data.error?.code;
    error.httpStatus = response.status;
    throw error;
  }
  return data;
}
// Use cursors with the fixed Graph host. Never follow token-bearing paging URLs.
export async function graphList(path, token, params = {}, maxPages = 20) {
  let after, items = [];
  for (let n = 0; n < maxPages; n++) {
    const data = await graph(path, token, { params: { ...params, after } });
    items.push(...(data.data || []));
    const next = data.paging?.next && data.paging?.cursors?.after;
    if (!next || next === after) return { items, after: null };
    after = next;
  }
  return { items, after };
}
export function messagingWindow(lastIncoming, now = Date.now()) {
  const time = new Date(lastIncoming || 0).getTime();
  return Number.isFinite(time) && time > 0 && time <= now && now - time < 86400000;
}
