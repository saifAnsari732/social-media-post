import test from "node:test";
import assert from "node:assert/strict";
import { MongoClient, ObjectId } from "mongodb";

const base = process.env.TEST_BASE_URL, mongo = process.env.TEST_MONGO_URL;
test("secondary workspace isolates legacy accounts and shares scoped drafts", { skip: !base || !mongo }, async () => {
  const client = await MongoClient.connect(mongo);
  try {
    const db = client.db("postfly");
    const cookieOf = r => r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    async function signup(label) {
      const r = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: label, email: label + "-" + Date.now() + "@example.test", password: "739251" }) });
      assert.equal(r.status, 201);
      const cookie = cookieOf(r);
      const me = await (await fetch(base + "/api/auth/me", { headers: { cookie } })).json();
      return { cookie, userId: me.user.userId, org: me.organization.organizationId };
    }
    const a = await signup("ScopeA"), b = await signup("ScopeB");
    const headers = cookie => ({ cookie, origin: base, "Content-Type": "application/json" });
    const bridgeId = new ObjectId();
    await db.collection("accounts").insertMany([
      { _id: bridgeId, organizationId: a.org, userId: a.userId, platform: "facebook", providerAccountId: "page-a", source: "social_oauth" },
      { organizationId: b.org, userId: b.userId, platform: "facebook", providerAccountId: "page-a", source: "social_oauth" },
      { organizationId: a.org, userId: a.userId, platform: "instagram", providerAccountId: "ig-a", source: "social_oauth" }
    ]);
    await db.collection("social_accounts").insertMany([
      { tenant: a.org, platform: "facebook", id: "page-a", status: "connected" },
      { tenant: b.org, platform: "facebook", id: "page-a", status: "connected" },
      { tenant: a.org, platform: "instagram", id: "ig-a", status: "connected" }
    ]);
    const disconnect = await fetch(base + "/api/social/disconnect", { method: "POST", headers: headers(a.cookie),
      body: JSON.stringify({ platform: "instagram", account: "ig-a" }) });
    assert.equal(disconnect.status, 200);
    assert.equal(await db.collection("accounts").countDocuments({ organizationId: a.org, providerAccountId: "ig-a" }), 0);
    const removeBridge = await fetch(base + "/api/accounts", { method: "DELETE", headers: headers(a.cookie),
      body: JSON.stringify({ id: String(bridgeId) }) });
    assert.equal(removeBridge.status, 200);
    assert.equal(await db.collection("social_accounts").countDocuments({ tenant: a.org, id: "page-a" }), 0);
    assert.equal(await db.collection("social_accounts").countDocuments({ tenant: b.org, id: "page-a" }), 1);
    assert.equal(await db.collection("accounts").countDocuments({ organizationId: b.org, providerAccountId: "page-a" }), 1);
    await db.collection("social_accounts").deleteOne({ tenant: b.org, platform: "facebook", id: "page-a" });
    await db.collection("accounts").deleteOne({ organizationId: b.org, platform: "facebook", providerAccountId: "page-a" });
    await db.collection("media_assets").insertMany([
      { _id: "media-a", organizationId: a.org, fileId: "file-a", url: "https://example.test/a.png" },
      { _id: "media-b", organizationId: b.org, fileId: "file-b", url: "https://example.test/b.png" }
    ]);
    const media = await (await fetch(base + "/api/media", { headers: headers(a.cookie) })).json();
    assert.deepEqual(media.items.map(x => x.fileId), ["file-a"]);
    const foreignMedia = await fetch(base + "/api/media", { method: "DELETE", headers: headers(a.cookie), body: JSON.stringify({ fileId: "file-b" }) });
    assert.equal(foreignMedia.status, 404);
    const removeMedia = await fetch(base + "/api/media", { method: "DELETE", headers: headers(a.cookie), body: JSON.stringify({ fileId: "file-a" }) });
    assert.equal(removeMedia.status, 200);
    assert.deepEqual((await (await fetch(base + "/api/media", { headers: headers(a.cookie) })).json()).hiddenUrls, ["https://example.test/a.png"]);
    await db.collection("media_assets").insertMany(Array.from({ length: 201 }, (_, i) => ({
      _id: "page-test-" + i, organizationId: a.org, fileId: "page-test-" + i,
      url: "https://example.test/page/" + i, createdAt: new Date(1700000000000 + i)
    })));
    const firstPage = await (await fetch(base + "/api/media", { headers: headers(a.cookie) })).json();
    const secondPage = await (await fetch(base + "/api/media?offset=" + firstPage.nextOffset, { headers: headers(a.cookie) })).json();
    assert.equal(firstPage.items.length, 200);
    assert.equal(secondPage.items.length, 1);
    assert.equal(secondPage.nextOffset, null);
    assert.equal(new Set([...firstPage.items, ...secondPage.items].map(x => x.fileId)).size, 201);
    assert.equal((await fetch(base + "/api/media?offset=invalid", { headers: headers(a.cookie) })).status, 400);
    await db.collection("media_assets").deleteMany({ organizationId: a.org, fileId: /^page-test-/ });
    const createBody = { name: "Additional workspace", requestId: crypto.randomUUID() };
    async function createWorkspace() {
      const r = await fetch(base + "/api/workspace-team/create-workspace", { method: "POST", headers: headers(a.cookie), body: JSON.stringify(createBody) });
      assert.equal(r.status, 201);
      return (await r.json()).organizationId;
    }
    const extraOrg = await createWorkspace();
    assert.equal(await createWorkspace(), extraOrg);
    assert.equal(await db.collection("organization_memberships").countDocuments({ organizationId: extraOrg, userId: a.userId }), 1);
    const legacyId = new ObjectId(), bAccountId = new ObjectId();
    await db.collection("comments").insertMany([
      { id: "legacy-comment-a", userId: a.userId, text: "Private A" },
      { id: "comment-b", userId: b.userId, organizationId: b.org, text: "Shared B" }
    ]);
    await db.collection("conversations").insertMany([
      { externalId: "legacy-conv-a", userId: a.userId, platform: "facebook", messages: [] },
      { externalId: "conv-b", userId: b.userId, organizationId: b.org, platform: "facebook", metaThreadId: "thread-b", messages: [] }
    ]);
    await db.collection("accounts").insertMany([
      { _id: legacyId, userId: a.userId, platform: "facebook", providerAccountId: "legacy-a", name: "Legacy A" },
      { _id: bAccountId, userId: b.userId, organizationId: b.org, platform: "facebook", providerAccountId: "page-b", name: "Page B" }
    ]);
    const draft = await fetch(base + "/api/post", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ title: "B draft", publishMode: "draft", accountIds: [] }) });
    assert.equal(draft.status, 200);
    const postId = (await draft.json()).post.id;
    await db.collection("organization_memberships").insertOne({ organizationId: b.org, userId: a.userId,
      workspaceId: (await db.collection("workspaces").findOne({ organizationId: b.org })).workspaceId,
      membershipId: "test-secondary", role: "org_admin", status: "Active" });
    const switched = await fetch(base + "/api/workspace-team/switch", { method: "POST", headers: headers(a.cookie),
      body: JSON.stringify({ organizationId: b.org }) });
    assert.equal(switched.status, 200);
    const secondary = cookieOf(switched);
    const accounts = await (await fetch(base + "/api/accounts", { headers: headers(secondary) })).json();
    assert.deepEqual(accounts.accounts.map(x => x.name), ["Page B"]);
    const comments = await (await fetch(base + "/api/comments", { headers: headers(secondary) })).json();
    assert.deepEqual(comments.comments.map(x => x.id), ["comment-b"]);
    const inbox = await (await fetch(base + "/api/conversations", { headers: headers(secondary) })).json();
    assert.deepEqual(inbox.conversations.map(x => x.externalId), ["conv-b"]);
    const foreignUpdate = await fetch(base + "/api/conversations", { method: "PATCH", headers: headers(secondary),
      body: JSON.stringify({ externalId: "legacy-conv-a", notes: "must not change" }) });
    assert.equal(foreignUpdate.status, 404);
    const posts = await (await fetch(base + "/api/post?fresh=1", { headers: headers(secondary) })).json();
    assert.ok(posts.posts.some(p => p.id === postId));
    const edit = await fetch(base + "/api/post", { method: "PUT", headers: headers(secondary),
      body: JSON.stringify({ postId, action: "update_draft", status: "Draft", title: "Edited by teammate" }) });
    assert.equal(edit.status, 200, await edit.text());
    const stored = await db.collection("posts").findOne({ id: postId });
    assert.equal(stored.userId, b.userId);
    assert.equal(stored.title, "Edited by teammate");
    const rule = await fetch(base + "/api/rules", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ name: "B rule", status: "draft" }) });
    assert.equal(rule.status, 201);
    const ruleId = (await rule.json()).rule._id;
    const rules = await (await fetch(base + "/api/rules", { headers: headers(secondary) })).json();
    assert.ok(rules.rules.some(r => r._id === ruleId));
    const ruleEdit = await fetch(base + "/api/rules/" + ruleId, { method: "PUT", headers: headers(secondary),
      body: JSON.stringify({ name: "Shared rule" }) });
    assert.equal(ruleEdit.status, 200);
    assert.equal((await ruleEdit.json()).rule.userId, b.userId);
    const analytics = await fetch(base + "/api/analytics", { headers: headers(secondary) });
    assert.equal(analytics.status, 200);
    const foreign = await fetch(base + "/api/accounts", { method: "DELETE", headers: headers(secondary), body: JSON.stringify({ id: String(legacyId) }) });
    assert.equal(foreign.status, 404);
    assert.ok(await db.collection("accounts").findOne({ _id: legacyId }));
    const reverse = await fetch(base + "/api/post", { method: "PUT", headers: headers(secondary),
      body: JSON.stringify({ postId: "not-in-workspace", action: "update_draft", title: "x" }) });
    assert.equal(reverse.status, 404);
    // Entitlement follows the workspace owner, not the signed-in member.
    const users = db.collection("users");
    await users.updateOne({ userId: a.userId }, { $set: { trialStartDate: new Date(Date.now() - 6 * 86400000).toISOString() } });
    assert.equal((await fetch(base + "/api/post?fresh=1", { headers: headers(secondary) })).status, 200);
    await users.updateOne({ userId: b.userId }, { $set: { trialStartDate: new Date(Date.now() - 6 * 86400000).toISOString() } });
    assert.equal((await fetch(base + "/api/post?fresh=1", { headers: headers(secondary) })).status, 402);
    const billing = await fetch(base + "/api/billing/status", { headers: headers(secondary) });
    assert.equal(billing.status, 200);
    // A queued job must not bypass an expired workspace subscription.
    if (process.env.SCHEDULE_DISPATCH_SECRET) {
      const queued = await db.collection("posts").insertOne({ organizationId: b.org, userId: b.userId,
        scheduledBy: b.userId, status: "Scheduled", scheduledDispatchAt: new Date(Date.now() - 1000) });
      const dispatch = await fetch(base + "/api/post", { method: "POST", headers: {
        "x-postflyr-job": "schedule", authorization: "Bearer " + process.env.SCHEDULE_DISPATCH_SECRET } });
      assert.equal(dispatch.status, 200);
      assert.equal((await dispatch.json()).status, "Review required");
      assert.equal((await db.collection("posts").findOne({ _id: queued.insertedId })).status, "Review required");
    }
  } finally { await client.close(); }
});
