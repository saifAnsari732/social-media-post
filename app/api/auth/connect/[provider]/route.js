import { NextResponse } from "next/server";

function getPublicOrigin(req) {
  const proto = req.headers.get("x-forwarded-proto") || (req.nextUrl.protocol ? req.nextUrl.protocol.replace(":", "") : "https");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (host) return `${proto}://${host}`;
  return req.nextUrl.origin;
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
  const userId = req.nextUrl.searchParams.get("userId") || "anonymous";
  const returnTo = req.nextUrl.searchParams.get("returnTo") || null;
  const state = Buffer.from(JSON.stringify({ userId, provider, returnTo })).toString("base64url");

  const origin = getPublicOrigin(req);
  const metaAppId = process.env.META_APP_ID || "1401279338528045";
  const threadsAppId = process.env.THREADS_APP_ID || process.env.NEXT_PUBLIC_THREADS_APP_ID || process.env.META_APP_ID || "1401279338528045";
  const metaRedirectUri = resolveRedirectUri(process.env.META_REDIRECT_URI, origin, "/api/auth/callback/facebook");
  const threadsRedirectUri = resolveRedirectUri(process.env.THREADS_REDIRECT_URI, origin, "/api/auth/callback/threads");

  // Always match the active request domain (ignores stale vercel.app env vars on custom domains)
  const youtubeRedirectUri = resolveRedirectUri(process.env.YOUTUBE_REDIRECT_URI, origin, "/api/auth/callback/youtube");
  const googleRedirectUri = resolveRedirectUri(process.env.GMB_REDIRECT_URI, origin, "/api/auth/callback/youtube");

  // Use ONLY Meta App Review approved scopes in Live Mode (App ID 1401279338528045)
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
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${scopes}`;
    },
    google: () => {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/gmb?error=${encodeURIComponent("Google Client ID is not configured. Add GOOGLE_CLIENT_ID in environment variables.")}`;
      }
      const scopes = encodeURIComponent("https://www.googleapis.com/auth/business.manage openid profile email");
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${scopes}`;
    },
    youtube: () => {
      const clientId = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("YouTube / Google Client ID is not configured.")}`;
      }
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(
        youtubeRedirectUri
      )}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${encodeURIComponent(
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/yt-analytics.readonly openid profile email"
      )}`;
    },
    facebook: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(fbScopes)}`,
    instagram: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(igScopes)}`,
    twitter: () => {
      const clientId = process.env.TWITTER_CLIENT_ID || "VTlKbUkwVjU4emwzaFZ0S3BnUWM6MTpjaQ";
      const redirectUri = process.env.TWITTER_REDIRECT_URI || `${origin}/api/auth/callback/twitter`;
      return `https://twitter.com/i/oauth2/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&scope=${encodeURIComponent(
        "tweet.read tweet.write users.read offline.access"
      )}&state=${state}&code_challenge=yDiyogOBAhICYCLz2kezunB7Mo0MdVRIQMs7tRbJmLE&code_challenge_method=S256`;
    },
    linkedin: () => {
      const defaultScopes = process.env.LINKEDIN_ENABLE_ORG_SCOPES === "true"
        ? "r_basicprofile w_member_social w_organization_social r_organization_social rw_organization_admin r_member_postAnalytics r_organization_social_feed w_organization_social_feed"
        : "r_basicprofile w_member_social";
      const customScopes = process.env.LINKEDIN_SCOPES || process.env.LINKEDIN_SCOPE;
      const linkedinScope = customScopes || defaultScopes;
      const clientId = process.env.LINKEDIN_CLIENT_ID || "773tr63mzh5qpv";
      const redirectUri = process.env.LINKEDIN_REDIRECT_URI || `${origin}/api/auth/callback/linkedin`;
      return `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&state=${state}&scope=${encodeURIComponent(linkedinScope)}`;
    },
    threads: () => {
      const redirectUri = threadsRedirectUri;
      return `https://threads.net/oauth/authorize?client_id=${threadsAppId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&scope=threads_basic,threads_content_publish&response_type=code&state=${state}`;
    },
    pinterest: () => {
      const clientId = process.env.PINTEREST_CLIENT_ID;
      const redirectUri = process.env.PINTEREST_REDIRECT_URI || `${origin}/api/auth/callback/pinterest`;
      if (!clientId) {
        return `${origin}/accounts?error=${encodeURIComponent("Pinterest Client ID is not configured. Please add PINTEREST_CLIENT_ID in settings.")}`;
      }
      return `https://www.pinterest.com/oauth/?client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=code&scope=${encodeURIComponent(
        "boards:read,boards:write,pins:read,pins:write,user_accounts:read"
      )}&state=${state}`;
    },
    tiktok: () =>
      `https://www.tiktok.com/v2/auth/authorize?client_key=${process.env.TIKTOK_CLIENT_KEY}&redirect_uri=${process.env.TIKTOK_REDIRECT_URI}&response_type=code&state=${state}&scope=video.publish`,
  };

  const builder = AUTH_URLS[provider];
  if (!builder) return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
  return NextResponse.redirect(builder());
}
