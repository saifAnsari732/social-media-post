import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { createOAuthState } from "@/lib/security/socialIntegration";
import { version } from "@/lib/social/meta.mjs";

function getPublicOrigin(req) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  const fallback = req.nextUrl.origin;
  const proto = req.headers.get("x-forwarded-proto") || (req.nextUrl.protocol ? req.nextUrl.protocol.replace(":", "") : "https");
  const fwdHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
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

export async function GET(req, { params }) {
  const { provider } = params;
  if (provider === "tiktok") return NextResponse.json({ error:"This integration is no longer available." },{ status:410 });
  const origin = getPublicOrigin(req);
  try {
    return await connect(req,provider,origin);
  } catch (error) {
    console.error("[OAuth start] Connection initialization failed", { provider, type:error.name });
    const dest = ["google","gmb"].includes(provider) ? "/gmb" : "/accounts";
    return NextResponse.redirect(new URL(dest+"?error="+encodeURIComponent("Connection could not start. Contact your workspace administrator if this persists."),origin));
  }
}

async function connect(req,provider,origin) {

  // Enforce authenticated session & MANAGE_INTEGRATIONS permission (prevents unauthenticated OAuth account linking)
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("Please sign in before connecting social accounts.")}`);
  }

  if (!process.env.DATABASE_URL || (process.env.NODE_ENV === "production" && !process.env.ENCRYPTION_MASTER_KEY && !process.env.TOKEN_ENCRYPTION_KEY)) {
    const dest = ["google","gmb"].includes(provider) ? "/gmb" : "/accounts";
    return NextResponse.redirect(new URL(dest+"?error="+encodeURIComponent("OAuth storage or encryption is not configured. Contact your workspace administrator."),origin));
  }

  // Only allow safe relative returnTo paths (prevents open redirect)
  const rawReturnTo = req.nextUrl.searchParams.get("returnTo") || null;
  const safeReturnTo =
    rawReturnTo && ["/accounts", "/gmb", "/ads"].includes(rawReturnTo)
      ? rawReturnTo
      : null;

  // Do not force Meta's re-consent flow for every new account. `rerequest`
  // is intended for an explicit reconnect after a user previously declined a
  // permission; forcing it on first-time users can surface Meta's temporary
  // "Feature Unavailable" gate while an app review is in progress.
  const reconnectRequested = ["1", "true", "yes"].includes(
    String(req.nextUrl.searchParams.get("reconnect") || "").toLowerCase()
  );
  const metaAuthType = reconnectRequested ? "&auth_type=rerequest" : "";

  // Generate single-use server-side OAuth state + cryptographic PKCE S256 challenge
  const { stateToken: state, codeChallenge, codeChallengeMethod } = await createOAuthState({
    userId: auth.userId,
    organizationId: auth.organizationId,
    provider,
    returnTo: safeReturnTo
  });

  const metaAppId = process.env.META_APP_ID || "";
  const threadsAppId = process.env.THREADS_APP_ID || process.env.NEXT_PUBLIC_THREADS_APP_ID || metaAppId;
  const metaRedirectUri = resolveRedirectUri(process.env.META_REDIRECT_URI, origin, "/api/auth/callback/facebook");
  const threadsRedirectUri = resolveRedirectUri(process.env.THREADS_REDIRECT_URI, origin, "/api/auth/callback/threads");
  const youtubeRedirectUri = resolveRedirectUri(process.env.YOUTUBE_REDIRECT_URI, origin, "/api/auth/callback/youtube");
  const googleRedirectUri = resolveRedirectUri(process.env.GMB_REDIRECT_URI, origin, "/api/auth/callback/gmb");

  // Minimum required Meta App Review approved scopes in Live Mode
  const fbScopes =
    process.env.META_FB_SCOPES ||
    "pages_show_list,pages_read_engagement,pages_manage_posts";
  const igScopes =
    process.env.META_IG_SCOPES ||
    "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish";

  const AUTH_URLS = {
    gmb: () => {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/gmb?error=${encodeURIComponent("Google Client ID is not configured. Add GOOGLE_CLIENT_ID in environment variables.")}`;
      }
      const scopes = encodeURIComponent("https://www.googleapis.com/auth/business.manage openid profile email");
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&code_challenge=${codeChallenge}&code_challenge_method=${codeChallengeMethod}&scope=${scopes}`;
    },
    google: () => {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/gmb?error=${encodeURIComponent("Google Client ID is not configured. Add GOOGLE_CLIENT_ID in environment variables.")}`;
      }
      const scopes = encodeURIComponent("https://www.googleapis.com/auth/business.manage openid profile email");
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&code_challenge=${codeChallenge}&code_challenge_method=${codeChallengeMethod}&scope=${scopes}`;
    },
    youtube: () => {
      const clientId = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("YouTube / Google Client ID is not configured.")}`;
      }
      // Keep first consent limited to channel discovery and publishing. Analytics is
      // requested by its own feature only after the channel is connected.
      const youtubeScopes = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly openid profile email";
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(
        youtubeRedirectUri
      )}&response_type=code&access_type=offline&prompt=consent&state=${state}&code_challenge=${codeChallenge}&code_challenge_method=${codeChallengeMethod}&scope=${encodeURIComponent(
        youtubeScopes
      )}&include_granted_scopes=true`;
    },
    facebook: () => {
      if (!metaAppId) {
        return `${origin}/accounts?error=${encodeURIComponent("Meta App ID is not configured.")}`;
      }
      return `https://www.facebook.com/${version()}/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}${metaAuthType}&scope=${encodeURIComponent(fbScopes)}`;
    },
    meta_ads: () => {
      if (!metaAppId) return `${origin}/ads?error=${encodeURIComponent("Meta App ID is not configured.")}`;
      const scopes = "ads_read,ads_management,leads_retrieval,pages_show_list,pages_read_engagement,pages_manage_metadata";
      return `https://www.facebook.com/${version()}/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}${metaAuthType}&scope=${encodeURIComponent(scopes)}`;
    },
    instagram: () => {
      if (!metaAppId) {
        return `${origin}/accounts?error=${encodeURIComponent("Meta App ID is not configured.")}`;
      }
      return `https://www.facebook.com/${version()}/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}${metaAuthType}&scope=${encodeURIComponent(igScopes)}`;
    },
    twitter: () => {
      const clientId = process.env.TWITTER_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("Twitter/X Client ID is not configured.")}`;
      }
      const redirectUri = resolveRedirectUri(process.env.TWITTER_REDIRECT_URI, origin, "/api/auth/callback/twitter");
      return `https://twitter.com/i/oauth2/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&scope=${encodeURIComponent(
        "tweet.read tweet.write users.read media.write offline.access"
      )}&state=${state}&code_challenge=${codeChallenge}&code_challenge_method=${codeChallengeMethod}`;
    },
    linkedin: () => {
      const defaultScopes =
        process.env.LINKEDIN_ENABLE_ORG_SCOPES === "true"
          ? "r_basicprofile w_member_social w_organization_social r_organization_social rw_organization_admin r_member_postAnalytics r_organization_social_feed w_organization_social_feed"
          : "r_basicprofile w_member_social";
      const linkedinScope = process.env.LINKEDIN_SCOPES || process.env.LINKEDIN_SCOPE || defaultScopes;
      const clientId = process.env.LINKEDIN_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("LinkedIn Client ID is not configured.")}`;
      }
      const redirectUri = resolveRedirectUri(process.env.LINKEDIN_REDIRECT_URI, origin, "/api/auth/callback/linkedin");
      return `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&state=${state}&scope=${encodeURIComponent(linkedinScope)}`;
    },
    threads: () => {
      if (!threadsAppId) {
        return `${origin}/accounts?error=${encodeURIComponent("Threads App ID is not configured.")}`;
      }
      return `https://threads.net/oauth/authorize?client_id=${threadsAppId}&redirect_uri=${encodeURIComponent(
        threadsRedirectUri
      )}&scope=threads_basic,threads_content_publish&response_type=code&state=${state}`;
    },
    pinterest: () => {
      const clientId = process.env.PINTEREST_CLIENT_ID || "";
      const redirectUri = resolveRedirectUri(process.env.PINTEREST_REDIRECT_URI, origin, "/api/auth/callback/pinterest");
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("Pinterest Client ID is not configured.")}`;
      }
      return `https://www.pinterest.com/oauth/?client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=code&scope=${encodeURIComponent(
        "boards:read,boards:write,pins:read,pins:write,user_accounts:read"
      )}&state=${state}`;
    }
  };

  const builder = AUTH_URLS[provider];
  if (!Object.hasOwn(AUTH_URLS, provider) || !builder) return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
  return NextResponse.redirect(builder());
}
