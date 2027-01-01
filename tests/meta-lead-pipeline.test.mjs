import { syncSelectedPages } from "../lib/metaLeadImport.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { enqueueMetaLeadBatch, runMetaLeadJob } from "../lib/metaLeadQueue.mjs";
import { ingestMetaLeadEvent } from "../lib/metaLeadWebhook.mjs";
import { encryptSecret, decryptSecret } from "../lib/security/crypto.js";

test("queued lead reaches encrypted CRM once and remains bound to its original workspace subscription", async () => {
  const previous = process.env.ENCRYPTION_MASTER_KEY;
  process.env.ENCRYPTION_MASTER_KEY = "isolated-pipeline-test-key";
  const server = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
  const client = new MongoClient(server.getUri());
  try {
    await client.connect();
    const db = client.db("pipeline");
    await db.collection("crm_leads").createIndex({ organizationId: 1, id: 1 }, { unique: true });
    await db.collection("meta_lead_preferences").insertOne({organizationId:"sync",pageId:"123",forms:["77"],revision:"r",mapping:{email:"contact"}});
    const pages = new Map([["123",{access_token:"fixture"}]]);
    let fail=true, starts=0;
    const fetchBatch=async(path,token,{params})=>{
      if(path==="123/leadgen_forms") return {data:[{id:"77"},{id:"78"}]};
      assert.equal(path,"77/leads");
      if(params.after && fail) throw Error("interrupted");
      if(!params.after) starts++;
      return {data:[{id:params.after?"802":"801",field_data:[{name:"contact",values:["A@example.invalid"]}]}],
        paging:params.after?null:{next:true,cursors:{after:"resume"}}};
    };
    await assert.rejects(syncSelectedPages(db,"sync",pages,fetchBatch),/interrupted/);
    fail=false;
    assert.equal(await syncSelectedPages(db,"sync",pages,fetchBatch),1);
    assert.equal(starts,1);
    assert.equal(await syncSelectedPages(db,"sync",pages,fetchBatch),0);
    const mixed = new Map([["222",{}],["333",{}],["444",{}]]);
    await db.collection("meta_lead_preferences").insertOne({organizationId:"sync",pageId:"333",forms:[]});
    const visited = [];
    await assert.rejects(syncSelectedPages(db,"sync",mixed,async path => {
      visited.push(path);
      if (path.startsWith("222/")) throw new Error("access denied");
      return {data:[]};
    }), /access denied/);
    assert.deepEqual(visited, ["222/leadgen_forms","444/leadgen_forms"]);
    const synced=await db.collection("crm_leads").find({organizationId:"sync"}).toArray();
    assert.equal(synced.length,2);
    assert.equal(JSON.parse(decryptSecret(synced[0].details)).email,"a@example.invalid");
    await db.collection("crm_leads").deleteMany({organizationId:"sync"});
    const connect = async org => {
      await db.collection("organizations").insertOne({ organizationId: org, status: "Active" });
      await db.collection("ad_accounts").insertOne({ organizationId: org, accountId: "act_1", accessToken: encryptSecret("user-token") });
      await db.collection("meta_lead_page_links").insertOne({ _id: `${org}:123`, organizationId: org,
        pageId: "123", sourceAccountIds: ["act_1"], state: "subscribed", updatedAt: new Date() });
    };
    await connect("original");
    const payload = id => ({ object: "page", entry: [{ id: "123", changes: [{ field: "leadgen", value: { leadgen_id: id } }] }] });
    await enqueueMetaLeadBatch(db, payload("456"));
    await connect("later");
    let requests = 0;
    const request = async (id, token) => {
      requests++;
      if (id === "123") {
        assert.equal(token, "user-token");
        return { id, access_token: "page-token" };
      }
      assert.equal(token, "page-token");
      return { id, form_id: "77", campaign_id: "88", adset_id: "99", ad_id: "100",
        field_data: [{ name: "email", values: ["fixture@example.invalid"] }, { name: "interests", values: ["A", "B"] }] };
    };
    const deliver = (database, event) => ingestMetaLeadEvent(database, event, request);
    await runMetaLeadJob(db, deliver);
    assert.equal(await db.collection("crm_leads").countDocuments(), 1);
    const row = await db.collection("crm_leads").findOne({ organizationId: "original" });
    assert.ok(!row.details.includes("fixture@example.invalid"));
    const details = JSON.parse(decryptSecret(row.details));
    assert.deepEqual(details.customFields.interests, ["A", "B"]);
    assert.equal(details.attribution.adSetId, "99");
    assert.equal(row.pendingAutomation.length, 1);
    // Retry after a worker crash following the CRM write must remain idempotent.
    await db.collection("meta_lead_jobs").updateOne({}, { $set: { status: "pending", availableAt: new Date(0) } });
    await runMetaLeadJob(db, deliver);
    assert.equal(requests, 2);
    assert.equal(await db.collection("crm_leads").countDocuments(), 1);
    await enqueueMetaLeadBatch(db, payload("457"));
    await db.collection("meta_lead_page_links").updateMany({}, { $set: { state: "disconnected" } });
    while (await runMetaLeadJob(db, deliver)) {}
    assert.equal(requests, 2, "Disconnected subscriptions must not call Meta");
    assert.equal(await db.collection("crm_leads").countDocuments(), 1);
  } finally {
    await client.close(); await server.stop();
    if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = previous;
  }
});
