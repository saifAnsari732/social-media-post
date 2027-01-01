import { dispatchAuthorized } from "@/lib/scheduledPublishing.mjs";
import { firebaseAuth, hasFirebaseAdminCredentials } from "@/lib/firebaseIdentity";
import { verifySmtpConnection, emailTransport } from "@/lib/email";
import { googleAdsClient } from "@/lib/googleAds.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function GET(req) {
  if (!dispatchAuthorized(req.headers.get("authorization"), process.env.SCHEDULE_DISPATCH_SECRET)) {
    return reply({ error: "Unauthorized." }, 401);
  }
  const firebaseCheck = async () => {
    if (!hasFirebaseAdminCredentials()) return "not_configured";
    let timeout;
    try {
      await Promise.race([
        firebaseAuth().listUsers(1),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("timeout")), 12000); })
      ]);
      return "verified";
    } catch { return "failed"; }
    finally { clearTimeout(timeout); }
  };
  const [firebaseAdmin, smtp] = await Promise.all([firebaseCheck(), verifySmtpConnection()]);
  const ads = googleAdsClient();
  return reply({
    firebaseAdmin, smtp, emailTransport: emailTransport(),
    // Google Ads API access is now managed by the OAuth Cloud project.
    googleAdsConfigured: Boolean(ads.clientId && ads.clientSecret),
    googleAdsServiceAccountConfigured: Boolean(process.env.GOOGLE_ADS_WIF_ORGANIZATION &&
      process.env.GOOGLE_ADS_WIF_OPERATOR && process.env.GOOGLE_ADS_WIF_CUSTOMER &&
      process.env.GOOGLE_ADS_WIF_AUDIENCE && process.env.GOOGLE_ADS_WIF_SERVICE_ACCOUNT && process.env.GOOGLE_ADS_WIF_PROJECT_ID),
    googleAdsProjectAccess: "unverified",
    imageKitConfigured: Boolean(process.env.IMAGEKIT_PRIVATE_KEY &&
      (process.env.IMAGEKIT_PUBLIC_KEY || process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY) &&
      (process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT)),
    razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    metaWebhookConfigured: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
    cronConfigured: Buffer.byteLength(process.env.CRON_SECRET || "") >= 32
  });
}
