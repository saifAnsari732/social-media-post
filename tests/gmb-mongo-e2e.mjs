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
  syncGmbAccount
} = await import("../lib/gmbSync.mjs");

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

  // Verify workspace notification created for sensitive low-star review
  const notifs = await db.collection("workspace_notifications").find({ organizationId: orgA, type: "gmb_review_flagged" }).toArray();
  assert.equal(notifs.length, 1);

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
  console.log("  ✔ Cross-tenant isolation and idempotency duplicate-submission protection verified.");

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
  console.log("  ✔ Background sync job dedup, lease execution, dead-lettering, and recovery verified.");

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
    FIREBASE_PROJECT_ID: "",
    FIREBASE_WEB_API_KEY: "",
    GEMINI_API_KEY: ""
  };

  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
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
