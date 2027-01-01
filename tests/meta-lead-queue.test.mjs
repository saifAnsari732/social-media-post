import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { enqueueMetaLeadBatch, runMetaLeadJob } from "../lib/metaLeadQueue.mjs";

test("durable lead queue deduplicates, recovers leases, retries and dead letters", async () => {
  const server = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
  const client = new MongoClient(server.getUri());
  try {
    await client.connect();
    const db = client.db("queue_test"), jobs = db.collection("meta_lead_jobs");
    await db.collection("meta_lead_page_links").insertOne({ organizationId: "org1", pageId: "123", state: "subscribed", updatedAt: new Date() });
    const payload = { object: "page", entry: [{ id: "123", changes: [
      { field: "leadgen", value: { leadgen_id: "456" } }
    ] }] };
    await Promise.all([enqueueMetaLeadBatch(db, payload), enqueueMetaLeadBatch(db, payload)]);
    assert.equal(await jobs.countDocuments(), 1);
    let calls = 0;
    await Promise.all([runMetaLeadJob(db, async () => { calls++; return 1; }), runMetaLeadJob(db, async () => { calls++; return 1; })]);
    assert.equal(calls, 1);
    assert.equal((await jobs.findOne({})).status, "completed");
    await jobs.updateOne({}, { $set: { status: "running", lease: "crashed", leaseUntil: new Date(0) } });
    await runMetaLeadJob(db, async () => { throw new Error("sensitive provider response"); });
    let row = await jobs.findOne({});
    assert.equal(row.status, "pending");
    assert.equal(row.attempts, 2);
    assert.ok(row.availableAt > new Date());
    assert.equal(row.lease, undefined);
    assert.ok(!row.error.includes("sensitive"));
    await jobs.updateOne({}, { $set: { attempts: 7, availableAt: new Date(0) } });
    await runMetaLeadJob(db, async () => { throw new Error("failed"); });
    assert.equal((await jobs.findOne({})).status, "dead");
    assert.equal(await runMetaLeadJob(db), false);
  } finally { await client.close(); await server.stop(); }
});
