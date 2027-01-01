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
import { persistWebhookEvent } from "../lib/social/webhookLease.mjs";

await access((process.env.POSTFLY_BUILD_DIR || ".next") + "/BUILD_ID");

const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const mongoUri = mongo.getUri("postfly");
const metaAppSecret = crypto.randomBytes(24).toString("hex");
const rzpWebhookSecret = crypto.randomBytes(24).toString("hex");
const rzpKeySecret = crypto.randomBytes(24).toString("hex");
const encKey = crypto.randomBytes(32).toString("hex");
const sessionSecret = crypto.randomBytes(32).toString("hex");

let server;
let client;

function signMeta(rawBody) {
  return "sha256=" + crypto.createHmac("sha256", metaAppSecret).update(rawBody).digest("hex");
}
function signRzpWebhook(rawBody) {
  return crypto.createHmac("sha256", rzpWebhookSecret).update(rawBody).digest("hex");
}
function signRzpPayment(orderId, paymentId) {
  return crypto.createHmac("sha256", rzpKeySecret).update(`${orderId}|${paymentId}`).digest("hex");
}
function cookieFrom(res) {
  return (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map(c => c.split(";")[0]).join("; ");
}
function randomIp() {
  return `198.51.100.${Math.floor(Math.random() * 200) + 20}`;
}

try {
  // ── Part 1: Direct MongoDB tests for lib/social/sync.mjs + lib/social/jobs.mjs ──
  process.env.DATABASE_URL = mongoUri;
  process.env.ENCRYPTION_MASTER_KEY = encKey;
  process.env.META_APP_ID = "123456";
  process.env.META_APP_SECRET = metaAppSecret;

  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  listener.close();
  await once(listener, "close");
  const base = "http://127.0.0.1:" + port;

  const env = {
    ...process.env,
    DATABASE_URL: mongoUri,
    SOCIAL_TEST_MONGODB: mongo.getUri(),
    NODE_ENV: "production",
    NEXT_PUBLIC_APP_URL: base,
    NEXT_PUBLIC_BASE_URL: base,
    APP_URL: base,
    CORS_ALLOWED_ORIGINS: base,
    SESSION_SIGNING_SECRET: sessionSecret,
    ENCRYPTION_MASTER_KEY: encKey,
    META_APP_ID: "123456",
    META_APP_SECRET: metaAppSecret,
    META_WEBHOOK_VERIFY_TOKEN: "meta_verify_test_token",
    RAZORPAY_KEY_ID: "rzp_test_isolated",
    RAZORPAY_KEY_SECRET: rzpKeySecret,
    RAZORPAY_WEBHOOK_SECRET: rzpWebhookSecret,
    FIREBASE_PROJECT_ID: "",
    FIREBASE_WEB_API_KEY: "",
    FIREBASE_CLIENT_EMAIL: "",
    FIREBASE_PRIVATE_KEY: "",
    FIREBASE_WIF_AUDIENCE: "",
    FIREBASE_WIF_SERVICE_ACCOUNT: "",
    FIREBASE_AUTH_EMULATOR_HOST: "",
    RESEND_API_KEY: "",
    SMTP_USER: "",
    SMTP_PASS: "",
    EMAIL_USER: "",
    EMAIL_PASS: "",
    GEMINI_API_KEY: "",
    IMAGEKIT_PRIVATE_KEY: "",
    IMAGEKIT_PUBLIC_KEY: "",
    IMAGEKIT_URL_ENDPOINT: "",
    NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY: "",
    NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: "",
    CRON_SECRET: crypto.randomBytes(32).toString("hex"),
    SCHEDULE_DISPATCH_SECRET: crypto.randomBytes(32).toString("hex")
  };

  // Run migrate twice to prove idempotency
  for (let i = 0; i < 2; i++) {
    const child = spawn(process.execPath, ["social/migrate.mjs"], { env, stdio: "inherit" });
    const [code] = await once(child, "exit");
    assert.equal(code, 0, "social/migrate.mjs failed");
  }

  client = new MongoClient(mongoUri);
  await client.connect();
  const db = client.db("postfly");
  const receipts = db.collection("webhook_event_dedup");
  await receipts.insertMany([
    { _id: "old-receipt", createdAt: new Date() },
    { _id: "stale-lease", state: "processing", leaseUntil: new Date(0), lease: "old" }
  ]);
  let persisted = 0;
  const store = async () => { persisted++; };
  assert.equal(await persistWebhookEvent(db, "old-receipt", store), false);
  assert.equal(await persistWebhookEvent(db, "stale-lease", store), true);
  await assert.rejects(persistWebhookEvent(db, "retryable", async () => { throw Error("temporary"); }), /temporary/);
  const raced = await Promise.all(Array.from({ length: 5 }, () => persistWebhookEvent(db, "retryable", store)));
  assert.equal(raced.filter(Boolean).length, 1);
  assert.equal(persisted, 2);

  // Import ESM social modules directly
  const { seal } = await import("../lib/social/meta.mjs");
  const { key, collection, enqueue } = await import("../lib/social/store.mjs");
  const { saveComment, processEvent, SocialSyncService } = await import("../lib/social/sync.mjs");
  const { runSocialJob } = await import("../lib/social/jobs.mjs");

  const socialAcc = {
    _id: key("org_sync", "instagram", "ig_1"),
    tenant: "org_sync",
    platform: "instagram",
    id: "ig_1",
    page_id: "pg_1",
    name: "Sync Test IG",
    token: seal("tok_ig"),
    status: "connected",
    metadata: {}
  };
  await (await collection("social_accounts")).insertOne(socialAcc);

  // 1a. saveComment preserves nested replies + created_at on webhook edit
  await saveComment(socialAcc, "media_1", {
    id: "cmt_parent",
    text: "Original text",
    timestamp: "2026-12-01T10:00:00.000Z",
    replies: { data: [{ id: "rep_1", text: "Saved reply", username: "brand" }] }
  }, { authoritativeReplies: true });
  await processEvent("org_sync", {
    platform: "instagram",
    account: "ig_1",
    entry: {
      changes: [{
        field: "comments",
        value: { id: "cmt_parent", media: { id: "media_1" }, text: "Edited text", username: "alice" }
      }]
    }
  });
  const afterEdit = await (await collection("social_comments")).findOne({ _id: key("org_sync", "instagram", "ig_1", "cmt_parent") });
  assert.equal(afterEdit.data.text, "Edited text");
  assert.equal(afterEdit.data.replies?.data?.length, 1, "Webhook edit wiped nested replies!");
  assert.equal(afterEdit.created_at, "2026-12-01T10:00:00.000Z", "Webhook edit overwrote created_at!");

  // 1b. processEvent marks parent comment replied: true when reply webhook arrives with parent_id
  await saveComment(socialAcc, "media_1", { id: "cmt_unreplied", text: "Question?", timestamp: "2026-12-01T11:00:00.000Z" }, { authoritativeReplies: true });
  await processEvent("org_sync", {
    platform: "instagram",
    account: "ig_1",
    entry: {
      changes: [{
        field: "comments",
        value: { id: "cmt_reply_child", parent_id: "cmt_unreplied", media: { id: "media_1" }, text: "Answer!" }
      }]
    }
  });
  const parentAfterReply = await (await collection("social_comments")).findOne({ _id: key("org_sync", "instagram", "ig_1", "cmt_unreplied") });
  assert.equal(parentAfterReply.replied, true, "Parent comment not marked replied on child webhook!");

  // 1c. Partial sync keeps syncState="partial" & withholds lastSyncAt until continuation drains
  const origFetch = globalThis.fetch;
  try {
    let mediaCall = 0;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("debug_token")) return Response.json({ data: { is_valid: true } });
      if (u.includes("ig_1/media")) {
        mediaCall++;
        if (mediaCall <= 20) {
          return Response.json({
            data: [{ id: `m_p${mediaCall}`, caption: `Page ${mediaCall}`, timestamp: "2026-12-10T00:00:00Z" }],
            paging: { next: "https://evil.example/next", cursors: { after: `cur${mediaCall + 1}` } }
          });
        }
        return Response.json({ data: [{ id: `m_p${mediaCall}`, caption: `Page ${mediaCall}`, timestamp: "2026-12-09T00:00:00Z" }] });
      }
      if (u.includes("/comments")) {
        return Response.json({ data: [] });
      }
      if (u.includes("/conversations")) return Response.json({ data: [] });
      throw new Error("Unexpected mock fetch: " + u);
    };

    await enqueue("org_sync", "sync", { platform: "instagram", account: "ig_1" }, "sync-test-1");
    await runSocialJob();
    const accPartial = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "instagram", id: "ig_1" });
    assert.equal(accPartial.metadata.syncState, "partial");
    assert.equal(accPartial.metadata.lastSyncAt, undefined, "lastSyncAt advanced while continuations pending!");

    // Run queued posts continuation -> should clear partial and set lastSyncAt
    await runSocialJob();
    const accStillPartial = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "instagram", id: "ig_1" });
    // posts page queued a comments job for m_p2
    assert.equal(accStillPartial.metadata.syncState, "partial");
    await runSocialJob();
    const accComplete = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "instagram", id: "ig_1" });
    assert.equal(accComplete.metadata.syncState, "complete", "syncState never cleared after final continuation!");
    assert.ok(accComplete.metadata.lastSyncAt, "lastSyncAt not set after final continuation!");

    // 1d. Single failing post comment fetch does not abort remaining sync
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("debug_token")) return Response.json({ data: { is_valid: true } });
      if (u.includes("ig_1/media")) {
        return Response.json({
          data: [
            { id: "m_bad", caption: "Bad", timestamp: "2026-12-11T00:00:00Z" },
            { id: "m_good", caption: "Good", timestamp: "2026-12-11T00:00:00Z" }
          ]
        });
      }
      if (u.includes("m_bad/comments")) return Response.json({ error: { code: 100, message: "Deleted" } }, { status: 400 });
      if (u.includes("m_good/comments")) return Response.json({ data: [{ id: "c_good", text: "Hi", timestamp: "2026-12-11T01:00:00Z" }] });
      if (u.includes("/conversations")) return Response.json({ data: [] });
      throw new Error("Unexpected fetch: " + u);
    };
    const prevLastSync = accComplete.metadata.lastSyncAt;
    await SocialSyncService.sync("org_sync", "instagram", "ig_1");
    assert.ok(await (await collection("social_comments")).findOne({ _id: key("org_sync", "instagram", "ig_1", "c_good") }), "Good post comment was skipped after bad post!");
    const accAfterPartialErr = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "instagram", id: "ig_1" });
    assert.match(accAfterPartialErr.metadata.syncError || "", /Some post comments/);
    assert.equal(accAfterPartialErr.metadata.syncState, "partial", "syncState must stay partial when partialError occurred!");
    assert.equal(accAfterPartialErr.metadata.lastSyncAt, prevLastSync, "lastSyncAt should not advance on partial comment error");

    // 1d-ii. Facebook comment edited webhook preserves created_at even when edited payload includes created_time
    await (await collection("social_accounts")).insertOne({
      _id: key("org_sync", "facebook", "pg_edit_test"), tenant: "org_sync", platform: "facebook", id: "pg_edit_test",
      page_id: "pg_edit_test", name: "FB Edit Page", token: seal("tok_fb_e"), status: "connected", metadata: {}
    });
    await saveComment(
      { tenant: "org_sync", platform: "facebook", id: "pg_edit_test" },
      "post_e1",
      { id: "fb_c_e1", message: "First", created_time: "2026-12-01T08:00:00+0000" },
      { authoritativeReplies: true }
    );
    await processEvent("org_sync", {
      platform: "facebook",
      account: "pg_edit_test",
      entry: { changes: [{ field: "feed", value: { item: "comment", verb: "edited", comment_id: "fb_c_e1", post_id: "post_e1", message: "Updated", created_time: 1766000000 } }] }
    });
    const editedFb = await (await collection("social_comments")).findOne({ _id: key("org_sync", "facebook", "pg_edit_test", "fb_c_e1") });
    assert.equal(editedFb.data.message, "Updated");
    assert.equal(editedFb.created_at, "2026-12-01T08:00:00.000Z", "FB edited webhook overwrote original created_at!");

    // 1d-iii. Continuation job hitting metaCode 190 marks social_accounts status="reconnect"
    globalThis.fetch = async () => Response.json({ error: { code: 190, message: "Token expired" } }, { status: 400 });
    await enqueue("org_sync", "posts", { platform: "facebook", account: "pg_edit_test", after: "cur_exp" }, "posts-190-test");
    await runSocialJob();
    const accContReconnect = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "facebook", id: "pg_edit_test" });
    assert.equal(accContReconnect.status, "reconnect", "Continuation job metaCode 190 did not mark account reconnect!");

    // 1e. metaCode 190 marks job dead immediately (1 attempt) and preserves Reconnect syncError
    globalThis.fetch = async (url) => {
      if (String(url).includes("debug_token")) return Response.json({ data: { is_valid: false } });
      throw new Error("Unexpected fetch: " + url);
    };
    await enqueue("org_sync", "sync", { platform: "instagram", account: "ig_1" }, "sync-190-test");
    await runSocialJob();
    const deadJob = await (await collection("social_jobs")).findOne({ id: "sync-190-test" });
    assert.equal(deadJob.status, "dead");
    assert.equal(deadJob.attempts, 1, "metaCode 190 should not retry 5 times!");
    const accReconnect = await (await collection("social_accounts")).findOne({ tenant: "org_sync", platform: "instagram", id: "ig_1" });
    assert.equal(accReconnect.status, "reconnect");
    assert.match(accReconnect.metadata.syncError || "", /Reconnect account/);
  } finally {
    globalThis.fetch = origFetch;
  }
  console.log("PASS Part 1: social sync/jobs MongoDB checks");

  // ── Part 2: Start rebuilt production Next.js server for HTTP E2E tests ──
  server = spawn(process.execPath, ["--require", "./tests/release-provider-mock.cjs", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], { env, stdio: "pipe" });
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error("Server exited early");
    if (await fetch(base + "/login").then(r => r.ok).catch(() => false)) break;
    if (i === 89) throw new Error("Server readiness timeout");
    await delay(400);
  }

  // Create two isolated users/orgs
  assert.equal((await fetch(base + "/api/health/dispatch")).status, 401);
  const dispatchHealth = await fetch(base + "/api/health/dispatch", {
    headers: { Authorization: "Bearer " + env.SCHEDULE_DISPATCH_SECRET }
  });
  assert.equal(dispatchHealth.status, 200);
  const health = await dispatchHealth.json();
  assert.equal(health.storage, "available");
  assert.equal(health.dispatchAuthentication, "verified");
  assert.equal((await fetch(base + "/api/health/readiness")).status, 401);
  const readiness = await fetch(base + "/api/health/readiness", {
    headers: { Authorization: "Bearer " + env.SCHEDULE_DISPATCH_SECRET }
  });
  assert.equal(readiness.status, 200);
  const readinessBody = await readiness.json();
  assert.equal(readinessBody.firebaseAdmin, "not_configured");
  assert.equal(readinessBody.smtp, "not_configured");
  const webhookOrg = "org_webhook_test", webhookCustomer = "1234567890";
  await db.collection("organizations").insertOne({ organizationId: webhookOrg, status: "Active" });
  const webhookUrl = `${base}/api/google-lead-webhook/${webhookOrg}/${webhookCustomer}`;
  const webhookKey = googleLeadWebhookKey(webhookOrg, webhookCustomer, env);
  const sendWebhook = body => fetch(webhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const webhookLead = { lead_id: "test_lead_1", google_key: webhookKey, campaign_id: "123", user_column_data: [{ column_id: "EMAIL", string_value: "lead@example.com" }] };
  assert.equal((await sendWebhook({ ...webhookLead, google_key: "wrong" })).status, 403);
  assert.equal((await sendWebhook({ ...webhookLead, is_test: true })).status, 200);
  assert.equal((await sendWebhook(webhookLead)).status, 200);
  assert.equal((await sendWebhook(webhookLead)).status, 200);
  assert.equal(await db.collection("google_ads_leads").countDocuments({ organizationId: webhookOrg }), 1);
  assert.equal(await db.collection("crm_leads").countDocuments({ organizationId: webhookOrg }), 1);
  const otherCustomer = "9876543210";
  const otherDelivery = await fetch(webhookUrl.replace(webhookCustomer, otherCustomer), {
    method: "POST", body: JSON.stringify({ ...webhookLead, google_key: googleLeadWebhookKey(webhookOrg, otherCustomer, env) })
  });
  assert.equal(otherDelivery.status, 200);
  assert.equal(await db.collection("crm_leads").countDocuments({ organizationId: webhookOrg }), 2);
  await db.collection("organizations").deleteOne({ organizationId: webhookOrg });
  assert.equal((await sendWebhook(webhookLead)).status, 404);
  const challenge = await fetch(base + "/api/webhook/facebook?hub.mode=subscribe&hub.verify_token=meta_verify_test_token&hub.challenge=123");
  assert.equal(challenge.status, 200);
  assert.equal(await challenge.text(), "123");
  const metaBody = JSON.stringify({ object: "page", entry: [{ id: "123", changes: [{ field: "leadgen", value: { page_id: "123", leadgen_id: "456" } }] }] });
  const metaWebhook = signature => fetch(base + "/api/webhook/facebook", {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signature }, body: metaBody
  });
  assert.equal((await metaWebhook("sha256=bad")).status, 401);
  assert.equal((await metaWebhook(signMeta(metaBody))).status, 200);
  const links = db.collection("meta_lead_page_links");
  for (const org of ["stale", "pending", "good", "suspended_org"]) {
    await db.collection("organizations").insertOne({
      organizationId: org,
      status: org === "suspended_org" ? "Suspended" : "Active"
    });
    await links.insertOne({ _id: org + ":123", organizationId: org, pageId: "123", sourceAccountIds: ["act_test"],
      state: org === "pending" ? "pending" : "subscribed", updatedAt: new Date() });
    await db.collection("ad_accounts").insertOne({ organizationId: org, accountId: "act_test",
      accessToken: org === "stale" ? "expired-token" : "local-meta-access" });
  }
  // Signed events are acknowledged after the durable enqueue. A failed workspace
  // must retry independently, without making Meta resend to healthy workspaces.
  const jobs = db.collection("meta_lead_jobs");
  const runLeads = async () => {
    const res = await fetch(base + "/api/cron/social", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
    assert.equal(res.status, 200);
    return (await res.json()).leadsProcessed;
  };
  assert.equal((await metaWebhook(signMeta(metaBody))).status, 200);
  assert.equal(await jobs.countDocuments({pageId:"123", status:"pending"}), 3);
  assert.equal(await db.collection("meta_ads_leads").countDocuments({ pageId: "123" }), 0);
  assert.equal((await fetch(base + "/api/cron/social")).status, 401);
  assert.equal(await runLeads(), 3);
  assert.equal(await jobs.countDocuments({organizationId:"stale", status:"pending", attempts:1}), 1);
  assert.equal(await jobs.countDocuments({organizationId:"good", status:"completed", processed:1}), 1);
  assert.equal(await db.collection("meta_ads_leads").countDocuments({ pageId: "123" }), 1);
  assert.equal(await db.collection("crm_leads").countDocuments({ organizationId: "suspended_org" }), 0);
  const crmKey = { organizationId: "good", id: "Meta:good:456" };
  assert.equal(await db.collection("crm_leads").countDocuments(crmKey), 1);
  const { decryptSecret } = await import("../lib/security/crypto.js");
  const { attribution } = JSON.parse(decryptSecret((await db.collection("crm_leads").findOne(crmKey)).details));
  assert.deepEqual(attribution, {leadId:"456", pageId:"123", formId:"7", campaignId:"812", adSetId:"813", adId:"814", submittedAt:null});
  await db.collection("crm_leads").deleteOne(crmKey); // Simulate a crash between the source and CRM writes.
  await jobs.updateOne({organizationId:"good"}, {$set:{status:"running",leaseUntil:new Date(0)}});
  await db.collection("ad_accounts").deleteOne({ organizationId: "stale" });
  const retries = await Promise.all([metaWebhook(signMeta(metaBody)), fetch(base + "/api/webhook/meta", {
    method: "POST", headers: { "x-hub-signature-256": signMeta(metaBody) }, body: metaBody
  })]);
  assert.deepEqual(retries.map(r => r.status), [200, 200]);
  assert.equal(await jobs.countDocuments({pageId:"123", organizationId:"good"}), 1);
  assert.equal(await runLeads(), 1);
  assert.equal(await db.collection("crm_leads").countDocuments(crmKey), 1);
  assert.equal((await db.collection("crm_leads").findOne(crmKey)).pendingAutomation.length, 1);
  assert.equal(await db.collection("crm_leads").countDocuments({ organizationId: "pending" }), 0);
  console.log("PASS Signed Meta and Google webhooks, scoped retries, CRM recovery");
  assert.equal(typeof health.due, "number");
  const signupA = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomIp() },
    body: JSON.stringify({ name: "Tenant A", email: "ta@example.com", password: "StrongPassword!A1" })
  });
  assert.equal(signupA.status, 201);
  const aJson = await signupA.json();
  const cookieA = cookieFrom(signupA);
  const userA = aJson.user.userId;
  const orgA = aJson.user.organizationId;

  const signupB = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomIp() },
    body: JSON.stringify({ name: "Tenant B", email: "tb@example.com", password: "StrongPassword!B1" })
  });
  assert.equal(signupB.status, 201);
  const bJson = await signupB.json();
  const cookieB = cookieFrom(signupB);
  const userB = bJson.user.userId;
  const orgB = bJson.user.organizationId;

  const template = { id: "test-template", name: "Launch template", category: "Product",
    platform: "Instagram", previewText: "Launch details" };
  const templateHeaders = cookie => ({ "Content-Type": "application/json", Origin: base, Cookie: cookie });
  const setupUpdate = (cookie, body) => fetch(base + "/api/onboarding", {
    method: "POST", headers: templateHeaders(cookie), body: JSON.stringify(body)
  });
  assert.equal((await setupUpdate(cookieA, { step: "aiProviders", skipped: true })).status, 200);
  const setupA = await (await fetch(base + "/api/onboarding", { headers: { Cookie: cookieA } })).json();
  const setupB = await (await fetch(base + "/api/onboarding", { headers: { Cookie: cookieB } })).json();
  assert.deepEqual(setupA.skipped, ["aiProviders"]);
  assert.deepEqual(setupB.skipped, []);
  const api = (route, body, method = "POST", cookie = cookieA) =>
    fetch(base + route, { method, headers: templateHeaders(cookie), body: JSON.stringify(body) });
  assert.equal((await api("/api/ai-providers", { action: "save", mode: "workspace", provider: "openai",
    model: "gpt-4.1-mini", enabled: true, key: "isolated-ai-fixture" })).status, 200);
  const generate = () => fetch(base + "/api/generate-content", { method: "POST",
    headers: { ...templateHeaders(cookieA), "X-Idempotency-Key": "isolated-generation-test" },
    body: JSON.stringify({ topic: "Local business", platform: "Google Business Profile" }) });
  const generated = await generate();
  assert.equal(generated.status, 200);
  assert.equal((await generate()).status, 409);
  const usage = await db.collection("workspace_ai_usage").findOne({ organizationId: orgA });
  assert.equal(usage.byokRequests, 1);
  assert.equal(usage.platformRequests, 0);
  const copy = await generated.json();
  assert.equal(copy.description, "Generated draft");
  assert.deepEqual(copy.hashtags, ["draft"]);
  assert.deepEqual(copy.keywords, ["local"]);
  assert.equal(copy.hook, "Visit us");
  assert.equal(copy.altText, "");
  const draft = await api("/api/post", { ...copy, publishMode: "draft", accountIds: [] });
  assert.equal(draft.status, 200);
  const postId = (await draft.json()).post._id;
  const failedUpload = await api("/api/post", { publishMode: "draft", postId, mediaUrl: "data:image/png;base64,YQ==" });
  assert.equal(failedUpload.status, 503);
  assert.equal((await db.collection("posts").findOne({ organizationId: orgA, title: copy.title })).description, copy.description);
  const account = await db.collection("accounts").insertOne({ organizationId: orgA, userId: userA,
    platform: "gmb", accessToken: "local-business-token", providerAccountId: "101" });
  const accountDbId = String(account.insertedId);
  await db.collection("gmb_locations").insertOne({ accountDbId, organizationId: orgA, accountId: "accounts/101", locationId: "locations/202", verified: true });
  const schedule = { action: "update_draft", status: "Scheduled", postId, accountIds: [accountDbId],
    description: "Edited by the author", scheduledAt: new Date(Date.now() + 3600000).toISOString() };
  assert.ok([403, 404].includes((await api("/api/post", schedule, "PUT", cookieB)).status));
  assert.equal((await api("/api/post", { ...schedule, gmbOptions: { locationId: "locations/999" } }, "PUT")).status, 409);
  const scheduled = await api("/api/post", schedule, "PUT");
  assert.equal(scheduled.status, 200, await scheduled.text());
  await db.collection("posts").updateOne({ organizationId: orgA, title: copy.title }, { $set: { scheduledDispatchAt: new Date(0) } });
  const dispatch = () => fetch(base + "/api/post", { method: "POST", headers: {
    "x-postflyr-job": "schedule", authorization: "Bearer " + env.SCHEDULE_DISPATCH_SECRET
  } }).then(r => r.json());
  const attempts = await Promise.all([dispatch(), dispatch()]);
  assert.equal(attempts.filter(r => r.claimed).length, 1);
  assert.equal(attempts.find(r => r.claimed).status, "Published", JSON.stringify(attempts));
  assert.equal(await db.collection("gmb_posts").countDocuments({ organizationId: orgA, locationId: "locations/202" }), 1);
  assert.equal((await dispatch()).claimed, false);
  console.log("PASS Workspace AI, draft, failed media, manual edit, GMB text schedule, single mocked dispatch");
  assert.equal((await setupUpdate(cookieA, { step: "checkConnection", accountId: "missing-account" })).status, 404);
  assert.equal((await setupUpdate(cookieA, { step: "aiProviders", skipped: false })).status, 200);
  const saveTemplate = (cookie, body) => fetch(base + "/api/templates", {
    method: "POST", headers: templateHeaders(cookie), body: JSON.stringify(body)
  });
  assert.equal((await saveTemplate(cookieA, template)).status, 201);
  assert.equal((await saveTemplate(cookieA, template)).status, 201);
  assert.equal((await saveTemplate(cookieA, { ...template, name: "Conflicting name" })).status, 409);
  const otherTemplates = await (await fetch(base + "/api/templates", { headers: { Cookie: cookieB } })).json();
  assert.equal(otherTemplates.items.length, 0);
  assert.equal((await fetch(base + "/api/templates?id=test-template", {
    method: "DELETE", headers: templateHeaders(cookieB)
  })).status, 404);
  const templateExport = await (await fetch(base + "/api/tenant/export", { headers: { Cookie: cookieA } })).json();
  assert.ok(templateExport.export.data.workspaceTemplates.some(t => t.id === template.id));
  assert.equal((await fetch(base + "/api/templates?id=test-template", {
    method: "DELETE", headers: templateHeaders(cookieA)
  })).status, 200);

  // Analytics recommendations must use synced metrics from the requesting tenant.
  const recommendationFixtures = [7, 14, 21].flatMap((days, i) => [
    { _id: "analytics-a-" + i, tenant: orgA, platform: "instagram",
      published_at: new Date(Date.now() - days * 86400000).toISOString(), data: { like_count: 5, comments_count: 1 } },
    { _id: "analytics-b-" + i, tenant: orgB, platform: "instagram",
      published_at: new Date(Date.now() - days * 86400000).toISOString(), data: { like_count: 500, comments_count: 10 } }
  ]);
  await db.collection("social_posts").insertMany(recommendationFixtures);
  try {
    const analyticsResponse = await fetch(`${base}/api/analytics?days=30`, { headers: { cookie: cookieA } });
    assert.equal(analyticsResponse.status, 200);
    const analytics = await analyticsResponse.json();
    assert.equal(analytics.postingRecommendations.length, 1);
    assert.equal(analytics.postingRecommendations[0].averageInteractions, 6);
    assert.equal(analytics.postingRecommendations[0].posts, 3);
  } finally {
    await db.collection("social_posts").deleteMany({ _id: { $in: recommendationFixtures.map(r => r._id) } });
  }

  // 2a. Razorpay webhook: missing userId/orderDoc fails (500) & releases claim; retry succeeds once order exists
  const orderIdMiss = "order_miss_1";
  const payIdMiss = "pay_miss_1";
  const missBody = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: payIdMiss, order_id: orderIdMiss, amount: 499900, currency: "INR", method: "upi", notes: {} } } }
  });
  const whMiss = await fetch(`${base}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(missBody), "x-razorpay-event-id": "evt_miss_1" },
    body: missBody
  });
  assert.equal(whMiss.status, 500, "Missing userId webhook must NOT silently succeed as processed!");
  assert.equal(await db.collection("razorpay_payment_settlements").findOne({ _id: payIdMiss }), null, "Claim was not released!");

  // Save order now and concurrently retry evt_miss_1 twice
  await db.collection("razorpay_orders").insertOne({
    orderId: orderIdMiss, userId: userA, organizationId: orgA, planName: "Growth", billingCycle: "monthly",
    currency: "INR", originalAmount: 4999, discountAmount: 0, finalAmount: 4999, amountPaisa: 499900, status: "created"
  });
  const [retry1, retry2] = await Promise.all([
    fetch(`${base}/api/webhook/razorpay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(missBody), "x-razorpay-event-id": "evt_miss_1" },
      body: missBody
    }),
    fetch(`${base}/api/webhook/razorpay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(missBody), "x-razorpay-event-id": "evt_miss_1" },
      body: missBody
    })
  ]);
  assert.deepEqual([retry1.status, retry2.status], [200, 200]);
  const rJson = [await retry1.json(), await retry2.json()];
  assert.deepEqual(rJson.map(x => x.duplicate).sort(), [false, true]);
  const invA = await db.collection("billing_history").find({ paymentId: payIdMiss }).toArray();
  assert.equal(invA.length, 1);
  assert.equal(invA[0].organizationId, orgA, "billing_history missing organizationId!");

  // 2b. Underpayment rejected and claim released
  await db.collection("razorpay_orders").insertOne({
    orderId: "order_under_1", userId: userA, organizationId: orgA, planName: "Pro Unlimited", billingCycle: "monthly",
    currency: "INR", originalAmount: 7999, discountAmount: 0, finalAmount: 7999, amountPaisa: 799900, status: "created"
  });
  const underBody = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_under_1", order_id: "order_under_1", amount: 10000, currency: "INR", method: "upi", notes: { userId: userA } } } }
  });
  const whUnder = await fetch(`${base}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(underBody), "x-razorpay-event-id": "evt_under_1" },
    body: underBody
  });
  assert.equal(whUnder.status, 500);
  assert.equal(await db.collection("billing_history").countDocuments({ paymentId: "pay_under_1" }), 0);

  // 2c. Two partial refunds without x-razorpay-event-id do not collide
  const rf1 = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_p1", payment_id: payIdMiss, amount: 100000 } }, payment: { entity: { id: payIdMiss, order_id: orderIdMiss, amount: 499900 } } } });
  const rf2 = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_p2", payment_id: payIdMiss, amount: 100000 } }, payment: { entity: { id: payIdMiss, order_id: orderIdMiss, amount: 499900 } } } });
  const [rfRes1, rfRes2] = await Promise.all([
    fetch(`${base}/api/webhook/razorpay`, { method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(rf1) }, body: rf1 }).then(r => r.json()),
    fetch(`${base}/api/webhook/razorpay`, { method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(rf2) }, body: rf2 }).then(r => r.json())
  ]);
  assert.equal(rfRes1.duplicate, false);
  assert.equal(rfRes2.duplicate, false);

  // 2d. Full refund on OLD invoice does NOT expire user's NEWER paid plan
  await db.collection("razorpay_orders").insertOne({
    orderId: "order_new_2", userId: userA, organizationId: orgA, planName: "Pro Unlimited", billingCycle: "monthly",
    currency: "INR", originalAmount: 7999, discountAmount: 0, finalAmount: 7999, amountPaisa: 799900, status: "created"
  });
  const payNewBody = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_new_2", order_id: "order_new_2", amount: 799900, currency: "INR", method: "card", notes: { userId: userA, organizationId: orgA, planName: "Pro Unlimited" } } } }
  });
  assert.equal((await fetch(`${base}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(payNewBody), "x-razorpay-event-id": "evt_new_2" },
    body: payNewBody
  })).status, 200);
  const oldFullRf = JSON.stringify({
    event: "refund.processed",
    payload: { refund: { entity: { id: "rfnd_old_full", payment_id: payIdMiss, amount: 499900 } }, payment: { entity: { id: payIdMiss, order_id: orderIdMiss, amount: 499900 } } }
  });
  assert.equal((await fetch(`${base}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(oldFullRf), "x-razorpay-event-id": "evt_old_full" },
    body: oldFullRf
  })).status, 200);
  const userAAfterOldRefund = await db.collection("users").findOne({ userId: userA });
  assert.equal(userAAfterOldRefund.isPaid, true, "Refunding older invoice wrongly expired newer active plan!");
  assert.equal(userAAfterOldRefund.plan, "Pro Unlimited");

  // 2e. Verify multi-org mismatch rejected (403)
  await db.collection("razorpay_orders").insertOne({
    orderId: "order_other_org", userId: userA, organizationId: orgB, planName: "Starter", billingCycle: "monthly",
    currency: "INR", originalAmount: 2999, discountAmount: 0, finalAmount: 2999, amountPaisa: 299900, status: "created"
  });
  const badOrgVerify = await fetch(`${base}/api/razorpay/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieA },
    body: JSON.stringify({
      razorpay_order_id: "order_other_org",
      razorpay_payment_id: "pay_other_org",
      razorpay_signature: signRzpPayment("order_other_org", "pay_other_org")
    })
  });
  assert.equal(badOrgVerify.status, 403);

  // 2f. Stale processing webhook (>10m) is reclaimed cleanly
  await db.collection("razorpay_orders").insertOne({
    orderId: "order_stale_1", userId: userB, organizationId: orgB, planName: "Starter", billingCycle: "monthly",
    currency: "INR", originalAmount: 2999, discountAmount: 0, finalAmount: 2999, amountPaisa: 299900, status: "created"
  });
  await db.collection("razorpay_webhook_events").insertOne({
    eventId: "evt_stale_1", event: "payment.captured", status: "processing",
    claimedAt: new Date(Date.now() - 15 * 60 * 1000).toISOString()
  });
  const staleBody = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_stale_1", order_id: "order_stale_1", amount: 299900, currency: "INR", method: "upi", notes: { userId: userB, organizationId: orgB } } } }
  });
  const staleRes = await (await fetch(`${base}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signRzpWebhook(staleBody), "x-razorpay-event-id": "evt_stale_1" },
    body: staleBody
  })).json();
  assert.equal(staleRes.duplicate, false, "Stale processing webhook was not reclaimed!");
  console.log("PASS Part 2: Razorpay billing/webhook/refund/stale-lease checks");

  // ── Part 3: Legacy FB/IG webhooks, comments, conversations & ads/chat ──
  await db.collection("accounts").insertMany([
    { userId: userA, organizationId: orgA, platform: "facebook", pageId: "pg_shared", providerAccountId: "pg_shared", name: "Page A", accessToken: "tok_a" },
    { userId: userB, organizationId: orgB, platform: "facebook", pageId: "pg_shared", providerAccountId: "pg_shared", name: "Page B", accessToken: "tok_b" },
    { userId: userA, organizationId: orgA, platform: "instagram", igUserId: "ig_shared", linkedPageId: "pg_shared", providerAccountId: "ig_shared", name: "IG A", accessToken: "tok_ig_a" }
  ]);
  await db.collection("ad_accounts").insertOne({ accountId: "act_b_secret", id: "act_b_secret", userId: userB, organizationId: orgB, name: "B Ads", accessToken: "tok_ads_b" });

  // Invalid signature rejected
  assert.equal((await fetch(`${base}/api/webhook/facebook`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": "sha256=" + "0".repeat(64) },
    body: JSON.stringify({ object: "page", entry: [] })
  })).status, 401);

  // Concurrent duplicate FB DM returns [200, 200] & fans out to both orgs isolated
  for (const platform of ["facebook", "instagram"]) {
    const id = "shared_" + platform;
    const changes = platform === "facebook"
      ? [{ field: "feed", value: { item: "comment", verb: "add", comment_id: id, message: "test" } }]
      : [{ field: "comments", value: { id, text: "test" } }];
    for (const organizationId of [orgA, orgB]) {
      await db.collection("accounts").insertOne({ organizationId, userId: userA, platform, providerAccountId: id });
    }
    const body = JSON.stringify({ object: platform === "facebook" ? "page" : platform, entry: [{ id, changes,
      messaging: [{ sender: { id: "visitor" }, message: { mid: id, text: "private fixture" } }] }] });
    const send = () => fetch(base + "/api/webhook/" + platform, {
      method: "POST", headers: { "x-hub-signature-256": signMeta(body) }, body
    });
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    for (const organizationId of [orgA, orgB]) {
      const scope = { platform, organizationId, userId: userA };
      const thread = await db.collection("conversations").findOne({ ...scope, recipientId: "visitor" });
      assert.equal(thread?.messages.length, 1);
      assert.equal(await db.collection("comments").countDocuments({ ...scope, externalCommentId: id }), 1);
    }
    assert.equal(await db.collection("webhook_logs").countDocuments({ account: id, payload: { $exists: true } }), 0);
  }
  const fbPayload = JSON.stringify({
    object: "page",
    entry: [{
      id: "pg_shared",
      messaging: [
        { sender: { id: "cust_1" }, timestamp: 1766000000000, message: { mid: "mid_dup_1", text: "Hello" } },
        { sender: { id: "pg_shared" }, timestamp: 1766000001000, message: { mid: "mid_echo_1", text: "Echo", is_echo: true } }
      ]
    }]
  });
  const [fb1, fb2] = await Promise.all([
    fetch(`${base}/api/webhook/facebook`, { method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(fbPayload) }, body: fbPayload }),
    fetch(`${base}/api/webhook/facebook`, { method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(fbPayload) }, body: fbPayload })
  ]);
  assert.deepEqual([fb1.status, fb2.status], [200, 200], "Concurrent duplicate FB webhook returned non-200!");
  const convA = await db.collection("conversations").findOne({ organizationId: orgA, recipientId: "cust_1" });
  const convB = await db.collection("conversations").findOne({ organizationId: orgB, recipientId: "cust_1" });
  assert.ok(convA && convB, "Multi-tenant fan-out failed!");
  assert.equal(convA.messages.length, 1, "Duplicate/echo message leaked into Tenant A!");
  assert.equal(convB.messages.length, 1, "Duplicate/echo message leaked into Tenant B!");

  // Out-of-order older message does not reopen resolved conversation
  await db.collection("conversations").updateOne({ _id: convA._id }, { $set: { status: "resolved" } });
  const oldFbPayload = JSON.stringify({
    object: "page",
    entry: [{ id: "pg_shared", messaging: [{ sender: { id: "cust_1" }, timestamp: 1765000000000, message: { mid: "mid_old_1", text: "Old message" } }] }]
  });
  assert.equal((await fetch(`${base}/api/webhook/facebook`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(oldFbPayload) }, body: oldFbPayload
  })).status, 200);
  const convAAfterOld = await db.collection("conversations").findOne({ _id: convA._id });
  assert.equal(convAAfterOld.status, "resolved", "Out-of-order old message wrongly reopened resolved thread!");

  // >1000-byte IG comment succeeds (SHA-256 dedup key)
  const longText = "x".repeat(1500);
  const igPayload = JSON.stringify({
    object: "instagram",
    entry: [{ id: "ig_shared", changes: [{ field: "comments", value: { id: "ig_long_1", text: longText, from: { username: "carol" }, media: { id: "med_1" }, timestamp: "2026-12-20T00:00:00+0000" } }] }]
  });
  assert.equal((await fetch(`${base}/api/webhook/instagram`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(igPayload) }, body: igPayload
  })).status, 200);
  assert.equal((await db.collection("comments").findOne({ id: "ig_cmt_ig_long_1" }))?.text.length, 1500);

  // Comment-origin meta_private_reply conversation MUST fail 24h DM window (409)
  await db.collection("conversations").insertOne({
    userId: userA, organizationId: orgA, externalId: "meta_dm_instagram_private_c1",
    source: "meta_private_reply", platform: "instagram", recipientId: "cust_priv",
    messages: [{ id: "cmt_c1", sender: "user", text: "Comment", timestamp: new Date().toISOString() }],
    lastMessageAt: new Date().toISOString(), status: "open"
  });
  const privReplyRes = await fetch(`${base}/api/conversations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieA },
    body: JSON.stringify({ externalId: "meta_dm_instagram_private_c1", text: "Follow up" })
  });
  assert.equal(privReplyRes.status, 409, "Comment-origin conversation wrongly bypassed 24h DM window!");

  // DELETE /api/comments missing id returns 404
  const delMiss = await fetch(`${base}/api/comments?id=does_not_exist`, {
    method: "DELETE", headers: { Origin: base, Cookie: cookieA }
  });
  assert.equal(delMiss.status, 404);

  // POST /api/ads/chat rejects other tenant's selectedAccount (403)
  const chatIdor = await fetch(`${base}/api/ads/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieA },
    body: JSON.stringify({ query: "create campaign Hijack budget 5000", selectedAccount: "act_b_secret" })
  });
  assert.equal(chatIdor.status, 403, "ads/chat allowed creating campaign under another tenant's ad account!");
  console.log("PASS Part 3: Webhooks, comments, conversations & ads/chat checks");

  // ── Part 4: Multi-org safe delete & sanitized export ──
  // Add userB as member of orgA as well, with orgB data & session intact
  await db.collection("organization_memberships").insertOne({
    membershipId: "mem_multi_test", organizationId: orgA, workspaceId: "ws_a", userId: userB, role: "org_member", status: "Active"
  });
  await db.collection("social_accounts").insertOne({ _id: key(orgA, "facebook", "pg_a"), tenant: orgA, platform: "facebook", id: "pg_a", token: "SECRET_SOCIAL_TOKEN" });
  await db.collection("crm_leads").insertOne({ organizationId: orgA, id: "lead_1", status: "New", details: "ENC_DETAILS", notes: "ENC_NOTES" });
  await db.collection("ad_accounts").insertOne({ organizationId: orgA, userId: userA, accountId: "act_a_1", accessToken: "SECRET_AD_TOKEN" });
  await db.collection("posts").insertOne({ id: "post_b_owned", userId: userB, organizationId: orgB, title: "Org B Keep Me", status: "Draft" });
  const sessionsBeforeB = await db.collection("sessions").countDocuments({ userId: userB });

  const exportRes = await fetch(`${base}/api/tenant/export`, { headers: { Cookie: cookieA } });
  assert.equal(exportRes.status, 200);
  const expJson = await exportRes.json();
  const expRaw = JSON.stringify(expJson);
  assert.equal(expJson.export.summary.metaWorkspaceAccounts, 1);
  assert.equal(expJson.export.summary.crmLeads, 1);
  assert.equal(expRaw.includes("SECRET_SOCIAL_TOKEN"), false);
  assert.equal(expRaw.includes("SECRET_AD_TOKEN"), false);
  assert.equal(expRaw.includes("ENC_DETAILS"), false);

  await links.insertOne({ organizationId: orgA, pageId: "1234", state: "subscribed" });
  const delRes = await fetch(`${base}/api/tenant/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieA },
    body: JSON.stringify({ password: "StrongPassword!A1", confirmationPhrase: "DELETE MY ORGANIZATION" })
  });
  assert.equal(delRes.status, 200);
  assert.equal(await links.countDocuments({ organizationId: orgA }), 0);
  assert.equal(await db.collection("social_accounts").countDocuments({ tenant: orgA }), 0);
  assert.equal(await db.collection("crm_leads").countDocuments({ organizationId: orgA }), 0);
  assert.equal(await db.collection("ad_accounts").countDocuments({ organizationId: orgA }), 0);
  assert.ok(await db.collection("posts").findOne({ id: "post_b_owned" }), "Deleting Org A destroyed Org B post for multi-org user!");
  assert.equal(await db.collection("sessions").countDocuments({ userId: userB }), sessionsBeforeB, "Deleting Org A revoked multi-org user's Org B session!");
  console.log("PASS Part 4: Multi-org tenant export & delete checks");

  // ── Part 5: Round 2 E2E regressions ──
  // 5a. Mid-settleRazorpayPayment fault injection right after billing_history write
  const { registerHooks } = await import("node:module");
  const { existsSync } = await import("node:fs");
  const { pathToFileURL, fileURLToPath } = await import("node:url");
  const pathMod = await import("node:path");
  const repoRoot = pathMod.resolve(pathMod.dirname(fileURLToPath(import.meta.url)), "..");
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const baseTarget = pathMod.join(repoRoot, specifier.slice(2));
        for (const candidate of [baseTarget, `${baseTarget}.js`, `${baseTarget}.mjs`, pathMod.join(baseTarget, "index.js")]) {
          if (existsSync(candidate)) return { shortCircuit: true, url: pathToFileURL(candidate).href };
        }
      }
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !pathMod.extname(specifier)) {
        const parentDir = pathMod.dirname(fileURLToPath(context.parentURL));
        const baseTarget = pathMod.resolve(parentDir, specifier);
        for (const candidate of [`${baseTarget}.js`, `${baseTarget}.mjs`, pathMod.join(baseTarget, "index.js")]) {
          if (existsSync(candidate)) return { shortCircuit: true, url: pathToFileURL(candidate).href };
        }
      }
      return nextResolve(specifier, context);
    }
  });
  const { settleRazorpayPayment } = await import("../lib/billing/razorpay.js");
  const faultUser = "usr_fault_1";
  const faultOrg = "org_fault_1";
  const faultOrder = "order_fault_1";
  const faultPay = "pay_fault_1";
  await db.collection("users").insertOne({ userId: faultUser, email: "fault@example.com", name: "Fault User", organizationId: faultOrg, plan: "5-Day Trial", isPaid: false });
  await db.collection("organizations").insertOne({ organizationId: faultOrg, plan: "5-Day Trial", isPaid: false, status: "Active" });
  await db.collection("coupons").insertOne({ code: "FAULT10", type: "percentage", value: 10, usedCount: 0, status: "active" });
  await db.collection("razorpay_orders").insertOne({
    orderId: faultOrder, userId: faultUser, organizationId: faultOrg, planName: "Growth", billingCycle: "monthly",
    currency: "INR", originalAmount: 4999, discountAmount: 500, finalAmount: 4499, amountPaisa: 449900, couponCode: "FAULT10", status: "created"
  });
  const sharedClient = await (await import("../lib/mongodb.js")).default;
  const origDbMethod = sharedClient.db.bind(sharedClient);
  let failOrgOnce = true;
  let faultInjectedHit = false;
  sharedClient.db = (...dbArgs) => {
    const targetDb = origDbMethod(...dbArgs);
    return new Proxy(targetDb, {
      get(dbTarget, dbProp) {
        if (dbProp === "collection") {
          return (name, ...colArgs) => {
            const col = dbTarget.collection(name, ...colArgs);
            if (name === "organizations" && failOrgOnce) {
              return new Proxy(col, {
                get(target, prop) {
                  if (prop === "updateOne") {
                    return async (...args) => {
                      if (failOrgOnce) {
                        failOrgOnce = false;
                        faultInjectedHit = true;
                        throw new Error("Injected DB failure after billing_history write");
                      }
                      return target.updateOne(...args);
                    };
                  }
                  const val = target[prop];
                  return typeof val === "function" ? val.bind(target) : val;
                }
              });
            }
            return col;
          };
        }
        const val = dbTarget[dbProp];
        return typeof val === "function" ? val.bind(dbTarget) : val;
      }
    });
  };
  try {
    await assert.rejects(
      settleRazorpayPayment({
        orderId: faultOrder, paymentId: faultPay, userId: faultUser, organizationId: faultOrg,
        planName: "Growth", billingCycle: "monthly", amountPaid: 4499, couponCode: "FAULT10", source: "fault-test"
      }),
      /Injected DB failure/
    );
    assert.equal(faultInjectedHit, true, "Fault injection never fired!");
  } finally {
    sharedClient.db = origDbMethod;
  }
  const midSettlement = await db.collection("razorpay_payment_settlements").findOne({ _id: faultPay });
  assert.equal(midSettlement?.status, "partial_settled", "Settlement claim should be marked partial_settled after post-invoice throw!");
  assert.equal(await db.collection("billing_history").countDocuments({ paymentId: faultPay }), 1);

  const retrySettled = await settleRazorpayPayment({
    orderId: faultOrder, paymentId: faultPay, userId: faultUser, organizationId: faultOrg,
    planName: "Growth", billingCycle: "monthly", amountPaid: 4499, couponCode: "FAULT10", source: "fault-retry"
  });
  assert.equal(retrySettled.alreadySettled, false);
  const thirdCall = await settleRazorpayPayment({
    orderId: faultOrder, paymentId: faultPay, userId: faultUser, organizationId: faultOrg,
    planName: "Growth", billingCycle: "monthly", amountPaid: 4499, couponCode: "FAULT10", source: "fault-third"
  });
  assert.equal(thirdCall.alreadySettled, true);
  assert.equal(await db.collection("billing_history").countDocuments({ paymentId: faultPay }), 1, "Retry duplicated billing_history invoice!");
  assert.equal((await db.collection("organizations").findOne({ organizationId: faultOrg }))?.plan, "Growth", "Retry failed to update org plan!");
  assert.equal((await db.collection("razorpay_orders").findOne({ orderId: faultOrder }))?.status, "paid", "Retry failed to update order status!");
  assert.equal((await db.collection("coupons").findOne({ code: "FAULT10" }))?.usedCount, 1, "Coupon usage count was not exactly 1!");
  assert.equal((await db.collection("razorpay_payment_settlements").findOne({ _id: faultPay }))?.status, "settled");

  // 5b. finalizeIfComplete must NOT clear syncPartialError or advance lastSyncAt
  await (await collection("social_accounts")).updateOne(
    { _id: key("org_sync", "instagram", "ig_1") },
    { $set: { "metadata.syncState": "partial", "metadata.syncPartialError": true, "metadata.syncError": "Some post comments failed", "metadata.lastSyncAt": "2026-12-01T00:00:00.000Z", "metadata.lastSyncAttemptAt": "2026-12-20T00:00:00.000Z" } }
  );
  await (await collection("social_jobs")).deleteMany({ tenant: "org_sync", "payload.account": "ig_1", status: { $in: ["pending", "processing", "dead"] } });
  const finalized = await SocialSyncService.finalizeIfComplete("org_sync", "instagram", "ig_1");
  assert.equal(finalized, false, "finalizeIfComplete wrongly cleared sync with partial error!");
  const afterPartialFinalize = await (await collection("social_accounts")).findOne({ _id: key("org_sync", "instagram", "ig_1") });
  assert.equal(afterPartialFinalize.metadata.lastSyncAt, "2026-12-01T00:00:00.000Z");

  // 5c. processEvent FB comment hide / unhide verbs
  await (await collection("social_accounts")).insertOne({
    _id: key("org_sync", "facebook", "pg_fb_multi"), tenant: "org_sync", platform: "facebook", id: "pg_fb_multi",
    page_id: "pg_fb_multi", name: "Multi FB", token: seal("tok_fb_multi"), status: "connected", metadata: {}
  });
  await processEvent("org_sync", {
    platform: "facebook", account: "pg_fb_multi",
    entry: { changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: "c_vis", post_id: "p_1", message: "Hello" } }] }
  });
  await processEvent("org_sync", {
    platform: "facebook", account: "pg_fb_multi",
    entry: { changes: [{ field: "feed", value: { item: "comment", verb: "hide", comment_id: "c_vis", post_id: "p_1" } }] }
  });
  assert.equal((await (await collection("social_comments")).findOne({ _id: key("org_sync", "facebook", "pg_fb_multi", "c_vis") }))?.data?.is_hidden, true);
  await processEvent("org_sync", {
    platform: "facebook", account: "pg_fb_multi",
    entry: { changes: [{ field: "feed", value: { item: "comment", verb: "unhide", comment_id: "c_vis", post_id: "p_1" } }] }
  });
  assert.equal((await (await collection("social_comments")).findOne({ _id: key("org_sync", "facebook", "pg_fb_multi", "c_vis") }))?.data?.is_hidden, false);

  // 5d. /social -> legacy accounts lifecycle bridge (Multi-Page under one Meta ID, Tenant C)
  const signupC = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomIp() },
    body: JSON.stringify({ name: "Tenant C", email: "tc@example.com", password: "StrongPassword!C1" })
  });
  assert.equal(signupC.status, 201);
  const cJson = await signupC.json();
  const cookieC = cookieFrom(signupC);
  const userC = cJson.user.userId;
  const orgC = cJson.user.organizationId;

  // Pre-insert an existing legacy FB account to prove reconnect preserves _id
  const existingFbInsert = await db.collection("accounts").insertOne({
    platform: "facebook", providerAccountId: "5001", pageId: "5001", userId: userC, organizationId: orgC,
    name: "Old Name", accessToken: "old_tok"
  });
  const selectionTicket = "ticket_bridge_test_1";
  await db.collection("social_cache").insertOne({
    _id: `social:selection:${selectionTicket}`,
    value: seal({
      tenant: orgC,
      user: userC,
      granted: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish"],
      truncated: false,
      candidates: [
        { platform: "facebook", id: "5001", name: "Page One Updated", pageId: "5001", token: "tok_5001", tasks: ["CREATE_CONTENT", "ANALYZE"], followers: 1200 },
        { platform: "facebook", id: "5002", name: "Page Two ReadOnly", pageId: "5002", token: "tok_5002", tasks: ["ANALYZE"], followers: 50 },
        { platform: "instagram", id: "8001", name: "ig_brand", displayName: "IG Brand", username: "ig_brand", pageId: "5001", pageName: "Page One Updated", token: "tok_5001", tasks: ["CREATE_CONTENT"], followers: 4500 }
      ]
    }),
    expiresAt: new Date(Date.now() + 600000)
  });
  const selRes = await fetch(`${base}/api/social/select`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieC },
    body: JSON.stringify({ ticket: selectionTicket, selected: ["facebook:5001", "facebook:5002", "instagram:8001"] })
  });
  assert.equal(selRes.status, 200);
  const selJson = await selRes.json();
  assert.equal(selJson.provisionedCount, 2, "Expected 1 publish-capable FB Page + 1 IG account bridged to legacy accounts");
  assert.equal(selJson.publishingSkipped.length, 1, "Read-only FB Page should be skipped from publisher bridge");
  assert.equal(await db.collection("social_accounts").countDocuments({ tenant: orgC }), 3);
  const reconnectedFb = await db.collection("accounts").findOne({ organizationId: orgC, platform: "facebook", providerAccountId: "5001" });
  assert.equal(String(reconnectedFb._id), String(existingFbInsert.insertedId), "Bridged reconnect must preserve existing legacy account _id!");
  assert.equal(reconnectedFb.name, "Page One Updated");
  assert.ok(reconnectedFb.accessToken.startsWith("enc:"), "Bridged token must be encrypted at rest!");
  assert.equal(await db.collection("accounts").countDocuments({ organizationId: orgC, platform: "facebook", providerAccountId: "5002" }), 0);
  assert.equal(await db.collection("accounts").countDocuments({ organizationId: orgC, platform: "instagram", providerAccountId: "8001" }), 1);

  // 5e. Legacy PATCH /api/conversations rejects invalid assignee and accepts real org member
  await db.collection("conversations").insertOne({
    userId: userC, organizationId: orgC, externalId: "conv_assign_test", platform: "facebook", status: "open", messages: []
  });
  const badAssign = await fetch(`${base}/api/conversations`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieC },
    body: JSON.stringify({ externalId: "conv_assign_test", assignedTo: "Fake Support Team" })
  });
  assert.equal(badAssign.status, 400, "PATCH /api/conversations must reject non-member assignee!");
  const goodAssign = await fetch(`${base}/api/conversations`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieC },
    body: JSON.stringify({ externalId: "conv_assign_test", assignedTo: userC })
  });
  assert.equal(goodAssign.status, 200);

  // 5f. GET /api/conversations returns real teamMembers
  const convListRes = await fetch(`${base}/api/conversations`, { headers: { Cookie: cookieC } });
  assert.equal(convListRes.status, 200);
  const convListJson = await convListRes.json();
  assert.ok(convListJson.teamMembers?.some((m) => m.userId === userC), "GET /api/conversations missing org teamMembers!");

  // 5g. POST /api/tenant/delete fails closed with 401 when Firebase-only user omits firebaseIdToken
  await db.collection("users").updateOne({ userId: userC }, { $set: { firebaseUid: "fb_uid_c", emailVerified: true }, $unset: { passwordHash: "" } });
  await db.collection("sessions").updateMany({ userId: userC }, { $set: { authProvider: "firebase" } });
  const fbDelFail = await fetch(`${base}/api/tenant/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieC },
    body: JSON.stringify({ confirmationPhrase: "DELETE MY ORGANIZATION" })
  });
  assert.equal(fbDelFail.status, 401);
  assert.match((await fbDelFail.json()).error || "", /Firebase re-authentication/i);

  // 5h. upsertAccount deduplicates legacy user-only row and preserves original userId on same-org reconnect
  const { upsertAccount, getAccountById } = await import("../lib/db.js");
  const legacyIns = await db.collection("accounts").insertOne({
    platform: "facebook", providerAccountId: "7001", pageId: "7001", userId: userA, name: "Legacy FB", accessToken: "old"
  });
  await upsertAccount({
    platform: "facebook", providerAccountId: "7001", pageId: "7001", userId: userA, organizationId: orgA, name: "Legacy FB Upgraded", accessToken: "new_tok"
  });
  assert.equal(await db.collection("accounts").countDocuments({ platform: "facebook", providerAccountId: "7001" }), 1, "upsertAccount duplicated legacy account!");
  const upgraded = await db.collection("accounts").findOne({ platform: "facebook", providerAccountId: "7001" });
  assert.equal(String(upgraded._id), String(legacyIns.insertedId));
  await upsertAccount({
    platform: "facebook", providerAccountId: "7001", pageId: "7001", userId: userB, organizationId: orgA, name: "Reconnected By Member", accessToken: "new_tok_2"
  });
  assert.equal((await db.collection("accounts").findOne({ _id: legacyIns.insertedId })).userId, userA, "Same-org reconnect wrongly overwrote creator userId!");

  // 5i. getAccountById respects tenant scope when two orgs connect the same Page ID
  await db.collection("accounts").insertOne({
    platform: "facebook", providerAccountId: "7001", pageId: "7001", userId: userB, organizationId: orgB, name: "Org B FB", accessToken: "tok_b7"
  });
  const scopedA = await getAccountById("7001", { organizationId: orgA, userId: userA });
  const scopedB = await getAccountById("7001", { organizationId: orgB, userId: userB });
  assert.equal(scopedA.organizationId, orgA);
  assert.equal(scopedB.organizationId, orgB);

  // 5j. Self-comment on FB/IG webhook does NOT insert unread FB comment or trigger automation loop
  await db.collection("rules").insertOne({
    userId: userA, organizationId: orgA, platform: "facebook", type: "comment", status: "active", account: "pg_shared",
    trigger: { keywords: ["price"] }, dmReply: { messages: [{ text: "Auto reply" }] }, stats: { totalTriggered: 0, totalRepliesSent: 0 }
  });
  const selfFbCmt = JSON.stringify({
    object: "page",
    entry: [{ id: "pg_shared", changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: "self_c1", post_id: "p1", from: { id: "pg_shared", name: "Page A" }, message: "The price is 99" } }] }]
  });
  assert.equal((await fetch(`${base}/api/webhook/facebook`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(selfFbCmt) }, body: selfFbCmt
  })).status, 200);
  assert.equal(await db.collection("comments").countDocuments({ id: "fb_cmt_self_c1" }), 0, "Self-authored FB comment was stored as unread customer comment!");
  assert.equal((await db.collection("rules").findOne({ organizationId: orgA, platform: "facebook" })).stats.totalTriggered, 0, "Self-authored FB comment triggered automation!");

  const selfIgCmt = JSON.stringify({
    object: "instagram",
    entry: [{ id: "ig_shared", changes: [{ field: "comments", value: { id: "self_ig_c1", from: { id: "ig_shared", username: "brand" }, media: { id: "m1" }, text: "Check price!" } }] }]
  });
  assert.equal((await fetch(`${base}/api/webhook/instagram`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signMeta(selfIgCmt) }, body: selfIgCmt
  })).status, 200);
  assert.equal(await db.collection("comments").countDocuments({ id: "ig_cmt_self_ig_c1" }), 0, "Self-authored IG comment was stored as unread customer comment!");

  // 5k. DELETE /api/accounts skips upstream token revocation when sibling channel shares the same Google token
  const yt1 = await db.collection("accounts").insertOne({
    userId: userC, organizationId: orgC, platform: "youtube", providerAccountId: "UC" + "1".repeat(22), name: "YT 1", accessToken: "shared_yt_tok", refreshToken: "shared_yt_ref"
  });
  await db.collection("accounts").insertOne({
    userId: userC, organizationId: orgC, platform: "youtube", providerAccountId: "UC" + "2".repeat(22), name: "YT 2", accessToken: "shared_yt_tok", refreshToken: "shared_yt_ref"
  });
  const delYt1 = await fetch(`${base}/api/accounts`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieC },
    body: JSON.stringify({ id: String(yt1.insertedId) })
  });
  assert.equal(delYt1.status, 200);
  const discEvent = await db.collection("security_events").findOne({ type: "SOCIAL_ACCOUNT_DISCONNECTED", organizationId: orgC });
  assert.match(discEvent?.details?.reason || "", /another connected channel shares/i, "DELETE /api/accounts did not guard shared token revocation!");

  // 5l. getUserById never auto-upserts legacy super-admin and preserves normal lookups
  const { getUserById, SUPER_ADMIN_ID, SUPER_ADMIN_EMAIL } = await import("../lib/db.js");
  await db.collection("users").deleteMany({
    $or: [{ userId: SUPER_ADMIN_ID }, { userId: "super_admin" }, { email: SUPER_ADMIN_EMAIL }]
  });
  const countBeforeAdminLookup = await db.collection("users").countDocuments({});
  assert.equal(await getUserById(SUPER_ADMIN_ID), null, "getUserById must not auto-upsert SUPER_ADMIN_ID!");
  assert.equal(await getUserById("super_admin"), null, "getUserById must not auto-upsert 'super_admin'!");
  assert.equal(await getUserById(null), null);
  assert.equal(await db.collection("users").countDocuments({}), countBeforeAdminLookup, "getUserById inserted a user document!");
  assert.equal((await getUserById(userC))?.userId, userC, "Normal userId lookup failed!");
  assert.equal((await getUserById("TC@EXAMPLE.COM"))?.userId, userC, "Case-insensitive email lookup failed!");

  // 5m. exportOrganizationData and deleteOrganizationData cover all 7 secondary tenant collections, strip secrets, and isolate multi-org users / Org B
  const { exportOrganizationData, deleteOrganizationData } = await import("../lib/security/tenant.js");
  const { encryptSecret } = await import("../lib/security/crypto.js");
  const tdOrgA = "org_td_sec_a";
  const tdOrgB = "org_td_sec_b";
  const tdSharedUser = "usr_td_shared";
  const tdSoleUser = "usr_td_sole";
  const secretAiPlain = "sk-test-super-secret-ai-key";
  const secretGadsPlain = "1//0g_secret_gads_refresh_token";
  const encAiKey = encryptSecret(secretAiPlain);
  const encGadsToken = encryptSecret(secretGadsPlain);

  await db.collection("organizations").insertMany([
    { organizationId: tdOrgA, name: "TD Org A", status: "Active", ownerUserId: tdSharedUser },
    { organizationId: tdOrgB, name: "TD Org B", status: "Active", ownerUserId: tdSharedUser }
  ]);
  await db.collection("workspaces").insertMany([
    { workspaceId: "ws_td_a", organizationId: tdOrgA, name: "A" },
    { workspaceId: "ws_td_b", organizationId: tdOrgB, name: "B" }
  ]);
  await db.collection("users").insertMany([
    { userId: tdSharedUser, email: "td-shared@example.com", name: "Shared" },
    { userId: tdSoleUser, email: "td-sole@example.com", name: "Sole" }
  ]);
  await db.collection("organization_memberships").insertMany([
    { membershipId: "mem_td_a1", organizationId: tdOrgA, userId: tdSharedUser, role: "org_owner", status: "Active" },
    { membershipId: "mem_td_a2", organizationId: tdOrgA, userId: tdSoleUser, role: "org_member", status: "Active" },
    { membershipId: "mem_td_b1", organizationId: tdOrgB, userId: tdSharedUser, role: "org_owner", status: "Active" }
  ]);
  await db.collection("sessions").insertMany([
    { sessionId: "sess_td_shared", userId: tdSharedUser, revoked: false },
    { sessionId: "sess_td_sole", userId: tdSoleUser, revoked: false }
  ]);
  await db.collection("refresh_tokens").insertMany([
    { tokenId: "rt_td_shared", userId: tdSharedUser },
    { tokenId: "rt_td_sole", userId: tdSoleUser }
  ]);

  await db.collection("content_safety_reports").insertMany([
    { organizationId: tdOrgA, fingerprint: "a".repeat(64), report: { score: 80 }, createdAt: new Date() },
    { organizationId: tdOrgB, fingerprint: "b".repeat(64), report: { score: 90 }, createdAt: new Date() }
  ]);
  await db.collection("content_safety_brands").insertMany([
    { _id: tdOrgA, organizationId: tdOrgA, name: "Brand A", guidelines: "Safe A" },
    { _id: tdOrgB, organizationId: tdOrgB, name: "Brand B", guidelines: "Safe B" }
  ]);
  await db.collection("workspace_ai_settings").insertMany([
    {
      organizationId: tdOrgA,
      mode: "workspace",
      provider: "openai",
      model: "gpt-4o-mini",
      apiKey: "top-level-secret-a",
      providers: {
        openai: { key: encAiKey, secret: "extra-secret-a", enabled: true, model: "gpt-4o-mini", lastTestStatus: "passed" }
      }
    },
    {
      organizationId: tdOrgB,
      mode: "workspace",
      provider: "openai",
      model: "gpt-4o-mini",
      providers: { openai: { key: encryptSecret("sk-org-b"), enabled: true, model: "gpt-4o-mini" } }
    }
  ]);
  await db.collection("ai_provider_audit").insertMany([
    { organizationId: tdOrgA, actor: tdSharedUser, provider: "openai", action: "save", at: new Date() },
    { organizationId: tdOrgB, actor: tdSharedUser, provider: "openai", action: "save", at: new Date() }
  ]);
  await db.collection("google_ads_connections").insertMany([
    { _id: `${tdOrgA}:${tdSharedUser}`, organizationId: tdOrgA, userId: tdSharedUser, refreshToken: encGadsToken, connectedAt: new Date() },
    { _id: `${tdOrgB}:${tdSharedUser}`, organizationId: tdOrgB, userId: tdSharedUser, refreshToken: encryptSecret("1//org_b"), connectedAt: new Date() }
  ]);
  await db.collection("ad_lead_schedules").insertMany([
    { _id: JSON.stringify([tdOrgA, tdSharedUser, "google", "1234567890"]), organizationId: tdOrgA, userId: tdSharedUser, provider: "google", customer: "1234567890", enabled: true },
    { _id: JSON.stringify([tdOrgB, tdSharedUser, "google", "1234567890"]), organizationId: tdOrgB, userId: tdSharedUser, provider: "google", customer: "1234567890", enabled: true }
  ]);
  await db.collection("marketing_runs").insertMany([
    { organizationId: tdOrgA, runId: "run_td_a", agent: "market", status: "completed", createdAt: new Date() },
    { organizationId: tdOrgB, runId: "run_td_b", agent: "market", status: "completed", createdAt: new Date() }
  ]);
  await db.collection("workspace_templates").insertMany([
    { organizationId: tdOrgA, id: "td-template-a", name: "A" },
    { organizationId: tdOrgB, id: "td-template-b", name: "B" }
  ]);
  for (const collection of ["onboarding_progress", "business_profiles"]) {
    await db.collection(collection).insertMany([
      { organizationId: tdOrgA, userId: tdSharedUser },
      { organizationId: tdOrgB, userId: tdSharedUser }
    ]);
  }

  await db.collection("accounts").insertOne({ userId: tdSharedUser, name: "personal legacy account" });
  await links.insertOne({ organizationId: tdOrgA, pageId: "12345", token: "fixture-secret", state: "subscribed" });
  const exportedA = await exportOrganizationData(tdOrgA, tdSharedUser);
  assert.equal(exportedA.data.socialAccounts.some(a => a.name === "personal legacy account"), false);
  assert.deepEqual(exportedA.data.metaLeadPages, [{ pageId: "12345", state: "subscribed" }]);
  for (const field of [
    "contentSafetyReports",
    "contentSafetyBrands",
    "workspaceAiSettings",
    "aiProviderAudit",
    "googleAdsConnections",
    "adLeadSchedules",
    "marketingRuns",
    "workspaceTemplates",
    "onboardingProgress",
    "businessProfiles"
  ]) {
    assert.equal(exportedA.summary[field], 1, `Expected export summary.${field} === 1`);
    assert.equal(exportedA.data[field].length, 1, `Expected export data.${field}.length === 1`);
    assert.equal(exportedA.data[field][0].organizationId, tdOrgA, `Org B leaked in ${field}!`);
  }
  const exportedAi = exportedA.data.workspaceAiSettings[0];
  assert.equal(exportedAi.apiKey, undefined);
  assert.equal(exportedAi.providers.openai.key, undefined);
  assert.equal(exportedAi.providers.openai.secret, undefined);
  assert.equal(exportedAi.providers.openai.hasKey, true);
  assert.equal(exportedAi.providers.openai.enabled, true);
  assert.equal(exportedAi.providers.openai.model, "gpt-4o-mini");
  assert.equal(exportedA.data.googleAdsConnections[0].refreshToken, undefined);
  const exportedStr = JSON.stringify(exportedA);
  for (const leaked of [encAiKey, secretAiPlain, "top-level-secret-a", "extra-secret-a", encGadsToken, secretGadsPlain]) {
    assert.equal(exportedStr.includes(leaked), false, `Export leaked secret: ${leaked}`);
  }

  const delResA = await deleteOrganizationData(tdOrgA, { actorUserId: tdSharedUser, reason: "Regression test" });
  assert.equal(await db.collection("accounts").countDocuments({ userId: tdSharedUser, name: "personal legacy account" }), 1);
  for (const collection of ["onboarding_progress", "business_profiles"]) {
    assert.equal(await db.collection(collection).countDocuments({ organizationId: tdOrgA }), 0);
    assert.equal(await db.collection(collection).countDocuments({ organizationId: tdOrgB }), 1);
  }
  assert.equal(await db.collection("workspace_templates").countDocuments({ organizationId: tdOrgA }), 0);
  assert.equal(await db.collection("workspace_templates").countDocuments({ organizationId: tdOrgB }), 1);
  const expectedDelFields = [
    "metaLeadPages", "workspaceTemplates", "onboardingProgress", "businessProfiles", "sessions", "refreshTokens",
    "contentSafetyReports",
    "contentSafetyBrands",
    "workspaceAiSettings",
    "aiProviderAudit",
    "googleAdsConnections",
    "adLeadSchedules",
    "marketingRuns"
  ];
  for (const field of expectedDelFields) {
    assert.equal(delResA.deletedCounts[field], 1, `Expected deletedCounts.${field} === 1`);
  }
  const delEvent = await db.collection("security_events").findOne({ type: "ORGANIZATION_DELETED", organizationId: tdOrgA });
  for (const field of expectedDelFields) {
    // All token-named fields are redacted by the security logger. The returned
    // counter is checked above, and the affected rows are checked below.
    const expected = field === "refreshTokens" ? "[REDACTED]" : 1;
    assert.equal(delEvent?.details?.deletedCounts?.[field], expected, `Unexpected audit value for ${field}`);
  }
  for (const colName of [
    "content_safety_reports",
    "content_safety_brands",
    "workspace_ai_settings",
    "ai_provider_audit",
    "google_ads_connections",
    "ad_lead_schedules",
    "marketing_runs"
  ]) {
    assert.equal(await db.collection(colName).countDocuments({ organizationId: tdOrgA }), 0, `${colName} not deleted for Org A!`);
    assert.equal(await db.collection(colName).countDocuments({ organizationId: tdOrgB }), 1, `${colName} wrongly deleted for Org B!`);
  }
  assert.equal(await db.collection("sessions").countDocuments({ userId: tdSharedUser }), 1, "Multi-org user session was wrongly deleted!");
  assert.equal(await db.collection("refresh_tokens").countDocuments({ userId: tdSharedUser }), 1, "Multi-org user refresh token was wrongly deleted!");
  assert.equal(await db.collection("sessions").countDocuments({ userId: tdSoleUser }), 0, "Sole-org user session was not deleted!");
  assert.equal(await db.collection("refresh_tokens").countDocuments({ userId: tdSoleUser }), 0, "Sole-org user refresh token was not deleted!");

  console.log("PASS Part 5: Round 2 & Round 3 E2E regressions");

  console.log("\nALL DEEP AUDIT MONGO TESTS PASSED!");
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
