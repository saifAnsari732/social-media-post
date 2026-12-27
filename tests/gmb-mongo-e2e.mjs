import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";

const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const uri = mongo.getUri("postfly");
process.env.DATABASE_URL = uri;
process.env.ENCRYPTION_MASTER_KEY = randomBytes(32).toString("hex");
process.env.SESSION_SIGNING_SECRET = randomBytes(32).toString("hex");

const { encryptSecret } = await import("../lib/security/crypto.js");
const {
  claimIdempotencyKey,
  enqueueGmbSyncJob,
  ensureGmbIndexes,
  finishIdempotencyKey,
  resolveAuthorizedGmbLocation,
  retryDeadGmbJob,
  runGmbSyncJob,
  scheduleGmbSync,
  syncGmbAccount
} = await import("../lib/gmbSync.mjs");
const { claimDuePost } = await import("../lib/scheduledPublishing.mjs");

const client = new MongoClient(uri);
await client.connect();
const db = client.db("postfly");
await ensureGmbIndexes(db);

let server;
try {
  console.log("── PART 1: Isolated MongoDB Multi-Account Sync, Partial Failures & Dead-Letter Recovery ──");
  const orgA = "org_gmb_alpha";
  const orgB = "org_gmb_beta";

  // Seed Org A with two Google accounts (one multi-location, one empty/no_profiles)
  const accA1 = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgA,
    userId: "user_a",
    providerAccountId: "owner-a@alpha.example",
    name: "Alpha Owner",
    googleProfile: { email: "owner-a@alpha.example", name: "Alpha Owner" },
    accessToken: encryptSecret("tok-alpha-1"),
    refreshToken: encryptSecret("ref-alpha-1"),
    tokensEncrypted: true,
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });

  const accA2 = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgA,
    userId: "user_a",
    providerAccountId: "newclient@alpha.example",
    name: "New Client",
    googleProfile: { email: "newclient@alpha.example", name: "New Client" },
    accessToken: encryptSecret("tok-alpha-2"),
    refreshToken: encryptSecret("ref-alpha-2"),
    tokensEncrypted: true,
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });

  await db.collection("organization_memberships").insertOne({
    organizationId: orgA,
    userId: "user_a",
    role: "org_owner",
    status: "Active"
  });

  // Mock Google API where location 1002 fails reviews with 403 (partial sync test!)
  const partialMockRequest = async (root, path) => {
    if (root === "accounts" && path.startsWith("/accounts")) {
      return { accounts: [{ name: "accounts/501", accountName: "Alpha Clinics", type: "ORGANIZATION", role: "OWNER" }] };
    }
    if (root === "info" && path.startsWith("/accounts/501/locations")) {
      return {
        locations: [
          {
            name: "locations/1001",
            title: "Alpha Main Clinic",
            categories: { primaryCategory: { name: "gcid:dentist", displayName: "Dentist" } },
            storefrontAddress: { addressLines: ["10 Main St"], locality: "Austin", regionCode: "US" },
            phoneNumbers: { primaryPhone: "+1 512-555-0111" },
            websiteUri: "https://alpha.example"
          },
          {
            name: "locations/1002",
            title: "Alpha South Clinic",
            categories: { primaryCategory: { name: "gcid:dentist", displayName: "Dentist" } }
          }
        ]
      };
    }
    if (root === "verifications" && path.endsWith("/VoiceOfMerchantState")) {
      return path.includes("1001") ? { hasVoiceOfMerchant: true } : { hasVoiceOfMerchant: false, verify: {} };
    }
    if (root === "verifications" && path.endsWith("/verifications")) return { verifications: [] };
    if (root === "business" && path.includes("/locations/1001/reviews")) {
      return {
        averageRating: 4.5,
        totalReviewCount: 2,
        reviews: [
          {
            reviewId: "rev_a1",
            starRating: "ONE",
            comment: "Overcharged on billing — considering calling my lawyer.",
            reviewer: { displayName: "Jane D." },
            createTime: "2026-12-20T10:00:00Z",
            updateTime: "2026-12-20T10:00:00Z"
          }
        ]
      };
    }
    if (root === "business" && path.includes("/locations/1002/reviews")) {
      throw Object.assign(new Error("Permission denied on location 1002 reviews"), { status: 403, code: "permission_denied" });
    }
    if (root === "business" && path.includes("/localPosts")) {
      return {
        localPosts: [
          { name: "accounts/501/locations/1001/localPosts/p1", topicType: "STANDARD", summary: "Open Saturdays!", state: "LIVE" }
        ]
      };
    }
    if (root === "performance") {
      return {
        multiDailyMetricTimeSeries: [
          {
            dailyMetricTimeSeries: [
              { dailyMetric: "WEBSITE_CLICKS", timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 20 }, value: "15" }] } }
            ]
          }
        ]
      };
    }
    return {};
  };

  const rawAcc1 = await db.collection("accounts").findOne({ _id: accA1.insertedId });
  const syncRes = await syncGmbAccount(db, { ...rawAcc1, accessToken: "tok-alpha-1", refreshToken: "ref-alpha-1" }, {
    request: partialMockRequest,
    refresh: async () => "tok-alpha-1"
  });
  assert.equal(syncRes.locationsSynced, 2);
  assert.equal(syncRes.reviewsSynced, 1);
  assert.equal(syncRes.newReviewsDetected, 1);
  assert.equal(syncRes.status, "partial", "Partial failure on location 1002 must report partial status");

  const updatedAcc1 = await db.collection("accounts").findOne({ _id: accA1.insertedId });
  assert.equal(updatedAcc1.lastSyncedAt, undefined, "lastSyncedAt must NOT advance on partial sync failure");
  assert.ok(updatedAcc1.lastPartialSyncAt, "lastPartialSyncAt must be recorded");

  // Verify workspace notification created for sensitive low-star review with aligned schema (P1-6)
  const notifs = await db.collection("workspace_notifications").find({ organizationId: orgA, type: "gmb_review_flagged" }).toArray();
  assert.equal(notifs.length, 1);
  assert.equal(typeof notifs[0]._id, "string", "workspace_notifications._id must be a string");
  assert.ok(notifs[0].createdAt instanceof Date, "workspace_notifications.createdAt must be a BSON Date");
  assert.equal(notifs[0].readAt, null, "workspace_notifications.readAt must default to null");

  // Sync second Google account with 0 profiles -> connectionStatus: "no_profiles"
  const rawAcc2 = await db.collection("accounts").findOne({ _id: accA2.insertedId });
  await syncGmbAccount(db, { ...rawAcc2, accessToken: "tok-alpha-2", refreshToken: "ref-alpha-2" }, {
    request: async () => ({ accounts: [] }),
    refresh: async () => "tok-alpha-2"
  });
  const updatedAcc2 = await db.collection("accounts").findOne({ _id: accA2.insertedId });
  assert.equal(updatedAcc2.connectionStatus, "no_profiles");
  console.log("  ✔ Multi-account sync, partial failure reporting, review notifications & no_profiles status verified.");

  console.log("── PART 2: Cross-Tenant Access Denial & Idempotent Duplicate Submission Protection ──");
  await assert.rejects(
    () => resolveAuthorizedGmbLocation(db, { organizationId: orgB, userId: "user_b" }, "locations/1001"),
    (err) => err.status === 403 && err.code === "permission_denied"
  );
  const denialAudit = await db.collection("gmb_audit_logs").findOne({ organizationId: orgB, action: "cross_tenant_location_denied" });
  assert.ok(denialAudit, "Cross-tenant denial must be audit logged");

  const claim1 = await claimIdempotencyKey(db, { organizationId: orgA, scope: "create_location", key: "req-dup-1" });
  assert.equal(claim1.claimed, true);
  await finishIdempotencyKey(db, { organizationId: orgA, scope: "create_location", key: "req-dup-1", status: "completed", result: { locationId: "locations/999" } });
  const claim2 = await claimIdempotencyKey(db, { organizationId: orgA, scope: "create_location", key: "req-dup-1" });
  assert.equal(claim2.claimed, false);
  assert.equal(claim2.duplicate, true);
  assert.equal(claim2.existing.result.locationId, "locations/999");

  // Concurrent claimIdempotencyKey calls must allow exactly one winner
  const [raceA, raceB] = await Promise.all([
    claimIdempotencyKey(db, { organizationId: orgA, scope: "bulk_create_posts", key: "req-concurrent-1" }),
    claimIdempotencyKey(db, { organizationId: orgA, scope: "bulk_create_posts", key: "req-concurrent-1" })
  ]);
  const winners = [raceA, raceB].filter((r) => r.claimed);
  const losers = [raceA, raceB].filter((r) => !r.claimed);
  assert.equal(winners.length, 1, "Concurrent idempotency claim must have exactly 1 winner");
  assert.equal(losers.length, 1);
  assert.equal(losers[0].inProgress, true, "Concurrent loser must observe inProgress: true");
  console.log("  ✔ Cross-tenant isolation and atomic concurrent idempotency protection verified.");

  console.log("── PART 3: Background Sync Job Deduplication, Dead-Letter & Recovery ──");
  const enq1 = await enqueueGmbSyncJob(db, { organizationId: orgA, accountDbId: String(accA1.insertedId), dedupeKey: "test:a1" });
  const enq2 = await enqueueGmbSyncJob(db, { organizationId: orgA, accountDbId: String(accA1.insertedId), dedupeKey: "test:a1" });
  assert.equal(enq1.deduplicated, false);
  assert.equal(enq2.deduplicated, true);

  // Force non-retryable 403 approval error -> job transitions to dead
  const ranDead = await runGmbSyncJob({
    db,
    request: async () => { throw Object.assign(new Error("API approval required"), { status: 403, code: "approval_required" }); },
    refresh: async () => "tok"
  });
  assert.equal(ranDead, true);
  const deadJob = await db.collection("gmb_sync_jobs").findOne({ jobId: enq1.job.jobId });
  assert.equal(deadJob.status, "dead");

  const retried = await retryDeadGmbJob(db, orgA, enq1.job.jobId);
  assert.equal(retried.status, "pending");
  assert.equal(retried.attempts, 0);

  // P1-4: scheduleGmbSync must respect gmb_settings.autoSyncEnabled !== false and active org status
  await db.collection("gmb_sync_jobs").deleteMany({});
  await db.collection("organizations").insertOne({ organizationId: orgA, status: "Active" });
  await db.collection("gmb_settings").updateOne({ organizationId: orgA }, { $set: { autoSyncEnabled: false } }, { upsert: true });
  const schedDisabled = await scheduleGmbSync(db);
  assert.equal(schedDisabled.enqueued, 0, "scheduleGmbSync must skip orgs with autoSyncEnabled: false");

  await db.collection("gmb_settings").updateOne({ organizationId: orgA }, { $set: { autoSyncEnabled: true } }, { upsert: true });
  await db.collection("organizations").updateOne({ organizationId: orgA }, { $set: { status: "Suspended" } });
  const schedSuspended = await scheduleGmbSync(db);
  assert.equal(schedSuspended.enqueued, 0, "scheduleGmbSync must skip suspended organizations");

  await db.collection("organizations").updateOne({ organizationId: orgA }, { $set: { status: "Active" } });
  const schedActive = await scheduleGmbSync(db);
  assert.equal(schedActive.enqueued, 1, "scheduleGmbSync should enqueue eligible unsynced account");

  // P1-4: runGmbSyncJob must dead-letter queued jobs if org is subsequently suspended
  await db.collection("organizations").updateOne({ organizationId: orgA }, { $set: { status: "Suspended" } });
  let externalCalledForSuspended = false;
  const ranSuspended = await runGmbSyncJob({
    db,
    request: async () => { externalCalledForSuspended = true; return {}; },
    refresh: async () => "tok"
  });
  assert.equal(ranSuspended, true);
  assert.equal(externalCalledForSuspended, false, "runGmbSyncJob must not call external Google APIs for a suspended org");
  const suspendedJob = await db.collection("gmb_sync_jobs").findOne({ organizationId: orgA });
  assert.equal(suspendedJob?.status, "dead");
  console.log("  ✔ Background sync job dedup, lease execution, dead-lettering, autoSyncEnabled & active-org scheduleGmbSync/runGmbSyncJob verified.");

  console.log("── PART 4: Live HTTP E2E Against Built Next.js Server (RBAC, Cross-Tenant, Approval Gates, Disconnect) ──");
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  listener.close();
  await once(listener, "close");
  const base = `http://127.0.0.1:${port}`;

  const env = {
    ...process.env,
    DATABASE_URL: uri,
    NODE_ENV: "production",
    NEXT_PUBLIC_APP_URL: base,
    NEXT_PUBLIC_BASE_URL: base,
    APP_URL: base,
    CORS_ALLOWED_ORIGINS: base,
    SCHEDULE_DISPATCH_SECRET: randomBytes(32).toString("hex"),
    FIREBASE_PROJECT_ID: "",
    FIREBASE_WEB_API_KEY: "",
    GEMINI_API_KEY: "",
    IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/postflyr_test"
  };

  server = spawn(process.execPath, ["--require", "./tests/release-provider-mock.cjs", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env,
    stdio: "pipe"
  });

  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error("Next server exited prematurely");
    if (await fetch(`${base}/login`).then((r) => r.ok).catch(() => false)) break;
    if (i === 79) throw new Error("Next server startup timeout");
    await delay(500);
  }

  async function registerAndLogin(email, name) {
    const res = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: base },
      body: JSON.stringify({ name, email, password: "StrongPassword@2026!" })
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean);
    const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
    const data = await res.json();
    assert.ok(res.status === 200 || res.status === 201, `Signup failed for ${email} (${res.status}): ${JSON.stringify(data)}`);
    return { cookieHeader, user: data.user };
  }

  const userA = await registerAndLogin("gbp-owner-a@example.com", "GBP Owner A");
  const userB = await registerAndLogin("gbp-owner-b@example.com", "GBP Owner B");
  const orgRealA = userA.user.organizationId;

  // Attach a connected GBP account & synced location to real User A's org
  const realAcc = await db.collection("accounts").insertOne({
    platform: "gmb",
    organizationId: orgRealA,
    userId: userA.user.userId,
    providerAccountId: "real-a@clinic.example",
    name: "Real Clinic Owner",
    googleProfile: { email: "real-a@clinic.example", name: "Real Clinic Owner" },
    accessToken: encryptSecret("tok-real-a"),
    refreshToken: encryptSecret("ref-real-a"),
    tokensEncrypted: true,
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
    connectionStatus: "active",
    connectedAt: new Date().toISOString()
  });

  await db.collection("gmb_locations").insertOne({
    organizationId: orgRealA,
    userId: userA.user.userId,
    accountDbId: String(realAcc.insertedId),
    googleEmail: "real-a@clinic.example",
    accountId: "accounts/901",
    locationId: "locations/9001",
    title: "Real Clinic Downtown",
    primaryCategory: "Dentist",
    status: "verified",
    statusLabel: "Verified",
    verified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // 1. User A GET /api/gmb sees their location & NEVER receives raw tokens
  const getARes = await fetch(`${base}/api/gmb`, { headers: { cookie: userA.cookieHeader } });
  assert.equal(getARes.status, 200);
  const getAData = await getARes.json();
  assert.equal(getAData.overview.totalLocations, 1);
  assert.equal(JSON.stringify(getAData).includes("tok-real-a"), false, "Raw OAuth token must NEVER appear in API response");

  // 2. User B trying to access User A's locationId gets 403 Forbidden
  const crossRes = await fetch(`${base}/api/gmb`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userB.cookieHeader },
    body: JSON.stringify({ action: "get_business_profile", locationId: "locations/9001", live: false })
  });
  assert.equal(crossRes.status, 403, `Expected 403 for cross-tenant location read, got ${crossRes.status}`);

  // 3. AI Assistant returns requiresApproval: true and does NOT execute writes
  const aiRes = await fetch(`${base}/api/gmb`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify({ action: "ai_assistant", task: "description", locationId: "locations/9001" })
  });
  assert.equal(aiRes.status, 200);
  const aiData = await aiRes.json();
  assert.equal(aiData.requiresApproval, true);
  assert.ok(aiData.draftDescription.length > 20 && aiData.draftDescription.length <= 750);

  // 4. Write action without explicit approved: true is rejected with 400
  const unapprovedPatch = await fetch(`${base}/api/gmb`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify({
      action: "update_business_profile",
      locationId: "locations/9001",
      updateMask: ["title"],
      patch: { title: "Unapproved Change" }
    })
  });
  assert.equal(unapprovedPatch.status, 400);

  const unapprovedReply = await fetch(`${base}/api/gmb`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify({
      action: "publish_review_reply",
      locationId: "locations/9001",
      reviewId: "rev_1",
      comment: "Unapproved reply"
    })
  });
  assert.equal(unapprovedReply.status, 400);

  // 4b. P0-1: Viewer role in Org A receives 403 on POST /api/gmb write actions
  const userViewer = await registerAndLogin("gbp-viewer-a@example.com", "GBP Viewer A");
  await db.collection("organization_memberships").updateOne(
    { userId: userViewer.user.userId },
    { $set: { organizationId: orgRealA, role: "viewer", status: "Active" } }
  );
  await db.collection("users").updateOne(
    { userId: userViewer.user.userId },
    { $set: { organizationId: orgRealA, role: "viewer" } }
  );
  await db.collection("sessions").updateMany(
    { userId: userViewer.user.userId },
    { $set: { organizationId: orgRealA } }
  );
  for (const writeBody of [
    { action: "update_settings", autoSyncEnabled: false },
    { action: "create_question", locationId: "locations/9001", text: "Viewer attempt?", approved: true },
    { action: "bulk_create_posts", locationIds: ["locations/9001"], post: { topicType: "STANDARD", summary: "Viewer post" }, approved: true }
  ]) {
    const viewerWriteRes = await fetch(`${base}/api/gmb`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: base, cookie: userViewer.cookieHeader },
      body: JSON.stringify(writeBody)
    });
    assert.equal(viewerWriteRes.status, 403, `Viewer must receive 403 on ${writeBody.action}, got ${viewerWriteRes.status}`);
  }

  // 4c. P0-2: All 11 Growth & Q&A actions + bulk_create_posts (OFFER dates + coupon + idempotent replay) execute cleanly
  const gmbPost = (payload) => fetch(`${base}/api/gmb`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify(payload)
  });

  const listQRes = await gmbPost({ action: "list_questions", locationId: "locations/9001" });
  assert.equal(listQRes.status, 200, `list_questions failed: ${listQRes.status}`);
  const listQData = await listQRes.json();
  assert.equal(listQData.source, "live");
  assert.equal(listQData.questions.length, 1);

  const createQRes = await gmbPost({
    action: "create_question",
    locationId: "locations/9001",
    text: "Do you accept dental insurance?",
    answerText: "Yes, we accept most major plans.",
    approved: true
  });
  assert.equal(createQRes.status, 201);

  const upsertAnsRes = await gmbPost({
    action: "upsert_question_answer",
    locationId: "locations/9001",
    questionName: "locations/9001/questions/q1",
    answerText: "Yes, Saturday 9am to 2pm.",
    approved: true
  });
  assert.equal(upsertAnsRes.status, 200);

  const draftQaRes = await gmbPost({
    action: "draft_qa_answer",
    locationId: "locations/9001",
    questionText: "Do you offer weekend consultations?"
  });
  assert.equal(draftQaRes.status, 200);
  const draftQaData = await draftQaRes.json();
  assert.equal(draftQaData.requiresApproval, true);
  assert.ok(draftQaData.draftAnswer.length > 5);

  // Also test live AI provider qa_answer sets requiresApproval: true (P0-2 agent.js)
  await fetch(`${base}/api/ai-providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify({ action: "save", mode: "workspace", provider: "openai", model: "gpt-4.1-mini", enabled: true, key: "isolated-ai-fixture" })
  });
  const liveQaAiRes = await gmbPost({
    action: "ai_assistant",
    task: "qa_answer",
    locationId: "locations/9001",
    prompt: "Do you offer weekend consultations?"
  });
  assert.equal(liveQaAiRes.status, 200);
  const liveQaAiData = await liveQaAiRes.json();
  assert.equal(liveQaAiData.usedFallback, false);
  assert.equal(liveQaAiData.requiresApproval, true, "Live AI qa_answer must return requiresApproval: true");

  const delAnsRes = await gmbPost({
    action: "delete_question_answer",
    locationId: "locations/9001",
    questionName: "locations/9001/questions/q1",
    approved: true
  });
  assert.equal(delAnsRes.status, 200);

  const delQRes = await gmbPost({
    action: "delete_question",
    locationId: "locations/9001",
    questionName: "locations/9001/questions/q1",
    approved: true
  });
  assert.equal(delQRes.status, 200);

  const listLinksRes = await gmbPost({ action: "list_place_action_links", locationId: "locations/9001" });
  assert.equal(listLinksRes.status, 200);
  const listLinksData = await listLinksRes.json();
  assert.equal(listLinksData.source, "live");
  assert.equal(listLinksData.placeActionLinks.length, 1);

  const createLinkRes = await gmbPost({
    action: "create_place_action_link",
    locationId: "locations/9001",
    placeActionType: "ONLINE_APPOINTMENT",
    uri: "https://clinic.example/book-online",
    approved: true
  });
  assert.equal(createLinkRes.status, 201);

  const delLinkRes = await gmbPost({
    action: "delete_place_action_link",
    locationId: "locations/9001",
    linkName: "locations/9001/placeActionLinks/lnk1",
    approved: true
  });
  assert.equal(delLinkRes.status, 200);

  const auditRes = await gmbPost({ action: "get_local_seo_audit", locationId: "locations/9001" });
  assert.equal(auditRes.status, 200);
  const auditData = await auditRes.json();
  assert.ok(typeof auditData.scorecard?.overallScore === "number");

  // bulk_create_posts with OFFER dates + couponCode nested under offer + idempotent replay
  const bulkPayload = {
    action: "bulk_create_posts",
    batchId: "batch-offer-1",
    locationIds: ["locations/9001"],
    approved: true,
    post: {
      topicType: "OFFER",
      summary: "Save 20% on dental checkups all month.",
      event: { title: "Spring Checkup", schedule: { startDate: "2027-03-01", endDate: "2027-03-31" } },
      offer: { couponCode: "SMILE20" },
      callToAction: { actionType: "BOOK", url: "https://clinic.example/book" }
    }
  };
  const bulk1Res = await gmbPost(bulkPayload);
  assert.equal(bulk1Res.status, 200);
  const bulk1Data = await bulk1Res.json();
  assert.equal(bulk1Data.success, true);
  assert.equal(bulk1Data.publishedCount, 1);
  assert.equal(bulk1Data.results[0].status, "published");
  const savedBulkPost = await db.collection("gmb_posts").findOne({ organizationId: orgRealA, postId: bulk1Data.results[0].postId });
  assert.equal(savedBulkPost?.offer?.couponCode, "SMILE20");

  // Idempotent replay with same batchId must skip duplicate cleanly
  const bulk2Res = await gmbPost(bulkPayload);
  assert.equal(bulk2Res.status, 200);
  const bulk2Data = await bulk2Res.json();
  assert.equal(bulk2Data.success, true);
  assert.equal(bulk2Data.deduplicated, true);
  assert.equal(bulk2Data.publishedCount, 0);
  assert.equal(bulk2Data.results[0].status, "duplicate_skipped");

  // Seed a 2nd authorized location for multi-location bulk edge cases
  await db.collection("gmb_locations").insertOne({
    organizationId: orgRealA,
    accountDbId: String(realAcc.insertedId),
    accountId: "accounts/901",
    locationId: "locations/9002",
    title: "Real Org A Clinic Branch 2",
    verified: true,
    status: "verified",
    accountRole: "OWNER"
  });

  // Long batchId (>120 chars) must NOT collide across locations due to idempotency key truncation
  const longBatchRes = await gmbPost({
    action: "bulk_create_posts",
    batchId: "b".repeat(140),
    locationIds: ["locations/9001", "locations/9002"],
    approved: true,
    post: { topicType: "STANDARD", summary: "Long batchId multi-location post." }
  });
  assert.equal(longBatchRes.status, 200);
  const longBatchData = await longBatchRes.json();
  assert.equal(longBatchData.publishedCount, 2, "Both locations must publish with >120-char batchId");

  // Mixed raw & resource locationId formats ("9001" vs "locations/9001") must deduplicate to 1 publish
  const normDedupRes = await gmbPost({
    action: "bulk_create_posts",
    batchId: "batch-norm-1",
    locationIds: ["9001", "locations/9001"],
    approved: true,
    post: { topicType: "STANDARD", summary: "Normalized location dedup post." }
  });
  assert.equal(normDedupRes.status, 200);
  const normDedupData = await normDedupRes.json();
  assert.equal(normDedupData.publishedCount, 1, "Normalized locationIds must deduplicate before publishing");

  // Partial failure + idempotent retry with same batchId
  const partialPayload = {
    action: "bulk_create_posts",
    batchId: "batch-partial-retry-1",
    locationIds: ["locations/9001", "locations/9002"],
    approved: true,
    post: { topicType: "STANDARD", summary: "PARTIAL_RETRY_TEST multi-location update." }
  };
  const partial1Res = await gmbPost(partialPayload);
  assert.equal(partial1Res.status, 200);
  const partial1Data = await partial1Res.json();
  assert.equal(partial1Data.publishedCount, 1);
  assert.equal(partial1Data.failedCount, 1);
  assert.equal(partial1Data.results.find((r) => r.locationId === "locations/9001")?.status, "published");
  assert.equal(partial1Data.results.find((r) => r.locationId === "locations/9002")?.status, "failed");

  const partial2Res = await gmbPost(partialPayload);
  assert.equal(partial2Res.status, 200);
  const partial2Data = await partial2Res.json();
  assert.equal(partial2Data.publishedCount, 1, "Retry must publish only the previously failed location");
  assert.equal(partial2Data.skippedCount, 1, "Retry must skip already-published location as duplicate_skipped");
  assert.equal(partial2Data.failedCount, 0);
  assert.equal(partial2Data.results.find((r) => r.locationId === "locations/9001")?.status, "duplicate_skipped");
  assert.equal(partial2Data.results.find((r) => r.locationId === "locations/9002")?.status, "published");

  // 4d. P0-3: Scheduled GMB post from /gmb writes valid scheduledDispatchAt BSON Date, scheduledBy, bound gmbOptions, and dispatches end-to-end via POST /api/post
  const badSchedRes = await gmbPost({
    action: "create_post",
    mode: "schedule",
    locationIds: ["locations/9001"],
    post: { topicType: "STANDARD", summary: "Missing tz scheduled post" },
    scheduledAt: "2028-05-01T10:00"
  });
  assert.equal(badSchedRes.status, 400, "datetime-local without timezone must be rejected by futureDate");

  const badMediaSchedRes = await gmbPost({
    action: "create_post",
    mode: "schedule",
    locationIds: ["locations/9001"],
    post: { topicType: "STANDARD", summary: "Unapproved media", mediaUrl: "https://evil.example/pic.jpg" },
    scheduledAt: new Date(Date.now() + 3600_000).toISOString()
  });
  assert.equal(badMediaSchedRes.status, 400, "Unapproved external media URL must be rejected for scheduled GMB post");

  // Multi-location schedule with an invalid 2nd location must NOT leave an orphaned record for location 1
  const postsBeforeBadMulti = await db.collection("posts").countDocuments({ organizationId: orgRealA });
  const badMultiSchedRes = await gmbPost({
    action: "create_post",
    mode: "schedule",
    locationIds: ["locations/9001", "locations/999999"],
    post: { topicType: "STANDARD", summary: "Should not partially insert" },
    scheduledAt: new Date(Date.now() + 3600_000).toISOString()
  });
  assert.equal(badMultiSchedRes.status, 404);
  assert.equal(
    await db.collection("posts").countDocuments({ organizationId: orgRealA }),
    postsBeforeBadMulti,
    "Failed multi-location schedule must not leave partial orphaned records"
  );

  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const schedRes = await gmbPost({
    action: "create_post",
    mode: "schedule",
    locationIds: ["locations/9001"],
    post: {
      topicType: "STANDARD",
      summary: "Scheduled GMB update from /gmb",
      mediaUrl: "https://ik.imagekit.io/postflyr_test/promo.jpg"
    },
    scheduledAt: futureIso
  });
  assert.equal(schedRes.status, 201);
  const schedData = await schedRes.json();
  const schedId = schedData.records[0].id;
  const schedDoc = await db.collection("posts").findOne({ id: schedId });
  assert.ok(schedDoc.scheduledDispatchAt instanceof Date, "scheduledDispatchAt must be a BSON Date");
  assert.equal(schedDoc.scheduledBy, userA.user.userId, "scheduledBy must be recorded");
  assert.equal(schedDoc.gmbOptions?.locationIds?.[String(realAcc.insertedId)], "locations/9001", "gmbOptions must be bound via bindGmbLocations");

  // Make due and prove claimDuePost claims it cleanly
  await db.collection("posts").updateOne({ id: schedId }, { $set: { scheduledDispatchAt: new Date(Date.now() - 1000) } });
  const claimed = await claimDuePost(db.collection("posts"));
  assert.equal(claimed?.id, schedId, "claimDuePost must claim scheduled GMB post created from /gmb");
  assert.equal(claimed?.status, "Publishing");

  // Full end-to-end dispatch of a text-only /gmb scheduled post through POST /api/post (x-postflyr-job: schedule)
  const e2eSchedRes = await gmbPost({
    action: "create_post",
    mode: "schedule",
    locationIds: ["locations/9001"],
    post: {
      topicType: "STANDARD",
      summary: "End-to-end dispatched GMB post from /gmb"
    },
    scheduledAt: new Date(Date.now() + 3600_000).toISOString()
  });
  assert.equal(e2eSchedRes.status, 201);
  const e2eSchedId = (await e2eSchedRes.json()).records[0].id;
  await db.collection("posts").updateOne({ id: e2eSchedId }, { $set: { scheduledDispatchAt: new Date(Date.now() - 1000) } });
  const dispatchRes = await fetch(`${base}/api/post`, {
    method: "POST",
    headers: {
      "x-postflyr-job": "schedule",
      Authorization: `Bearer ${env.SCHEDULE_DISPATCH_SECRET}`
    }
  });
  assert.equal(dispatchRes.status, 200, `Scheduled GMB dispatch failed: ${dispatchRes.status}`);
  const dispatchData = await dispatchRes.json();
  assert.equal(dispatchData.claimed, true);
  assert.equal(dispatchData.status, "Published", `Expected Published status, got ${JSON.stringify(dispatchData)}`);
  const publishedRecord = await db.collection("posts").findOne({ id: e2eSchedId });
  assert.equal(publishedRecord?.status, "Published");
  const liveGmbPost = await db.collection("gmb_posts").findOne({
    organizationId: orgRealA,
    locationId: "locations/9001",
    summary: "End-to-end dispatched GMB post from /gmb"
  });
  assert.ok(liveGmbPost, "Dispatched scheduled GMB post must be persisted in gmb_posts");

  // 5. Disconnect preserves gmb_locations history while clearing OAuth tokens
  const discRes = await fetch(`${base}/api/gmb/accounts`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", origin: base, cookie: userA.cookieHeader },
    body: JSON.stringify({ dbId: String(realAcc.insertedId), revokeAtGoogle: false })
  });
  assert.equal(discRes.status, 200);
  const discData = await discRes.json();
  assert.equal(discData.historyPreserved, true);
  const afterDiscAcc = await db.collection("accounts").findOne({ _id: realAcc.insertedId });
  assert.equal(afterDiscAcc.connectionStatus, "disconnected");
  assert.equal(afterDiscAcc.accessToken, undefined);
  assert.equal(afterDiscAcc.refreshToken, undefined);
  const stillHasLoc = await db.collection("gmb_locations").findOne({ organizationId: orgRealA, locationId: "locations/9001" });
  assert.ok(stillHasLoc, "Disconnecting Google account must preserve location history");

  console.log("  ✔ Live HTTP RBAC, cross-tenant 403, AI approval gate, write approval gate, and history-preserving disconnect verified.");
  console.log("ALL PHASE 18 ISOLATED MONGODB + HTTP E2E TESTS PASSED!");
} finally {
  if (server && server.exitCode === null) {
    const exit = once(server, "exit");
    server.kill();
    await exit;
  }
  await client.close();
  await mongo.stop();
}
process.exit(0);
