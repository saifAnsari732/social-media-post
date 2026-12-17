import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { adsCustomers, googleAdsToken } from "@/lib/googleAds.mjs";
import { decryptSecret } from "@/lib/security/crypto";
import { getAdAccounts } from "@/lib/db";

export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  const db = (await clientPromise).db("postfly");
  const jobs = await db.collection("ad_lead_schedules").find({
    organizationId: auth.organizationId, userId: auth.userId
  }).project({ provider: 1, customer: 1, enabled: 1, lastRunAt: 1, lastResult: 1 }).toArray();
  return json({ jobs, schedulerConfigured: Boolean(process.env.CRON_SECRET) });
}

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  const origin = req.headers.get("origin");
  const publicOrigin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!origin || origin !== new URL(publicOrigin).origin) return json({ error: "Invalid request origin." }, 403);
  const input = await req.json().catch(() => null);
  if (!input || !["meta", "google"].includes(input.provider) || typeof input.enabled !== "boolean" ||
      (input.provider === "google" && !/^\d{10}$/.test(input.customer))) {
    return json({ error: "Invalid schedule." }, 400);
  }
  if (input.enabled && !process.env.CRON_SECRET) return json({ error: "Configure the production CRON_SECRET before enabling schedules." }, 409);
  try {
    const db = (await clientPromise).db("postfly");
    const scope = { organizationId: auth.organizationId, userId: auth.userId };
    const customer = input.provider === "google" ? input.customer : null;
    if (input.enabled && input.provider === "meta") {
      if (!(await getAdAccounts(auth.userId, auth.organizationId)).some(account => account.accessToken)) {
        return json({ error: "Connect Meta Ads first." }, 409);
      }
    }
    if (input.enabled && input.provider === "google") {
      const connection = await db.collection("google_ads_connections").findOne(scope);
      if (!connection) return json({ error: "Connect Google Ads first." }, 409);
      const token = await googleAdsToken({ grant_type: "refresh_token", refresh_token: decryptSecret(connection.refreshToken) });
      if (!(await adsCustomers(token.access_token)).some(account => account.id === customer && !account.manager)) {
        return json({ error: "Google Ads customer is not accessible." }, 403);
      }
    }
    const id = JSON.stringify([scope.organizationId, scope.userId, input.provider, customer]);
    await db.collection("ad_lead_schedules").updateOne({ _id: id }, {
      $set: { ...scope, provider: input.provider, customer, enabled: input.enabled, updatedAt: new Date() },
      $setOnInsert: { nextRunAt: new Date() }
    }, { upsert: true });
    return json({ success: true });
  } catch {
    return json({ error: "Could not save the lead sync schedule." }, 502);
  }
}
