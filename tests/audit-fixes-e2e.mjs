import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { access } from "node:fs/promises";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { googleLeadWebhookKey } from "../lib/googleLeadWebhook.mjs";

await access((process.env.POSTFLY_BUILD_DIR || ".next") + "/BUILD_ID");

const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const mongoUri = mongo.getUri("postfly");
const encKey = crypto.randomBytes(32).toString("hex");
const sessionSecret = crypto.randomBytes(32).toString("hex");
const cronSecret = crypto.randomBytes(32).toString("hex");
const dispatchSecret = crypto.randomBytes(32).toString("hex");
const metaAppSecret = crypto.randomBytes(24).toString("hex");

process.env.DATABASE_URL = mongoUri;
process.env.ENCRYPTION_MASTER_KEY = encKey;
process.env.META_APP_ID = "123456";
process.env.META_APP_SECRET = metaAppSecret;

const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
listener.close();
await once(listener, "close");
const base = `http://127.0.0.1:${port}`;

const env = {
  ...process.env,
  DATABASE_URL: mongoUri,
  NODE_ENV: "production",
  NEXT_PUBLIC_APP_URL: base,
  NEXT_PUBLIC_BASE_URL: base,
  APP_URL: base,
  CORS_ALLOWED_ORIGINS: base,
  SESSION_SIGNING_SECRET: sessionSecret,
  ENCRYPTION_MASTER_KEY: encKey,
  CRON_SECRET: cronSecret,
  SCHEDULE_DISPATCH_SECRET: dispatchSecret,
  META_APP_ID: "123456",
  META_APP_SECRET: metaAppSecret,
  META_WEBHOOK_VERIFY_TOKEN: "fallback_meta_verify_tok",
  SOCIAL_WEBHOOK_VERIFY_TOKEN: "",
  GEMINI_API_KEY: "isolated-gemini-key",
  FIREBASE_PROJECT_ID: "",
  FIREBASE_WEB_API_KEY: "",
  IMAGEKIT_PRIVATE_KEY: "",
  IMAGEKIT_PUBLIC_KEY: "",
  IMAGEKIT_URL_ENDPOINT: "",
  NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY: "",
  NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: ""
};

let server;
let client;

function cookieFrom(res) {
  return (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(";")[0]).join("; ");
}

try {
  client = new MongoClient(mongoUri);
  await client.connect();
  const db = client.db("postfly");

  server = spawn(
    process.execPath,
    ["--require", "./tests/release-provider-mock.cjs", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { env, stdio: "pipe" }
  );
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error("Server exited early");
    if (await fetch(`${base}/login`).then((r) => r.ok).catch(() => false)) break;
    if (i === 89) throw new Error("Server readiness timeout");
    await delay(400);
  }

  // Sign up workspace owner
  const signup = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ name: "Audit Owner", email: "audit-owner@example.com", password: "StrongPassword!2026" })
  });
  assert.equal(signup.status, 201);
  const cookie = cookieFrom(signup);
  const { user } = await signup.json();
  const orgId = user.organizationId;
  const userId = user.userId;

  const authedPost = (path, body) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: base, cookie },
      body: JSON.stringify(body)
    });

  // ── 1. P0-4: Marketing BYOK skips platform marketing_credit_usage + grounded error surfaced cleanly ──
  assert.equal(
    (await authedPost("/api/marketing/profile", {
      name: "Sunrise Clinic",
      industry: "Healthcare",
      timezone: "Asia/Kolkata",
      approved: true
    })).status,
    200
  );
  assert.equal(
    (await authedPost("/api/ai-providers", {
      action: "save",
      mode: "workspace",
      provider: "openai",
      model: "gpt-4.1-mini",
      enabled: true,
      key: "isolated-ai-fixture"
    })).status,
    200
  );

  // Non-grounded marketing agent under BYOK OpenAI succeeds and does NOT deduct marketing_credit_usage
  const byokRunRes = await authedPost("/api/marketing/run", { agent: "campaign", question: "Launch summer campaign" });
  assert.equal(byokRunRes.status, 200, `BYOK marketing run failed: ${byokRunRes.status}`);
  const byokRunData = await byokRunRes.json();
  assert.equal(byokRunData.result.summary, "Isolated marketing BYOK summary");
  const creditAfterByok = await db.collection("marketing_credit_usage").findOne({ organizationId: orgId });
  assert.equal(creditAfterByok, null, "BYOK marketing run must NOT charge platform marketing_credit_usage");
  const wsAiUsageAfterByok = await db.collection("workspace_ai_usage").findOne({ organizationId: orgId });
  assert.equal(wsAiUsageAfterByok?.byokRequests, 1);
  assert.equal(wsAiUsageAfterByok?.platformRequests, 0);

  // Grounded marketing agent under BYOK OpenAI returns clear actionable error (NOT generic "AI request failed.")
  const groundedErrRes = await authedPost("/api/marketing/run", { agent: "market", question: "Research market trends" });
  assert.equal(groundedErrRes.status, 409);
  const groundedErrData = await groundedErrRes.json();
  assert.equal(
    groundedErrData.error,
    "Grounded research requires a configured Gemini provider.",
    `Unexpected grounded error: ${JSON.stringify(groundedErrData)}`
  );
  assert.equal(await db.collection("marketing_credit_usage").findOne({ organizationId: orgId }), null);

  // P0-4: Platform mode failure refunds marketing_credit_usage AND does not double-charge workspace_ai_usage
  assert.equal(
    (await authedPost("/api/ai-providers", {
      action: "save",
      mode: "platform",
      provider: "gemini",
      model: "gemini-2.5-flash",
      enabled: false
    })).status,
    200
  );
  const platformFailRes = await authedPost("/api/marketing/run", { agent: "campaign", question: "Test platform failure" });
  assert.equal(platformFailRes.status, 409);
  const creditAfterPlatformFail = await db.collection("marketing_credit_usage").findOne({ organizationId: orgId });
  assert.equal(creditAfterPlatformFail?.used, 0, "Failed platform marketing run must refund marketing_credit_usage");
  const wsAiUsageAfterPlatform = await db.collection("workspace_ai_usage").findOne({ organizationId: orgId });
  assert.equal(wsAiUsageAfterPlatform?.platformRequests, 0, "Marketing run must NOT double-charge workspace_ai_usage");

  // P0-4: Marketing cron enforces workspaceAccess subscription check
  await db.collection("marketing_controls").updateOne(
    { organizationId: orgId },
    { $set: { organizationId: orgId, enabled: ["market"], dailyEnabled: true, updatedBy: userId } },
    { upsert: true }
  );
  // Expire owner's trial (accessPolicy uses trialStartDate || createdAt + 5 days)
  const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
  await db.collection("users").updateOne(
    { userId },
    { $set: { isPaid: false, plan: "5-Day Trial", trialStartDate: tenDaysAgo, createdAt: tenDaysAgo } }
  );
  const cronRes = await fetch(`${base}/api/cron/marketing`, {
    headers: { Authorization: `Bearer ${cronSecret}` }
  });
  assert.equal(cronRes.status, 200);
  const cronData = await cronRes.json();
  assert.equal(cronData.completed, 0, "Expired workspace must NOT run marketing cron");
  assert.equal(cronData.failed, 1);
  assert.equal(
    await db.collection("marketing_runs").countDocuments({ organizationId: orgId, agent: "market" }),
    0,
    "Expired workspace must fail BEFORE invoking runWorkspaceAgent"
  );

  // ── 2. P1-3: Background Content Safety worker enforces subscription expiry ──
  const scanJobId = crypto.createHash("sha256").update("expired-scan-job").digest("hex");
  await db.collection("content_safety_jobs").insertOne({
    _id: scanJobId,
    organizationId: orgId,
    userId,
    status: "queued",
    attempts: 0,
    availableAt: new Date(),
    input: { fields: { title: "Test", description: "Caption", tags: "" }, accountIds: [], mode: "quick" },
    createdAt: new Date(),
    updatedAt: new Date()
  });
  const scanWorkerRes = await fetch(`${base}/api/copyright-scan`, {
    method: "POST",
    headers: { "x-postflyr-job": "content-safety", Authorization: `Bearer ${dispatchSecret}` }
  });
  assert.equal(scanWorkerRes.status, 200);
  const scanWorkerData = await scanWorkerRes.json();
  assert.equal(scanWorkerData.claimed, true);
  assert.equal(scanWorkerData.status, "failed");
  const failedScanJob = await db.collection("content_safety_jobs").findOne({ _id: scanJobId });
  assert.match(failedScanJob?.error || "", /subscription expired/i);

  // Restore active paid status on owner for remaining tests
  await db.collection("users").updateOne(
    { userId },
    { $set: { isPaid: true, plan: "Growth", subscriptionStatus: "active", planExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString() } }
  );

  // ── 3. P1-5: Meta webhook verify token fallback & subscribe preserves leadgen ──
  const verifyRes = await fetch(
    `${base}/api/webhook/meta?hub.mode=subscribe&hub.verify_token=fallback_meta_verify_tok&hub.challenge=chal_ok`
  );
  assert.equal(verifyRes.status, 200, "GET /api/webhook/meta must fall back to META_WEBHOOK_VERIFY_TOKEN");
  assert.equal(await verifyRes.text(), "chal_ok");

  const { seal } = await import("../lib/social/meta.mjs");
  const { key } = await import("../lib/social/store.mjs");
  await db.collection("social_accounts").insertOne({
    _id: key(orgId, "facebook", "987654321"),
    tenant: orgId,
    platform: "facebook",
    id: "987654321",
    page_id: "987654321",
    name: "Leadgen Page",
    token: seal("local-subscribe-page-token"),
    status: "connected",
    metadata: {}
  });
  const subRes = await authedPost("/api/social/subscribe", { platform: "facebook", account: "987654321" });
  assert.equal(subRes.status, 200, `POST /api/social/subscribe failed: ${subRes.status}`);
  const subData = await subRes.json();
  assert.ok(subData.subscribedFields?.includes("leadgen"), "Subscribe must preserve existing leadgen field");
  assert.ok(subData.subscribedFields?.includes("feed"));

  // ── 4. P1-6: GMB workspace_notifications read via /api/lead-automation ──
  const { notifyWorkspaceNewReviews } = await import("../lib/gmbSync.mjs");
  await notifyWorkspaceNewReviews(db, {
    organizationId: orgId,
    locationId: "locations/555",
    locationTitle: "Sunrise Clinic",
    newReviews: [{ starRating: "FIVE", comment: "Great care!", reviewer: { displayName: "Mia" } }]
  });
  const leadNotifGet = await fetch(`${base}/api/lead-automation`, { headers: { cookie } });
  assert.equal(leadNotifGet.status, 200);
  const { notifications } = await leadNotifGet.json();
  assert.equal(notifications.length, 1);
  assert.equal(typeof notifications[0]._id, "string");
  assert.equal(notifications[0].readAt, null);
  const markReadRes = await authedPost("/api/lead-automation", { readId: notifications[0]._id });
  assert.equal(markReadRes.status, 200, "GMB notification must be markable as read via POST /api/lead-automation");
  const afterRead = await db.collection("workspace_notifications").findOne({ _id: notifications[0]._id });
  assert.ok(afterRead.readAt instanceof Date);

  // ── 5. P1-7: /api/google-lead-webhook/ is CSRF exempt for cross-site POSTs ──
  const gHookKey = googleLeadWebhookKey(orgId, "1234567890", env);
  const gHookRes = await fetch(`${base}/api/google-lead-webhook/${orgId}/1234567890`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
    body: JSON.stringify({ lead_id: "csrf_test_1", google_key: gHookKey, is_test: true, user_column_data: [] })
  });
  assert.equal(gHookRes.status, 200, `Google lead webhook must be CSRF-exempt, got ${gHookRes.status}`);

  // ── 6. P2-5: /api/ai-providers action: "feature" enforces globalPolicy allowedProviders & blockedModels ──
  await db.collection("ai_credit_policies").updateOne(
    { _id: "default" },
    { $set: { byokEnabled: true, allowedProviders: ["gemini"], blockedModels: ["gpt-4.1-mini"] } },
    { upsert: true }
  );
  const restrictedFeatRes = await authedPost("/api/ai-providers", {
    action: "feature",
    feature: "marketing",
    mode: "workspace",
    provider: "openai",
    model: "gpt-4.1-mini"
  });
  assert.equal(restrictedFeatRes.status, 403, "Restricted provider on feature override must be rejected with 403");
  await db.collection("ai_credit_policies").updateOne(
    { _id: "default" },
    { $set: { byokEnabled: true, allowedProviders: ["gemini", "openai"], blockedModels: ["gpt-4.1-mini"] } }
  );
  const blockedModelFeatRes = await authedPost("/api/ai-providers", {
    action: "feature",
    feature: "marketing",
    mode: "workspace",
    provider: "openai",
    model: "gpt-4.1-mini"
  });
  assert.equal(blockedModelFeatRes.status, 403, "Blocked model on feature override must be rejected with 403");

  // ── 7. P2-1: Tenant export (sanitized) & deletion clean up all new & previously missing collections ──
  await db.collection("gmb_questions_cache").insertOne({ organizationId: orgId, locationId: "locations/555", questions: [] });
  await db.collection("gmb_action_links_cache").insertOne({ organizationId: orgId, locationId: "locations/555", placeActionLinks: [] });
  await db.collection("content_safety_credits").insertOne({ _id: `${orgId}:2026-12`, organizationId: orgId, used: 1 });
  await db.collection("lead_automation_rules").insertOne({ _id: "rule_del_1", organizationId: orgId, name: "R1" });
  await db.collection("marketing_campaign_plans").insertOne({ _id: `${orgId}:plan1`, organizationId: orgId, title: "Plan" });
  await db.collection("media_assets").insertOne({ organizationId: orgId, url: "https://example.com/a.jpg" });
  await db.collection("media_hidden").insertOne({ organizationId: orgId, mediaId: "m1" });
  await db.collection("workspace_invites").insertOne({ organizationId: orgId, email: "x@example.com", status: "pending" });
  await db.collection("settings").insertOne({ organizationId: orgId, userId, theme: "light", geminiApiKey: "secret-should-not-export" });

  const exportRes = await fetch(`${base}/api/tenant/export`, { headers: { cookie } });
  assert.equal(exportRes.status, 200, `Tenant export failed: ${exportRes.status}`);
  const { export: exportBundle } = await exportRes.json();
  assert.equal(exportBundle.summary.gmbQuestionsCache, 1);
  assert.equal(exportBundle.summary.gmbActionLinksCache, 1);
  assert.equal(exportBundle.summary.leadAutomationRules, 1);
  assert.equal(exportBundle.summary.marketingControls, 1);
  assert.equal(exportBundle.summary.marketingCampaignPlans, 1);
  assert.equal(exportBundle.summary.workspaceNotifications, 1);
  assert.equal(exportBundle.summary.mediaAssets, 1);
  assert.equal(exportBundle.summary.settings, 1);
  assert.equal(exportBundle.data.settings[0].geminiApiKey, undefined, "Tenant export must sanitize settings.geminiApiKey");

  // ── 8. P0-3: Production 503 guard when SCHEDULE_DISPATCH_SECRET is missing/short ──
  const l2 = createServer().listen(0, "127.0.0.1");
  await once(l2, "listening");
  const port2 = l2.address().port;
  l2.close();
  await once(l2, "close");
  const base2 = `http://127.0.0.1:${port2}`;
  const serverNoSecret = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port2)],
    {
      env: { ...env, NEXT_PUBLIC_APP_URL: base2, NEXT_PUBLIC_BASE_URL: base2, APP_URL: base2, CORS_ALLOWED_ORIGINS: base2, SCHEDULE_DISPATCH_SECRET: "too-short" },
      stdio: "pipe"
    }
  );
  try {
    for (let i = 0; i < 60; i++) {
      if (serverNoSecret.exitCode !== null) throw new Error("No-secret server exited early");
      if (await fetch(`${base2}/login`).then((r) => r.ok).catch(() => false)) break;
      await delay(300);
    }
    const gmb503Res = await fetch(`${base2}/api/gmb`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: base2, cookie },
      body: JSON.stringify({
        action: "create_post",
        mode: "schedule",
        locationIds: ["locations/555"],
        post: { topicType: "STANDARD", summary: "Schedule with short secret" },
        scheduledAt: new Date(Date.now() + 3600_000).toISOString()
      })
    });
    assert.equal(gmb503Res.status, 503, `Expected 503 with short SCHEDULE_DISPATCH_SECRET, got ${gmb503Res.status}`);
  } finally {
    if (serverNoSecret.exitCode === null) {
      const ex = once(serverNoSecret, "exit");
      serverNoSecret.kill();
      await ex;
    }
  }

  // ── 9. Round 2 Multi-Channel & Multi-Page Regression Proofs ──
  // 9a. Soft-disconnected GMB account is excluded from /api/accounts (getAccounts) AND DELETE /api/gmb/accounts detects shared encrypted refresh tokens
  const { encryptSecret } = await import("../lib/security/crypto.js");
  const sharedGoogleRefresh = "shared-google-refresh-secret-token";
  const gmbAccRes = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgId,
    userId,
    providerAccountId: "gmb-shared@example.com",
    name: "Shared GMB",
    accessToken: encryptSecret("gmb-access-tok"),
    refreshToken: encryptSecret(sharedGoogleRefresh),
    tokensEncrypted: true,
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });
  await db.collection("accounts").insertOne({
    platform: "youtube",
    organizationId: orgId,
    userId,
    providerAccountId: "UC" + "z".repeat(22),
    name: "Sibling YouTube",
    accessToken: encryptSecret("yt-access-tok"),
    refreshToken: encryptSecret(sharedGoogleRefresh), // encrypted with a distinct IV!
    tokensEncrypted: true,
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });
  const delGmbRes = await fetch(`${base}/api/gmb/accounts`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", origin: base, cookie },
    body: JSON.stringify({ dbId: String(gmbAccRes.insertedId), revokeAtGoogle: true })
  });
  assert.equal(delGmbRes.status, 200, `DELETE /api/gmb/accounts failed: ${delGmbRes.status}`);
  const delGmbData = await delGmbRes.json();
  assert.equal(delGmbData.revokedAtProvider, false, "Must NOT revoke shared Google refresh token at provider");
  assert.match(delGmbData.revokeNote || "", /shares this authorization/i);

  const accountsAfterGmbDel = await fetch(`${base}/api/accounts?fresh=1`, { headers: { cookie } });
  assert.equal(accountsAfterGmbDel.status, 200);
  const accountsListData = await accountsAfterGmbDel.json();
  const leakedDisconnected = (accountsListData.accounts || []).find((a) => a.providerAccountId === "gmb-shared@example.com");
  assert.equal(leakedDisconnected, undefined, "Soft-disconnected GMB account must be excluded from getAccounts()");

  // 9b. POST /api/accounts/refresh-token rejects untrusted origin (CSRF protection)
  const badOriginRefresh = await fetch(`${base}/api/accounts/refresh-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://evil.example", cookie },
    body: JSON.stringify({ accountId: String(gmbAccRes.insertedId) })
  });
  assert.equal(badOriginRefresh.status, 403, "refresh-token must reject untrusted Origin with 403");

  // 9c. SocialSyncService.sync() tolerates missing messaging scope without aborting lastSyncAt,
  //     and finalizeIfComplete() is NOT permanently deadlocked by an older dead job.
  const { SocialSyncService } = await import("../lib/social/sync.mjs");
  const { scheduleSocial } = await import("../lib/social/jobs.mjs");
  const syncOrgId = "org_r2_sync";
  await db.collection("social_accounts").insertOne({
    _id: key(syncOrgId, "instagram", "ig_r2"),
    tenant: syncOrgId,
    platform: "instagram",
    id: "ig_r2",
    page_id: "pg_r2",
    name: "R2 IG",
    token: seal("tok_ig_r2"),
    status: "connected",
    metadata: {}
  });
  // Insert an old historical dead job from 2 days ago
  const oldDate = new Date(Date.now() - 2 * 86400_000);
  await db.collection("social_jobs").insertOne({
    _id: key(syncOrgId, "old-dead-job"),
    id: "old-dead-job",
    tenant: syncOrgId,
    kind: "comments",
    payload: { platform: "instagram", account: "ig_r2", post: "old_post" },
    status: "dead",
    attempts: 5,
    created_at: oldDate,
    updated_at: oldDate
  });
  const origSyncFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("debug_token")) return Response.json({ data: { is_valid: true } });
      if (u.includes("ig_r2/media")) return Response.json({ data: [{ id: "m_r2_1", caption: "Hi", timestamp: "2026-12-20T00:00:00Z" }] });
      if (u.includes("m_r2_1/comments")) return Response.json({ data: [] });
      if (u.includes("pg_r2/conversations")) {
        return Response.json({ error: { code: 200, message: "(#200) Requires instagram_manage_messages permission" } }, { status: 403 });
      }
      throw new Error("Unexpected sync mock URL: " + u);
    };
    await SocialSyncService.sync(syncOrgId, "instagram", "ig_r2");
    const r2Acc = await db.collection("social_accounts").findOne({ tenant: syncOrgId, platform: "instagram", id: "ig_r2" });
    assert.equal(r2Acc.metadata.syncState, "complete", "Missing messaging scope must not abort syncState");
    assert.ok(r2Acc.metadata.lastSyncAt, "Missing messaging scope must not prevent lastSyncAt from advancing");
    assert.ok(r2Acc.metadata.messagingError, "messagingError should be recorded for visibility");

    // Verify finalizeIfComplete() ignores the historical dead job created before syncStartedAt
    await db.collection("social_accounts").updateOne(
      { tenant: syncOrgId, platform: "instagram", id: "ig_r2" },
      { $set: { "metadata.syncState": "partial", "metadata.syncStartedAt": new Date().toISOString(), "metadata.syncPartialError": false } }
    );
    const finalized = await SocialSyncService.finalizeIfComplete(syncOrgId, "instagram", "ig_r2");
    assert.equal(finalized, true, "Older dead job must NOT deadlock finalizeIfComplete()");

    // Verify scheduleSocial() deduplicates active pending sync jobs
    await db.collection("social_cache").deleteOne({ _id: "social:reconcile" });
    await scheduleSocial();
    await db.collection("social_cache").deleteOne({ _id: "social:reconcile" });
    await scheduleSocial();
    const pendingSyncs = await db.collection("social_jobs").countDocuments({
      tenant: syncOrgId,
      kind: "sync",
      "payload.platform": "instagram",
      "payload.account": "ig_r2",
      status: { $in: ["pending", "processing"] }
    });
    assert.equal(pendingSyncs, 1, "scheduleSocial() must deduplicate active sync jobs");
  } finally {
    globalThis.fetch = origSyncFetch;
  }

  // 9d. Unified /api/webhook/meta enqueues social_jobs AND forwards to legacy conversations without duplicating
  await db.collection("accounts").insertOne({
    platform: "facebook",
    organizationId: orgId,
    userId,
    providerAccountId: "987654321",
    pageId: "987654321",
    name: "Unified Webhook Page",
    accessToken: encryptSecret("fb-page-tok"),
    tokensEncrypted: true,
    connectedAt: new Date().toISOString()
  });
  const unifiedPayload = JSON.stringify({
    object: "page",
    entry: [{
      id: "987654321",
      time: Date.now(),
      messaging: [{
        sender: { id: "psid_r2_user", name: "R2 Customer" },
        recipient: { id: "987654321" },
        timestamp: Date.now(),
        message: { mid: "mid_r2_unified_1", text: "Hello unified webhook!" }
      }]
    }]
  });
  const unifiedSig = "sha256=" + crypto.createHmac("sha256", metaAppSecret).update(unifiedPayload).digest("hex");
  const metaHook1 = await fetch(`${base}/api/webhook/meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-hub-signature-256": unifiedSig },
    body: unifiedPayload
  });
  assert.equal(metaHook1.status, 200, "Unified /api/webhook/meta failed");
  const metaHook2 = await fetch(`${base}/api/webhook/meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-hub-signature-256": unifiedSig },
    body: unifiedPayload
  });
  assert.equal(metaHook2.status, 200, "Duplicate /api/webhook/meta failed");
  const legacyConv = await db.collection("conversations").findOne({ organizationId: orgId, recipientId: "psid_r2_user" });
  assert.ok(legacyConv, "Unified /api/webhook/meta must persist to legacy conversations");
  assert.equal(legacyConv.messages.length, 1, "Duplicate delivery must not duplicate messages");
  const socialEvtJobs = await db.collection("social_jobs").countDocuments({ tenant: orgId, kind: "event", "payload.account": "987654321" });
  assert.equal(socialEvtJobs, 1, "Unified /api/webhook/meta must also enqueue deduplicated social_jobs event");

  // 9e. GMB shared location across 2 Google accounts stays accessible via accountDbIds & stale pruning marks removed locations
  const { syncGmbAccount, resolveAuthorizedGmbLocation } = await import("../lib/gmbSync.mjs");
  const { bindGmbLocations } = await import("../lib/gmbPostTargets.mjs");
  const gmbA = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgId,
    userId,
    providerAccountId: "gmb-a@example.com",
    name: "GMB Account A",
    accessToken: encryptSecret("tok-a"),
    refreshToken: encryptSecret("ref-a"),
    tokensEncrypted: true,
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });
  const gmbB = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgId,
    userId,
    providerAccountId: "gmb-b@example.com",
    name: "GMB Account B",
    accessToken: encryptSecret("tok-b"),
    refreshToken: encryptSecret("ref-b"),
    tokensEncrypted: true,
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });
  const gmbReqFor = (locIds) => async (root, path) => {
    if (root === "accounts" && path.startsWith("/accounts")) {
      return { accounts: [{ name: "accounts/901", accountName: "Shared Biz", type: "ORGANIZATION", role: "OWNER" }] };
    }
    if (root === "info" && path.startsWith("/accounts/901/locations")) {
      return { locations: locIds.map((id) => ({ name: id, title: `Store ${id}` })) };
    }
    return {};
  };
  await syncGmbAccount(db, { ...(await db.collection("accounts").findOne({ _id: gmbA.insertedId })), accessToken: "tok-a" }, {
    request: gmbReqFor(["locations/9101", "locations/9102"]),
    includeVoiceState: false, includeReviews: false, includePosts: false, includePerformance: false
  });
  await syncGmbAccount(db, { ...(await db.collection("accounts").findOne({ _id: gmbB.insertedId })), accessToken: "tok-b" }, {
    request: gmbReqFor(["locations/9101"]),
    includeVoiceState: false, includeReviews: false, includePosts: false, includePerformance: false
  });
  const sharedDoc = await db.collection("gmb_locations").findOne({ organizationId: orgId, locationId: "locations/9101" });
  assert.ok(sharedDoc.accountDbIds.includes(String(gmbA.insertedId)) && sharedDoc.accountDbIds.includes(String(gmbB.insertedId)),
    "Shared location must retain both Google accounts in accountDbIds");
  const bound = await bindGmbLocations(
    db,
    orgId,
    [{ _id: gmbA.insertedId, platform: "gmb" }, { _id: gmbB.insertedId, platform: "gmb" }],
    [String(gmbA.insertedId), String(gmbB.insertedId)],
    { locationIds: { [String(gmbA.insertedId)]: "locations/9101" } }
  );
  assert.equal(bound.locationIds[String(gmbA.insertedId)], "locations/9101");
  assert.equal(bound.locationIds[String(gmbB.insertedId)], "locations/9101");
  // Disconnect Account B; Account A must still resolve locations/9101!
  await db.collection("accounts").updateOne({ _id: gmbB.insertedId }, { $set: { connectionStatus: "disconnected" } });
  const resolved = await resolveAuthorizedGmbLocation(db, { organizationId: orgId, userId }, "locations/9101");
  assert.equal(String(resolved.accountDoc._id), String(gmbA.insertedId));
  // Re-sync Account A without locations/9102 -> must mark locations/9102 stale!
  // Also test Bug 4: insert a legacy location doc with ONLY accountDbId (no accountDbIds array) and verify Account B preserves Account A!
  await db.collection("gmb_locations").insertOne({
    organizationId: orgId,
    accountDbId: String(gmbA.insertedId),
    accountId: "accounts/901",
    locationId: "locations/9103",
    title: "Legacy Shared Store",
    stale: false
  });
  // Re-activate Account B briefly to test legacy preservation + shared preferredAccountDbId resolution
  await db.collection("accounts").updateOne({ _id: gmbB.insertedId }, { $set: { connectionStatus: "active" } });
  await syncGmbAccount(db, { ...(await db.collection("accounts").findOne({ _id: gmbB.insertedId })), accessToken: "tok-b" }, {
    request: gmbReqFor(["locations/9101", "locations/9103"]),
    includeVoiceState: false, includeReviews: false, includePosts: false, includePerformance: false
  });
  const legacyAfterB = await db.collection("gmb_locations").findOne({ organizationId: orgId, locationId: "locations/9103" });
  assert.ok(
    legacyAfterB.accountDbIds.includes(String(gmbA.insertedId)) && legacyAfterB.accountDbIds.includes(String(gmbB.insertedId)),
    "Syncing a legacy gmb_locations doc from Account B must preserve Account A in accountDbIds"
  );
  // Both Account A and Account B can resolve locations/9101 via preferredAccountDbId even when Account B synced last!
  const resolvedPrefA = await resolveAuthorizedGmbLocation(
    db,
    { organizationId: orgId, userId },
    "locations/9101",
    { requireWrite: true, preferredAccountDbId: String(gmbA.insertedId) }
  );
  assert.equal(String(resolvedPrefA.accountDoc._id), String(gmbA.insertedId), "preferredAccountDbId must resolve Account A for shared location");
  const resolvedPrefB = await resolveAuthorizedGmbLocation(
    db,
    { organizationId: orgId, userId },
    "locations/9101",
    { requireWrite: true, preferredAccountDbId: String(gmbB.insertedId) }
  );
  assert.equal(String(resolvedPrefB.accountDoc._id), String(gmbB.insertedId), "preferredAccountDbId must resolve Account B for shared location");

  // Re-sync Account A without locations/9102 -> must mark locations/9102 stale!
  await syncGmbAccount(db, { ...(await db.collection("accounts").findOne({ _id: gmbA.insertedId })), accessToken: "tok-a" }, {
    request: gmbReqFor(["locations/9101", "locations/9103"]),
    includeVoiceState: false, includeReviews: false, includePosts: false, includePerformance: false
  });
  const prunedDoc = await db.collection("gmb_locations").findOne({ organizationId: orgId, locationId: "locations/9102" });
  assert.equal(prunedDoc.stale, true, "Removed location must be marked stale after clean sync");
  // Stale location must be rejected for write
  await assert.rejects(
    resolveAuthorizedGmbLocation(db, { organizationId: orgId, userId }, "locations/9102", { requireWrite: true }),
    /removed from Google/i
  );
  const gmbGetAfterPrune = await fetch(`${base}/api/gmb/accounts`, { headers: { cookie } });
  assert.equal(gmbGetAfterPrune.status, 200);
  const gmbGetJson = await gmbGetAfterPrune.json();
  assert.equal(gmbGetJson.locations.some((l) => l.locationId === "locations/9102"), false, "Stale location must be excluded from GET /api/gmb/accounts");
  assert.equal(gmbGetJson.locations.some((l) => l.locationId === "locations/9101"), true, "Active shared location must remain in GET /api/gmb/accounts");
  // GET /api/gmb must ALSO exclude stale locations and count shared accountDbIds for both Account A & Account B
  const mainGmbGet = await fetch(`${base}/api/gmb`, { headers: { cookie } });
  assert.equal(mainGmbGet.status, 200);
  const mainGmbJson = await mainGmbGet.json();
  assert.equal(mainGmbJson.locations.some((l) => l.locationId === "locations/9102"), false, "Stale location must be excluded from GET /api/gmb");
  const accAStats = mainGmbJson.accounts.find((a) => a.id === String(gmbA.insertedId));
  const accBStats = mainGmbJson.accounts.find((a) => a.id === String(gmbB.insertedId));
  assert.equal(accAStats?.locationCount, 2, "GET /api/gmb must count shared locations in accountDbIds for Account A");
  assert.equal(accBStats?.locationCount, 2, "GET /api/gmb must count shared locations in accountDbIds for Account B");

  // 9f. GET /api/ads/accounts must NOT send Facebook Page Access Tokens from `accounts` to GET /me/adaccounts
  const adsRes = await fetch(`${base}/api/ads/accounts`, { headers: { cookie } });
  assert.equal(adsRes.status, 200, "GET /api/ads/accounts must ignore FB/IG Page tokens and not fail");
  const adsJson = await adsRes.json();
  assert.equal(adsJson.success, true);

  // 9g. Multi-teammate SSR: Teammate B (with expired personal trial) switches into Owner's paid Org -> SSR /accounts & /posts render Owner's org data!
  await db.collection("posts").insertOne({
    id: "ssr_shared_post_1",
    organizationId: orgId,
    userId,
    title: "Shared Org SSR Post Title",
    description: "Visible to teammates on SSR",
    status: "Draft",
    accountIds: [],
    createdAt: new Date().toISOString()
  });
  const mateSignup = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ name: "Audit Teammate", email: "audit-teammate@example.com", password: "StrongPassword!2026" })
  });
  assert.equal(mateSignup.status, 201);
  const mateCookie = cookieFrom(mateSignup);
  const { user: mateUser } = await mateSignup.json();
  const ownerWs = await db.collection("workspaces").findOne({ organizationId: orgId });
  await db.collection("organization_memberships").insertOne({
    organizationId: orgId,
    userId: mateUser.userId,
    workspaceId: ownerWs.workspaceId,
    membershipId: "mem_ssr_teammate",
    role: "org_admin",
    status: "Active"
  });
  const switchRes = await fetch(`${base}/api/workspace-team/switch`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: mateCookie },
    body: JSON.stringify({ organizationId: orgId })
  });
  assert.equal(switchRes.status, 200);
  const switchedCookie = cookieFrom(switchRes);
  // Expire teammate's personal trial while Owner's org remains paid
  await db.collection("users").updateOne(
    { userId: mateUser.userId },
    { $set: { isPaid: false, plan: "5-Day Trial", trialStartDate: tenDaysAgo, createdAt: tenDaysAgo } }
  );
  const ssrAccountsRes = await fetch(`${base}/accounts`, { headers: { cookie: switchedCookie } });
  assert.equal(ssrAccountsRes.status, 200);
  const ssrAccountsHtml = await ssrAccountsRes.text();
  assert.ok(ssrAccountsHtml.includes("Unified Webhook Page"), "Teammate SSR /accounts must render org teammate's connected account");
  const ssrPostsRes = await fetch(`${base}/posts`, { headers: { cookie: switchedCookie } });
  assert.equal(ssrPostsRes.status, 200);
  const ssrPostsHtml = await ssrPostsRes.text();
  assert.ok(ssrPostsHtml.includes("Shared Org SSR Post Title"), "Teammate SSR /posts must render org teammate's post");

  const delOrgRes = await authedPost("/api/tenant/delete", {
    password: "StrongPassword!2026",
    confirmationPhrase: "DELETE MY ORGANIZATION"
  });
  assert.equal(delOrgRes.status, 200, `Tenant delete failed: ${delOrgRes.status}`);
  for (const col of [
    "gmb_questions_cache",
    "gmb_action_links_cache",
    "content_safety_jobs",
    "content_safety_credits",
    "workspace_notifications",
    "lead_automation_rules",
    "marketing_controls",
    "marketing_campaign_plans",
    "marketing_credit_usage",
    "marketing_daily_jobs",
    "workspace_ai_usage",
    "media_assets",
    "media_hidden",
    "workspace_invites",
    "settings"
  ]) {
    assert.equal(
      await db.collection(col).countDocuments({ organizationId: orgId }),
      0,
      `Tenant delete left orphaned rows in ${col}`
    );
  }

  console.log("ALL AUDIT FIX REGRESSION E2E TESTS PASSED!");
} finally {
  if (server && server.exitCode === null) {
    const exit = once(server, "exit");
    server.kill();
    await exit;
  }
  await client?.close();
  if (globalThis.__postflyMongoClientPromise) {
    await (await globalThis.__postflyMongoClientPromise).close().catch(() => {});
  }
  await mongo.stop();
}
process.exit(0);
