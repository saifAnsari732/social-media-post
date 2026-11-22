import { NextResponse } from "next/server";

export async function GET(req, { params }) {
  const { provider } = params;
  const userId = req.nextUrl.searchParams.get("userId") || "anonymous";
  const returnTo = req.nextUrl.searchParams.get("returnTo") || null;
  const state = Buffer.from(JSON.stringify({ userId, provider, returnTo })).toString("base64url");

  const origin = req.nextUrl.origin;
  const metaAppId = process.env.META_APP_ID || "1401279338528045";
  const threadsAppId = process.env.THREADS_APP_ID || process.env.NEXT_PUBLIC_THREADS_APP_ID || process.env.META_APP_ID || "1401279338528045";
  const metaRedirectUri = process.env.META_REDIRECT_URI || `${origin}/api/auth/callback/facebook`;
  const threadsRedirectUri = process.env.THREADS_REDIRECT_URI || `${origin}/api/auth/callback/threads`;
  const googleRedirectUri = process.env.GMB_REDIRECT_URI || process.env.YOUTUBE_REDIRECT_URI || `${origin}/api/auth/callback/gmb`;

  const AUTH_URLS = {
    gmb: () => {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
      const scopes = encodeURIComponent("https://www.googleapis.com/auth/business.manage openid profile email");
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${scopes}`;
    },
    google: () => {
      const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
      const scopes = encodeURIComponent("https://www.googleapis.com/auth/business.manage openid profile email");
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(googleRedirectUri)}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${scopes}`;
    },
    youtube: () => {
      const clientId = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
      const redirectUri = process.env.YOUTUBE_REDIRECT_URI || `${origin}/api/auth/callback/youtube`;
      return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=code&access_type=offline&prompt=consent&state=${state}&scope=${encodeURIComponent(
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/yt-analytics.readonly openid profile email"
      )}`;
    },
    facebook: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(
        "pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_metadata,pages_read_user_content,business_management"
      )}`,
    meta_ads: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(
        "ads_management,ads_read,business_management,pages_show_list,pages_read_engagement"
      )}`,
    facebook_ads: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(
        "ads_management,ads_read,business_management,pages_show_list,pages_read_engagement"
      )}`,
    instagram: () =>
      `https://www.facebook.com/v20.0/dialog/oauth?client_id=${metaAppId}&redirect_uri=${encodeURIComponent(metaRedirectUri)}&state=${state}&auth_type=rerequest&scope=${encodeURIComponent(
        "pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_metadata,instagram_basic,instagram_content_publish,instagram_manage_messages,instagram_manage_comments,instagram_manage_insights,business_management"
      )}`,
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
      // Scopes for Community Management API (social-media-Poster)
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
      // Official Meta OAuth Dialog for Threads API
      const clientId = process.env.THREADS_APP_ID || process.env.NEXT_PUBLIC_THREADS_APP_ID || process.env.META_APP_ID || "1401279338528045";
      const redirectUri = process.env.THREADS_REDIRECT_URI || `${origin}/api/auth/callback/threads`;
      return `https://threads.net/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(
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
