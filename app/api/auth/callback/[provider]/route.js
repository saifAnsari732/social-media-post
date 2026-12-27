import { NextResponse } from "next/server";
import { upsertAccount, upsertAdAccount } from "@/lib/db";
import { getOrganizationContext } from "@/lib/security/tenant";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import clientPromise from "@/lib/mongodb";
import { serverCache } from "@/lib/cache";
import { consumeOAuthState, auditSocialConnection } from "@/lib/security/socialIntegration";
import { graphList, discoverMetaPages, version } from "@/lib/social/meta.mjs";
import { businessLocations, deriveLocationStatus, GBP_OAUTH_SCOPE } from "@/lib/googleBusiness.mjs";
import { enqueueGmbSyncJob, recordGmbAuditLog } from "@/lib/gmbSync.mjs";

function getPublicOrigin(req) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  const fallback = req?.nextUrl?.origin || "https://postflyr.kisandigital.org";
  const proto = req?.headers?.get("x-forwarded-proto") || (req?.nextUrl?.protocol ? req.nextUrl.protocol.replace(":", "") : "https");
  const fwdHost = req?.headers?.get("x-forwarded-host") || req?.headers?.get("host");
  if (fwdHost) {
    const candidate = `${proto}://${fwdHost}`;
    const allowed = new Set(
      (process.env.CORS_ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    allowed.add(fallback);
    if (configured) { try { allowed.add(new URL(configured).origin); } catch {} }
    if (process.env.VERCEL_URL) allowed.add(`https://${process.env.VERCEL_URL}`);
    if (allowed.has(candidate)) return candidate;
  }
  if (configured) { try { return new URL(configured).origin; } catch {} }
  return fallback;
}

function resolveRedirectUri(envUri, origin, fallbackPath) {
  if (envUri) {
    try {
      if (new URL(envUri).origin === origin) return envUri;
    } catch {}
  }
  return `${origin}${fallbackPath}`;
}

async function exchangeToken(provider, code, req, codeVerifier = null) {
  const requestOrigin = getPublicOrigin(req);
  const youtubeRedirectUri = resolveRedirectUri(process.env.YOUTUBE_REDIRECT_URI, requestOrigin, "/api/auth/callback/youtube");
  switch (provider) {
    case "gmb":
    case "google": {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET;
      const redirectUri = resolveRedirectUri(process.env.GMB_REDIRECT_URI, requestOrigin, "/api/auth/callback/gmb");
      const params = {
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      };
      if (codeVerifier) params.code_verifier = codeVerifier;
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params)
      });
      return res.json();
    }
    case "youtube": {
      const clientId = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
      const redirectUri = youtubeRedirectUri;
      const params = {
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      };
      if (codeVerifier) params.code_verifier = codeVerifier;
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params)
      });
      return res.json();
    }
    case "facebook":
    case "instagram":
    case "meta_ads":
    case "facebook_ads": {
      const appId = process.env.META_APP_ID;
      const appSecret = process.env.META_APP_SECRET;
      // Both facebook and instagram use the facebook redirect URI matching the active domain
      const redirectUri = resolveRedirectUri(
        process.env.META_REDIRECT_URI,
        requestOrigin,
        "/api/auth/callback/facebook"
      );

      // Step 1: Get short-lived user access token
      const graphVersion = version();
      const shortTokenRes = await fetch(
        `https://graph.facebook.com/${graphVersion}/oauth/access_token?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(appSecret)}&code=${encodeURIComponent(code)}`
      );
      const shortToken = await shortTokenRes.json();
      if (shortToken.error) return shortToken;

      // Step 2: Exchange for long-lived user access token (60 days)
      // This is CRITICAL - long-lived tokens return ALL pages, not just test pages
      const longTokenRes = await fetch(
        `https://graph.facebook.com/${graphVersion}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(shortToken.access_token)}`
      );
      const longToken = await longTokenRes.json();

      if (longToken.error) {
        console.warn("[Meta] Could not get long-lived token, using short-lived fallback.");
        return shortToken; // fallback to short-lived
      }

      return { ...longToken, short_token: shortToken.access_token };
    }
    case "twitter": {
      const clientId = process.env.TWITTER_CLIENT_ID || "";
      const clientSecret = process.env.TWITTER_CLIENT_SECRET || "";
      if (!clientId || !clientSecret) {
        return { error: "Twitter OAuth credentials are not configured in environment variables." };
      }
      const redirectUri = resolveRedirectUri(process.env.TWITTER_REDIRECT_URI, requestOrigin, "/api/auth/callback/twitter");
      const basicAuth = Buffer.from(
        `${clientId}:${clientSecret}`
      ).toString("base64");
      const res = await fetch("https://api.twitter.com/2/oauth2/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basicAuth}`
        },
        body: new URLSearchParams({
          code,
          grant_type: "authorization_code",
          client_id: clientId,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier || ""
        })
      });
      return res.json();
    }
    case "linkedin": {
      const clientId = process.env.LINKEDIN_CLIENT_ID;
      const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        return { error: "LinkedIn OAuth credentials are not configured in environment variables." };
      }
      const redirectUri = resolveRedirectUri(process.env.LINKEDIN_REDIRECT_URI, requestOrigin, "/api/auth/callback/linkedin");
      const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri
        })
      });
      return res.json();
    }
    case "threads": {
      const appId = process.env.THREADS_APP_ID || process.env.NEXT_PUBLIC_THREADS_APP_ID || process.env.META_APP_ID;
      const appSecret = process.env.THREADS_APP_SECRET || process.env.META_APP_SECRET;
      if (!appId || !appSecret) {
        return { error: "Threads OAuth credentials are not configured in environment variables." };
      }
      const redirectUri = resolveRedirectUri(process.env.THREADS_REDIRECT_URI, requestOrigin, "/api/auth/callback/threads");

      // Step 1: Exchange code for short-lived token
      const res = await fetch("https://graph.threads.net/oauth/access_token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: appId,
          client_secret: appSecret,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
          code
        })
      });
      const shortToken = await res.json();
      if (shortToken.error || !shortToken.access_token) return shortToken;

      // Step 2: Exchange for long-lived access token (60 days)
      try {
        const longRes = await fetch(
          `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(appSecret)}&access_token=${encodeURIComponent(shortToken.access_token)}`
        );
        const longToken = await longRes.json();
        console.log("[Threads] Long-lived token response:", JSON.stringify({ expires_in: longToken.expires_in, hasToken: !!longToken.access_token }));
        if (longToken.access_token) {
          return { ...longToken, user_id: shortToken.user_id || longToken.user_id };
        }
      } catch (err) {
        console.warn("[Threads] Failed to exchange long-lived token, using short-lived fallback:", err);
      }

      return shortToken;
    }
    case "pinterest": {
      const basicAuth = Buffer.from(
        `${process.env.PINTEREST_CLIENT_ID}:${process.env.PINTEREST_CLIENT_SECRET}`
      ).toString("base64");
      const res = await fetch("https://api.pinterest.com/v5/oauth/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basicAuth}`
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: resolveRedirectUri(process.env.PINTEREST_REDIRECT_URI, requestOrigin, "/api/auth/callback/pinterest")
        })
      });
      return res.json();
    }
    default:
      throw new Error("Unknown provider");
  }
}

// ─── Fetch ALL Facebook pages via shared multi-strategy discovery ───────────
async function fetchAllMetaPages(userAccessToken, { includeInstagram = false } = {}) {
  const BASE_PAGE_FIELDS = "id,name,fan_count,access_token,category,picture,tasks";
  const IG_FIELDS =
    "instagram_business_account{id,username,name,profile_picture_url,followers_count,biography,website}";
  const requestedFields = includeInstagram ? `${BASE_PAGE_FIELDS},${IG_FIELDS}` : BASE_PAGE_FIELDS;
  let result = await discoverMetaPages(userAccessToken, { fields: requestedFields });
  const hasPermError =
    (result.errorCodes || []).some((code) => code === 10 || code === 200) ||
    (result.warnings || []).some((w) => /\(#(?:10|200)\)|permission|instagram_business_account/i.test(w));
  if (includeInstagram && hasPermError && (result.pages.length === 0 || (result.strategyCounts?.accounts || 0) === 0)) {
    console.warn("[Meta] Discovery hit permission error with IG fields (#10/#200); retrying without IG fields.");
    const retry = await discoverMetaPages(userAccessToken, { fields: BASE_PAGE_FIELDS });
    const merged = new Map();
    for (const p of retry.pages || []) merged.set(String(p.id), p);
    for (const p of result.pages || []) {
      const id = String(p.id);
      const prev = merged.get(id);
      merged.set(id, prev ? { ...prev, ...p, access_token: p.access_token || prev.access_token } : p);
    }
    result = {
      ...retry,
      pages: Array.from(merged.values()),
      truncated: Boolean(result.truncated || retry.truncated)
    };
  }
  console.log("[Meta] Multi-strategy discovery summary:", JSON.stringify({
    totalUnique: result.pages.length,
    truncated: result.truncated,
    strategyCounts: result.strategyCounts,
    warningCount: result.warnings.length
  }));
  return result;
}

// ─── Fetch ALL LinkedIn Organization / Company Pages (paginated ACLs) ──────
async function fetchAllLinkedInOrganizations(accessToken, personalSub = null) {
  const organizations = [];
  const fetchPagedAcls = async (baseUrl) => {
    const collected = [];
    let start = 0;
    const count = 100;
    for (let page = 0; page < 10; page++) {
      const sep = baseUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${baseUrl}${sep}count=${count}&start=${start}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-Restli-Protocol-Version": "2.0.0"
        },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) break;
      const data = await res.json().catch(() => ({}));
      const els = Array.isArray(data.elements) ? data.elements : [];
      collected.push(...els);
      const total = Number(data.paging?.total);
      if (els.length < count) break;
      if (Number.isFinite(total) && collected.length >= total) break;
      start += count;
    }
    return collected;
  };
  try {
    console.log("[LinkedIn] Fetching organization ACLs...");
    let elements = await fetchPagedAcls("https://api.linkedin.com/v2/organizationalEntityAcls?q=roleAssignee&state=APPROVED");

    if (elements.length === 0 && personalSub) {
      try {
        elements = await fetchPagedAcls(
          `https://api.linkedin.com/v2/organizationalEntityAcls?q=roleAssignee&roleAssignee=urn:li:person:${encodeURIComponent(personalSub)}&state=APPROVED`
        );
      } catch (errExplicit) {
        console.error("[LinkedIn] Explicit roleAssignee error:", errExplicit?.message);
      }
    }

    if (elements.length === 0) {
      try {
        elements = await fetchPagedAcls("https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&state=APPROVED");
      } catch (e) {
        console.error("[LinkedIn] Modern organizationAcls error:", e?.message);
      }
    }

    const approvedElements = (elements || []).filter((el) => !el?.state || el.state === "APPROVED");

    if (approvedElements.length > 0) {
      const orgRolesMap = new Map();
      for (const el of approvedElements) {
        const target = String(el.organizationalTarget || el.organization || "");
        if (!target) continue;
        const match = target.match(/urn:li:(?:organization|organizationBrand):([0-9]+)/);
        const orgId = match ? match[1] : target.replace(/[^0-9]/g, "");
        if (!orgId) continue;
        if (!orgRolesMap.has(orgId)) orgRolesMap.set(orgId, new Set());
        if (el.role) orgRolesMap.get(orgId).add(String(el.role));
      }

      const orgIds = Array.from(orgRolesMap.keys());
      console.log(`[LinkedIn] Found ${orgIds.length} approved organization targets:`, orgIds);

      const ORG_CONCURRENCY = 5;
      for (let i = 0; i < orgIds.length; i += ORG_CONCURRENCY) {
        const batch = orgIds.slice(i, i + ORG_CONCURRENCY);
        const batchResults = await Promise.all(
          batch.map(async (orgId) => {
            const roles = Array.from(orgRolesMap.get(orgId) || []);
            try {
              let orgRes = await fetch(
                `https://api.linkedin.com/v2/organizations/${orgId}?projection=(id,name,localizedName,vanityName,logoV2(original~:playableStreams))`,
                {
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "X-Restli-Protocol-Version": "2.0.0"
                  },
                  signal: AbortSignal.timeout(10000)
                }
              );
              let orgData = await orgRes.json().catch(() => ({}));

              if (!orgRes.ok || orgData.error || !orgData.id) {
                console.log(`[LinkedIn] Trying basic organization endpoint for Org ${orgId}...`);
                orgRes = await fetch(`https://api.linkedin.com/v2/organizations/${orgId}`, {
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "X-Restli-Protocol-Version": "2.0.0"
                  },
                  signal: AbortSignal.timeout(10000)
                });
                orgData = await orgRes.json().catch(() => ({}));
              }

              const orgName =
                orgData.localizedName ||
                orgData.name?.localized?.en_US ||
                (orgData.name && typeof orgData.name === "string" ? orgData.name : null) ||
                orgData.vanityName ||
                `LinkedIn Company Page (${orgId})`;

              const vanity = orgData.vanityName || null;
              let logoUrl = null;
              try {
                const streams = orgData.logoV2?.["original~"]?.elements;
                if (streams && streams.length > 0) {
                  logoUrl = streams[0].identifiers?.[0]?.identifier || null;
                }
              } catch {}

              return {
                id: orgId,
                urn: `urn:li:organization:${orgId}`,
                name: orgName,
                vanityName: vanity,
                avatar: logoUrl,
                roles
              };
            } catch (orgErr) {
              console.error(`[LinkedIn] Error fetching Org ${orgId}:`, orgErr);
              return {
                id: orgId,
                urn: `urn:li:organization:${orgId}`,
                name: `LinkedIn Page (${orgId})`,
                vanityName: null,
                avatar: null,
                roles
              };
            }
          })
        );
        organizations.push(...batchResults);
      }
    }
  } catch (err) {
    console.error("[LinkedIn] Exception in fetchAllLinkedInOrganizations:", err);
  }

  return organizations;
}

export async function GET(req, { params }) {
  const { provider } = params;
  if (provider === "tiktok") return NextResponse.json({ error:"This integration is no longer available." },{ status:410 });
  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const oauthError = req.nextUrl.searchParams.get("error");
  const oauthErrorDesc = req.nextUrl.searchParams.get("error_description");

  // Validate single-use server-side OAuth state & PKCE verifier (prevents CSRF & account hijacking)
  let userId = null;
  let organizationId = null;
  let originalProvider = provider;
  let returnTo = null;
  let codeVerifier = null;

  const requestOrigin = getPublicOrigin(req);
  try {
    const verifiedState = await consumeOAuthState(stateParam, provider);
    userId = verifiedState.userId;
    organizationId = verifiedState.organizationId;
    originalProvider = verifiedState.provider || provider;
    returnTo = verifiedState.returnTo;
    codeVerifier = verifiedState.codeVerifier;
  } catch (stateErr) {
    return NextResponse.redirect(
      new URL(`/accounts?error=${encodeURIComponent(`OAuth security check failed: ${stateErr.message}`)}`, requestOrigin)
    );
  }

  // Handle OAuth denial/error from provider
  if (oauthError) {
    const msg = oauthErrorDesc || oauthError;
    const dest = returnTo || (originalProvider === "meta_ads" ? "/ads" : "/accounts");
    return NextResponse.redirect(
      new URL(`${dest}?error=` + encodeURIComponent(`OAuth denied: ${msg}`), requestOrigin)
    );
  }

  if (!code) {
    const dest = returnTo || (originalProvider === "meta_ads" ? "/ads" : "/accounts");
    return NextResponse.redirect(new URL(`${dest}?error=missing_code`, requestOrigin));
  }

  const membership = await getOrganizationContext(userId, organizationId);
  const user = await (await clientPromise).db("postfly").collection("users").findOne({ userId });
  if (!membership || !user || ["suspended", "blocked"].includes(String(user.status).toLowerCase()) ||
      membership.organization.status === "Suspended" || !await hasPermission({ user, userId, organizationId, orgRole: membership.membership.role }, PERMISSIONS.MANAGE_INTEGRATIONS)) {
    return NextResponse.redirect(new URL("/accounts?error=Workspace%20access%20expired", requestOrigin));
  }

  try {
    const tokenData = await exchangeToken(originalProvider, code, req, codeVerifier);
    const tokenExpiresAt = tokenData?.expires_in
      ? new Date(Date.now() + Number(tokenData.expires_in) * 1000).toISOString()
      : null;

    if (tokenData.error || !tokenData.access_token) {
      throw new Error(
        `Token exchange failed: ${tokenData.error_description || tokenData.error}`
      );
    }

    await auditSocialConnection({
      action: "connect",
      userId,
      organizationId,
      platform: originalProvider,
      providerAccountId: provider,
      details: { tokenExpiresAt }
    });

    // ── Meta Ads Manager & Ad Accounts (Dedicated Flow) ──────────────────────
    if (
      (originalProvider === "meta_ads" || originalProvider === "facebook_ads" || returnTo === "/ads") &&
      tokenData.access_token
    ) {
      try {
        const discovery = await graphList("me/adaccounts", tokenData.access_token, {
          fields:"id,name,account_id,account_status,currency,amount_spent,balance", limit:50
        });
        const adAccData = {data:discovery.items};

        let savedCount = 0;
        if (adAccData.data && adAccData.data.length > 0) {
          for (const adAcc of adAccData.data) {
            const formattedId = adAcc.id.startsWith("act_") ? adAcc.id : `act_${adAcc.account_id || adAcc.id}`;
            await upsertAdAccount({
              userId,
              organizationId,
              accountId: formattedId,
              name: adAcc.name || `Meta Ad Account (${adAcc.account_id || adAcc.id})`,
              currency: adAcc.currency || "INR",
              status: adAcc.account_status === 1 ? "Active" : "Inactive",
              spent: adAcc.amount_spent ? Number(adAcc.amount_spent) / 100 : 0,
              accessToken: tokenData.access_token,
              connectedAt: new Date().toISOString()
            });
            savedCount++;
          }
        } else {
          throw new Error("Meta returned no accessible ad accounts.");
        }

        return NextResponse.redirect(
          new URL(`/ads?connected=meta_ads&count=${savedCount}`, requestOrigin)
        );
      } catch (adErr) {
        console.error("[Meta Ads] Account sync failed", adErr.name);
        return NextResponse.redirect(
          new URL("/ads?error=" + encodeURIComponent("Meta ad account sync failed. Check permissions and account access."), requestOrigin)
        );
      }
    }

    // ── GMB (Google Business Profile) OAuth ──────────────────────────────────
    if ((provider === "gmb" || provider === "google" || originalProvider === "gmb") && tokenData.access_token) {
      try {
        const headers = { Authorization: `Bearer ${tokenData.access_token}` };
        const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(10000)
        });
        if (!userRes.ok) throw new Error("Google Business Profile could not verify the Google identity.");
        const profileData = await userRes.json();
        const accountEmail = profileData?.email;
        if (!accountEmail) throw new Error("Google did not return an email for this connection.");

        const gmbScopes = typeof tokenData.scope === "string"
          ? tokenData.scope.split(/[\s,]+/).filter(Boolean)
          : [];
        const hasBusinessScope = !gmbScopes.length || gmbScopes.some((s) => s === GBP_OAUTH_SCOPE || s.includes("business.manage"));
        if (!hasBusinessScope) {
          throw new Error("Google Business Profile permission (business.manage) was not granted. Please approve Business Profile access during consent.");
        }

        let accounts = [];
        let locations = [];
        let connectionStatus = "active";
        let syncError = null;
        try {
          const discovered = await businessLocations(tokenData.access_token);
          accounts = discovered.accounts || [];
          locations = discovered.locations || [];
          if (!accounts.length) {
            connectionStatus = "no_profiles";
          } else if (discovered.partialErrors?.length) {
            syncError = discovered.partialErrors[0]?.message || null;
          }
        } catch (discErr) {
          if (discErr?.code === "approval_required" || discErr?.code === "permission_denied") {
            connectionStatus = discErr.code;
            syncError = discErr.message;
          } else {
            connectionStatus = "sync_pending";
            syncError = discErr?.message || "Initial profile discovery pending.";
          }
        }

        const nowIso = new Date().toISOString();
        const db = (await clientPromise).db("postfly");
        const existingGmb = await db.collection("accounts").findOne({
          platform: "gmb",
          providerAccountId: accountEmail,
          ...(organizationId ? { organizationId } : { userId })
        });

        const fetchedLocationsCount = locations.length;
        await upsertAccount({
          platform: "gmb",
          providerAccountId: accountEmail,
          userId,
          organizationId,
          accessToken: tokenData.access_token,
          ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
          ...(gmbScopes.length ? { grantedScopes: gmbScopes } : {}),
          tokenExpiresAt: new Date(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000).toISOString(),
          name: profileData.name || accountEmail,
          googleProfile: {
            email: accountEmail,
            name: profileData.name || accountEmail,
            picture: profileData.picture || ""
          },
          googleBusinessAccounts: accounts,
          connectionStatus,
          syncError,
          ...(existingGmb ? { reconnectedAt: nowIso } : { connectedAt: nowIso }),
          ...(connectionStatus === "active" && !syncError ? { lastSyncedAt: nowIso } : {}),
          raw: { locationsCount: fetchedLocationsCount, accountsCount: accounts.length }
        });

        const savedGmb = await db.collection("accounts").findOne({
          platform: "gmb",
          providerAccountId: accountEmail,
          ...(organizationId ? { organizationId } : { userId })
        });
        if (savedGmb?._id && locations.length > 0) {
          const tenantOrgId = organizationId || userId;
          const accountDbIdStr = String(savedGmb._id);
          for (const loc of locations) {
            if (!loc?.locationId) continue;
            const addr = loc.raw?.storefrontAddress || {};
            const formattedAddress = [
              ...(addr.addressLines || []),
              addr.locality,
              addr.administrativeArea,
              addr.postalCode,
              addr.regionCode
            ].filter(Boolean).join(", ");
            const derivedStatus = deriveLocationStatus(loc.raw, null, []);
            const existingLoc = await db.collection("gmb_locations").findOne(
              { organizationId: tenantOrgId, locationId: loc.locationId },
              { projection: { accountDbId: 1 } }
            ).catch(() => null);
            const preservedIds = Array.from(new Set([
              accountDbIdStr,
              ...(existingLoc?.accountDbId ? [String(existingLoc.accountDbId)] : [])
            ]));
            await db.collection("gmb_locations").updateOne(
              { organizationId: tenantOrgId, locationId: loc.locationId },
              {
                $set: {
                  organizationId: tenantOrgId,
                  userId,
                  accountDbId: accountDbIdStr,
                  googleEmail: accountEmail,
                  accountId: loc.accountId,
                  accountName: loc.accountName,
                  accountRole: loc.accountRole,
                  accountType: loc.accountType,
                  locationId: loc.locationId,
                  title: loc.title || loc.raw?.title || "Untitled Business",
                  storeCode: loc.raw?.storeCode || "",
                  primaryCategory: loc.raw?.categories?.primaryCategory?.displayName || "",
                  primaryCategoryId: loc.raw?.categories?.primaryCategory?.name || "",
                  additionalCategories: (loc.raw?.categories?.additionalCategories || []).map((c) => ({
                    name: c.name || "",
                    displayName: c.displayName || ""
                  })),
                  description: loc.raw?.profile?.description || "",
                  primaryPhone: loc.raw?.phoneNumbers?.primaryPhone || "",
                  websiteUri: loc.raw?.websiteUri || "",
                  formattedAddress,
                  storefrontAddress: loc.raw?.storefrontAddress || null,
                  serviceArea: loc.raw?.serviceArea || null,
                  regularHours: loc.raw?.regularHours || null,
                  specialHours: loc.raw?.specialHours || null,
                  openInfo: loc.raw?.openInfo || null,
                  metadata: loc.raw?.metadata || null,
                  serviceItems: loc.raw?.serviceItems || [],
                  labels: loc.raw?.labels || [],
                  status: derivedStatus.code,
                  statusLabel: derivedStatus.label,
                  verified: derivedStatus.verified,
                  statusRecovery: derivedStatus.recovery || null,
                  stale: false,
                  staleAt: null,
                  lastSyncedAt: nowIso,
                  updatedAt: nowIso
                },
                $addToSet: { accountDbIds: { $each: preservedIds } },
                $setOnInsert: { createdAt: nowIso }
              },
              { upsert: true }
            ).catch((locErr) => console.warn("[GMB] Immediate location upsert warning:", locErr?.message));
          }
        }
        if (savedGmb?._id && accounts.length > 0) {
          await enqueueGmbSyncJob(db, {
            organizationId: organizationId || userId,
            accountDbId: String(savedGmb._id),
            kind: "full_sync",
            dedupeKey: `oauth:${savedGmb._id}`
          }).catch(() => {});
        }
        await auditSocialConnection({
          action: existingGmb ? "reconnect" : "connect",
          userId,
          organizationId,
          platform: "gmb",
          accountName: accountEmail,
          providerAccountId: accountEmail,
          details: { connectionStatus, accountsCount: accounts.length, locationsCount: fetchedLocationsCount }
        });
        await recordGmbAuditLog(db, {
          organizationId: organizationId || userId,
          userId,
          action: existingGmb ? "google_account_reconnected" : "google_account_connected",
          status: connectionStatus === "active" || connectionStatus === "no_profiles" ? "success" : "warning",
          error: syncError,
          metadata: { email: accountEmail, connectionStatus, accountsCount: accounts.length, locationsCount: fetchedLocationsCount }
        });

        return NextResponse.redirect(new URL(`/gmb?connected=true&email=${encodeURIComponent(accountEmail)}&count=${fetchedLocationsCount}`, requestOrigin));
      } catch (gmbErr) {
        return NextResponse.redirect(new URL("/gmb?error=" + encodeURIComponent(gmbErr.message || "Failed to link Google account"), requestOrigin));
      }
    }

    // ── YouTube (discover ALL accessible channels, paginated) ───────────────
    let metaTruncated = false;
    let metaSkippedNoTokenCount = 0;
    if (provider === "youtube" && tokenData.access_token) {
      const channels = [];
      let pageToken = "";
      for (let page = 0; page < 5; page++) {
        const suffix = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
        const channelRes = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=50${suffix}`,
          { headers: { Authorization: `Bearer ${tokenData.access_token}` }, redirect: "error", signal: AbortSignal.timeout(10000) }
        );
        if (!channelRes.ok) throw new Error("YouTube channel lookup failed (HTTP " + channelRes.status + ").");
        const channelData = await channelRes.json();
        for (const ch of channelData.items || []) {
          if (/^UC[A-Za-z0-9_-]{22}$/.test(ch?.id || "")) channels.push(ch);
        }
        if (!channelData.nextPageToken || channelData.nextPageToken === pageToken) break;
        pageToken = channelData.nextPageToken;
      }
      if (!channels.length) {
        throw new Error("YouTube returned no channel for this account. Choose a Google account with an accessible YouTube channel.");
      }
      const ytScopes = typeof tokenData.scope === "string" ? tokenData.scope.split(/\s+/).filter(Boolean) : null;
      const seenYt = new Set();
      await Promise.all(
        channels.filter(ch => {
          if (seenYt.has(ch.id)) return false;
          seenYt.add(ch.id);
          return true;
        }).map((channel) => {
          const followers = Number(channel.statistics?.subscriberCount);
          return upsertAccount({
            platform: provider,
            providerAccountId: channel.id,
            userId,
            organizationId,
            accessToken: tokenData.access_token,
            ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
            tokenExpiresAt: new Date(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000).toISOString(),
            name: channel.snippet?.title || "YouTube channel",
            avatar: channel.snippet?.thumbnails?.default?.url || null,
            ...(ytScopes ? { grantedScopes: ytScopes } : {}),
            ...(Number.isFinite(followers) ? { followers, followersFormatted: followers > 1000 ? `${(followers / 1000).toFixed(1)}K` : String(followers) } : {}),
            connectedAt: new Date().toISOString(),
            raw: {}
          });
        })
      );

    // ── Facebook + Instagram (via Meta Graph) ────────────────────────────────
    } else if (
      (provider === "facebook" || provider === "instagram") &&
      tokenData.access_token
    ) {
      try {
        // Fetch granted permissions FIRST so FB-only connects without instagram_basic never request IG fields
        const grantedScopes = await graphList("me/permissions", tokenData.access_token)
          .then((r) => r.items.filter((x) => x.status === "granted").map((x) => x.permission))
          .catch(() => null);
        const includeInstagram = Array.isArray(grantedScopes)
          ? grantedScopes.includes("instagram_basic")
          : originalProvider === "instagram";
        const discovery = await fetchAllMetaPages(tokenData.access_token, { includeInstagram });
        const pages = discovery.pages || [];
        metaTruncated = Boolean(discovery.truncated);

        if (originalProvider === "instagram" && !pages.some(page=>page.access_token && page.instagram_business_account)) {
          throw new Error("No eligible Instagram Professional account was returned.");
        }
        const upsertPromises = [];
        const savedFBPages = [];
        const savedIGAccounts = [];

        if (pages.length > 0) {
          for (const page of pages) {
            // ── Save Facebook Page ──
            if (!page.access_token) {
              metaSkippedNoTokenCount++;
              console.warn(`[Meta] Page "${page.name}" has no page access_token, skipping FB save`);
            } else {
              const fanCount = page.fan_count || 0;
              const fbAccount = {
                platform: "facebook",
                providerAccountId: page.id,
                pageId: page.id,
                userId,
                organizationId,
                accessToken: page.access_token,
                refreshToken: null,
                name: page.name,
                category: page.category || null,
                avatar: page.picture?.data?.url || null,
                followers: fanCount,
                followersFormatted:
                  fanCount > 1000000
                    ? `${(fanCount / 1000000).toFixed(1)}M`
                    : fanCount > 1000
                    ? `${(fanCount / 1000).toFixed(1)}K`
                    : `${fanCount}`,
                ...(Array.isArray(page.tasks) ? { tasks: page.tasks } : {}),
                ...(Array.isArray(grantedScopes) ? { grantedScopes } : {}),
                connectedAt: new Date().toISOString(),
                raw: { expires_in: tokenData.expires_in, token_type: tokenData.token_type, page_id: page.id }
              };
              upsertPromises.push(upsertAccount(fbAccount));
              savedFBPages.push(page.name);
            }

            // ── Save Instagram Business Account (if linked to this page) ──
            if (page.instagram_business_account && page.access_token) {
              const igAcc = page.instagram_business_account;
              const igFollowers = igAcc.followers_count || 0;
              const igAccount = {
                platform: "instagram",
                providerAccountId: igAcc.id,
                igUserId: igAcc.id,
                linkedPageId: page.id,
                linkedPageName: page.name,
                userId,
                organizationId,
                accessToken: page.access_token, // Use PAGE token for IG API calls
                name: igAcc.name || igAcc.username || "Instagram Account",
                username: igAcc.username || null,
                avatar: igAcc.profile_picture_url || null,
                biography: igAcc.biography || null,
                website: igAcc.website || null,
                followers: igFollowers,
                followersFormatted:
                  igFollowers > 1000000
                    ? `${(igFollowers / 1000000).toFixed(1)}M`
                    : igFollowers > 1000
                    ? `${(igFollowers / 1000).toFixed(1)}K`
                    : `${igFollowers}`,
                ...(Array.isArray(page.tasks) ? { tasks: page.tasks } : {}),
                ...(Array.isArray(grantedScopes) ? { grantedScopes } : {}),
                connectedAt: new Date().toISOString(),
                raw: { page_id: page.id }
              };
              upsertPromises.push(upsertAccount(igAccount));
              savedIGAccounts.push(igAcc.username || igAcc.id);
            } else {
              console.log(
                `[Meta] Page "${page.name}" (${page.id}) has no linked Instagram Business Account`
              );
            }
          }

          console.log(
            `[Meta] Saving: ${savedFBPages.length} FB pages [${savedFBPages.join(", ")}], ` +
              `${savedIGAccounts.length} IG accounts [${savedIGAccounts.join(", ")}]`
          );

          if (upsertPromises.length > 0) {
            await Promise.all(upsertPromises);
          } else if (originalProvider === "instagram") {
            throw new Error(
              `Your Facebook Pages were found but none have a linked Instagram Professional/Business account. ` +
                `Please link your Instagram account in Meta Business Suite first.`
            );
          } else {
            throw new Error(
              `Facebook returned ${pages.length} Page(s), but none included a Page access token. ` +
                `Verify you have Full Control or Content tasks on the Page in Meta Business Suite and reconnect.`
            );
          }

        } else {
          throw new Error("No eligible Facebook Pages were returned.");
        }
      } catch (err) {
        console.error("[Meta] Failed to fetch Meta accounts:", err);
        throw new Error(err.message || "Failed to fetch Meta accounts");
      }

    // ── Threads (Full Profile & Handle Sync) ──────────────────────────────────
    } else if (provider === "threads" && tokenData.access_token) {
      let name = "Threads User";
      let username = null;
      let avatar = null;
      let providerAccountId = tokenData.user_id || null;

      try {
        const userRes = await fetch(
          "https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url,threads_biography",
          { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
        );
        if (userRes.status === 401) {
          throw new Error("Threads access token was rejected. Please reconnect.");
        }
        if (userRes.ok) {
          const userData = await userRes.json();
          if (userData.username || userData.id) {
            name = userData.name || userData.username || "Threads User";
            username = userData.username || null;
            providerAccountId = userData.id || providerAccountId;
            avatar = userData.threads_profile_picture_url || null;
          }
        }
      } catch (err) {
        if (/Threads access token was rejected/i.test(err?.message || "")) throw err;
        console.error("Failed to fetch Threads user info", err);
      }

      if (!providerAccountId) {
        throw new Error("Could not verify Threads user identity.");
      }

      const threadsScopes = typeof tokenData.scope === "string" ? tokenData.scope.split(/[\s,]+/).filter(Boolean) : null;
      await upsertAccount({
        platform: "threads",
        providerAccountId: String(providerAccountId),
        threadsUserId: String(providerAccountId),
        userId,
        organizationId,
        accessToken: tokenData.access_token,
        ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
        ...(threadsScopes?.length ? { grantedScopes: threadsScopes } : {}),
        tokenExpiresAt,
        name: name,
        username: username ? `@${username.replace(/^@/, "")}` : name,
        avatar: avatar,
        accountType: "Threads Profile",
        connectedAt: new Date().toISOString(),
        raw: {}
      });

    // ── Pinterest (User Profile + All Boards Discovery) ───────────────────────
    } else if (provider === "pinterest" && tokenData.access_token) {
      let username = null;
      let businessName = null;
      let profileImage = null;
      let accountType = "Creator";

      const userRes = await fetch("https://api.pinterest.com/v5/user_account", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      if (!userRes.ok) {
        throw new Error("Pinterest profile lookup failed.");
      }
      const userData = await userRes.json();
      if (!userData.username) {
        throw new Error("Pinterest did not return a valid username.");
      }
      username = userData.username;
      businessName = userData.business_name || null;
      profileImage = userData.profile_image || null;
      accountType = userData.account_type || "Creator";

      const pinterestScopes = typeof tokenData.scope === "string" ? tokenData.scope.split(/[\s,]+/).filter(Boolean) : null;
      const upsertPromises = [];
      const savedBoards = [];
      let defaultBoardId = null;

      // Fetch ALL Boards created by this user (cursor-paginated via bookmark)
      try {
        let bookmark = null;
        const allBoards = [];
        for (let page = 0; page < 20; page++) {
          const qs = new URLSearchParams({ page_size: "100", ...(bookmark ? { bookmark } : {}) });
          const boardsRes = await fetch(`https://api.pinterest.com/v5/boards?${qs.toString()}`, {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
          });
          if (!boardsRes.ok) {
            console.warn("[Pinterest] Boards fetch returned HTTP", boardsRes.status);
            break;
          }
          const boardsData = await boardsRes.json();
          if (Array.isArray(boardsData.items) && boardsData.items.length > 0) {
            allBoards.push(...boardsData.items);
          }
          if (!boardsData.bookmark || boardsData.bookmark === bookmark) break;
          bookmark = boardsData.bookmark;
        }

        if (allBoards.length > 0) {
          defaultBoardId = allBoards[0].id;
          const seenBoards = new Set();

          for (const board of allBoards) {
            if (!board?.id || seenBoards.has(board.id)) continue;
            seenBoards.add(board.id);
            const boardAccount = {
              platform: "pinterest",
              providerAccountId: `board_${board.id}`,
              boardId: board.id,
              boardName: board.name,
              isBoard: true,
              userId,
              organizationId,
              accessToken: tokenData.access_token,
              ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
              ...(pinterestScopes?.length ? { grantedScopes: pinterestScopes } : {}),
              tokenExpiresAt,
              name: `${businessName || username} • ${board.name}`,
              username: `@${username}/${board.name}`,
              avatar: board.media?.image_cover_url || profileImage || null,
              accountType: `Board: ${board.name}`,
              connectedAt: new Date().toISOString(),
              raw: { boardId: board.id, boardName: board.name }
            };
            upsertPromises.push(upsertAccount(boardAccount));
            savedBoards.push(board.name);
          }
        }
      } catch (boardsErr) {
        console.error("[Pinterest] Error fetching boards:", boardsErr);
      }

      // Also save the primary profile account card (with default board attached)
      const primaryAccount = {
        platform: "pinterest",
        providerAccountId: `pin_${username}`,
        boardId: defaultBoardId,
        isPrimary: true,
        userId,
        organizationId,
        accessToken: tokenData.access_token,
        ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
        ...(pinterestScopes?.length ? { grantedScopes: pinterestScopes } : {}),
        tokenExpiresAt,
        name: businessName || username || "Pinterest Account",
        username: `@${username}`,
        avatar: profileImage,
        accountType: "Pinterest Account",
        connectedAt: new Date().toISOString(),
        raw: {}
      };
      upsertPromises.push(upsertAccount(primaryAccount));

      await Promise.all(upsertPromises);

    // ── Twitter ───────────────────────────────────────────────────────────────
    } else if (provider === "twitter" && tokenData.access_token) {
      let name = null;
      let username = null;
      let providerAccountId = null;
      const userRes = await fetch("https://api.twitter.com/2/users/me", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      if (!userRes.ok) {
        throw new Error("Twitter/X profile lookup failed.");
      }
      const userData = await userRes.json();
      if (!userData?.data?.id) {
        throw new Error("Twitter/X did not return a user ID.");
      }
      name = userData.data.name || userData.data.username;
      username = userData.data.username || null;
      providerAccountId = userData.data.id;
      const twitterScopes = typeof tokenData.scope === "string" ? tokenData.scope.split(/[\s,]+/).filter(Boolean) : null;
      await upsertAccount({
        platform: "twitter",
        providerAccountId: String(providerAccountId),
        userId,
        organizationId,
        accessToken: tokenData.access_token,
        ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
        ...(twitterScopes?.length ? { grantedScopes: twitterScopes } : {}),
        tokenExpiresAt,
        name,
        ...(username ? { username } : {}),
        connectedAt: new Date().toISOString(),
        raw: {}
      });

    // ── LinkedIn (Personal Profile + All Company Pages / Organizations) ──────
    } else if (provider === "linkedin" && tokenData.access_token) {
      let personalName = "LinkedIn User";
      let personalSub = null;
      let personalPicture = null;
      let personalEmail = null;

      try {
        const userRes = await fetch("https://api.linkedin.com/v2/userinfo", {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        const userData = await userRes.json();
        console.log("[LinkedIn] /v2/userinfo response:", JSON.stringify(userData));
        if (userData.name || userData.sub) {
          personalName =
            userData.name ||
            `${userData.given_name || ""} ${userData.family_name || ""}`.trim() ||
            "LinkedIn User";
          personalSub = userData.sub;
          personalPicture = userData.picture || null;
          personalEmail = userData.email || null;
        }

        // Fallback for r_basicprofile scope via /v2/me
        if (!personalSub) {
          try {
            const meRes = await fetch("https://api.linkedin.com/v2/me", {
              headers: { Authorization: `Bearer ${tokenData.access_token}` }
            });
            const meData = await meRes.json();
            console.log("[LinkedIn] /v2/me fallback response:", JSON.stringify(meData));
            if (meData.id) {
              personalSub = meData.id;
              personalName = `${meData.localizedFirstName || ""} ${meData.localizedLastName || ""}`.trim() || personalName;
            }
          } catch (meErr) {
            console.error("[LinkedIn] /v2/me fallback error:", meErr);
          }
        }
      } catch (err) {
        console.error("Failed to fetch LinkedIn personal user info", err);
      }

      const linkedinScopes = typeof tokenData.scope === "string" ? tokenData.scope.split(/[\s,]+/).filter(Boolean) : null;
      const upsertPromises = [];
      const savedAccounts = [];

      // 1. Save Personal LinkedIn Profile
      if (personalSub) {
        const personalAccount = {
          platform: "linkedin",
          providerAccountId: personalSub,
          personUrn: `urn:li:person:${personalSub}`,
          authorUrn: `urn:li:person:${personalSub}`,
          isOrganization: false,
          userId,
          organizationId,
          accessToken: tokenData.access_token,
          ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
          ...(linkedinScopes?.length ? { grantedScopes: linkedinScopes } : {}),
          tokenExpiresAt,
          name: personalName,
          username: personalEmail || personalName,
          avatar: personalPicture,
          accountType: "Personal Profile",
          connectedAt: new Date().toISOString(),
          raw: {}
        };
        upsertPromises.push(upsertAccount(personalAccount));
        savedAccounts.push(`Personal: ${personalName}`);
      }

      // 2. Fetch and Save ALL LinkedIn Company Pages (Organizations)
      try {
        const organizations = await fetchAllLinkedInOrganizations(tokenData.access_token, personalSub);
        console.log(`[LinkedIn] Total organizations fetched: ${organizations.length}`);

        for (const org of organizations) {
          const orgAccount = {
            platform: "linkedin",
            providerAccountId: `org_${org.id}`,
            linkedinOrgId: org.id,
            isOrganization: true,
            orgUrn: org.urn,
            authorUrn: org.urn,
            personUrn: org.urn,
            userId,
            organizationId,
            accessToken: tokenData.access_token,
            ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
            ...(linkedinScopes?.length ? { grantedScopes: linkedinScopes } : {}),
            ...(Array.isArray(org.roles) && org.roles.length ? { linkedinRoles: org.roles } : {}),
            tokenExpiresAt,
            name: org.name,
            username: org.vanityName ? `linkedin.com/company/${org.vanityName}` : org.name,
            avatar: org.avatar || null,
            accountType: "Company Page",
            connectedAt: new Date().toISOString(),
            raw: { orgId: org.id, isOrganization: true, roles: org.roles || [] }
          };
          upsertPromises.push(upsertAccount(orgAccount));
          savedAccounts.push(`Company Page: ${org.name} (${org.id})`);
        }
      } catch (orgFetchErr) {
        console.error("[LinkedIn] Error fetching organization pages:", orgFetchErr);
      }

      if (upsertPromises.length > 0) {
        await Promise.all(upsertPromises);
        console.log(`[LinkedIn] Saved ${savedAccounts.length} LinkedIn accounts: [${savedAccounts.join(", ")}]`);
      } else {
        throw new Error("Could not discover a LinkedIn profile or Company Page for this account.");
      }

    // ── Generic fallback ──────────────────────────────────────
    } else if (tokenData.access_token) {
      throw new Error(`Unsupported provider callback: ${provider}`);
    }

    // Invalidate account cache so new channels appear instantly
    try {
      serverCache.delete(`accounts:${organizationId}:${userId}`);
      serverCache.delete(`accounts:${userId || "all"}`);
      serverCache.delete("accounts:all");
      serverCache.revalidateTag("accounts");
      if (organizationId) serverCache.revalidateTag(`org:${organizationId}`);
      if (userId) serverCache.revalidateTag(`user:${userId}`);
    } catch (e) {}

    // Use originalProvider in success redirect so the UI shows the right platform toast
    const successUrl = new URL("/accounts", requestOrigin);
    successUrl.searchParams.set("connected", originalProvider);
    if (metaTruncated) successUrl.searchParams.set("truncated", "1");
    if (metaSkippedNoTokenCount > 0) successUrl.searchParams.set("skippedNoTokenCount", String(metaSkippedNoTokenCount));
    return NextResponse.redirect(successUrl);
  } catch (err) {
    console.error("[Callback] Error:", err);
    const dest = returnTo || (originalProvider === "meta_ads" ? "/ads" : "/accounts");
    return NextResponse.redirect(
      new URL(`${dest}?error=` + encodeURIComponent("Connection could not be completed. Check the account permissions and try again."), requestOrigin)
    );
  }
}
