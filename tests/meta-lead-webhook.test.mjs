import test from "node:test";
import assert from "node:assert/strict";
import { discoverLeadConnections, metaLeadEvents, metaConnectedLeadPages, subscribeMetaLeadPage, ingestMetaLeadEvent, metaLeadFields } from "../lib/metaLeadWebhook.mjs";

test("expired or incomplete connections do not remove healthy Pages or attach unauthorized account IDs", async () => {
  const accounts = ["expired", "good", "incomplete", "good"].map((accessToken, i) => ({accessToken,accountId:"act_"+i}));
  const list = async (_,token) => {
    if (token === "expired") throw Error("expired");
    return {items:[{id:"342",access_token:"page"}],truncated:token === "incomplete"};
  };
  const { pages, failedConnections } = await discoverLeadConnections(accounts, list);
  assert.equal(failedConnections, 2);
  assert.deepEqual(pages.get("342").sourceAccountIds, ["act_1", "act_3"]);
  await assert.rejects(metaConnectedLeadPages(accounts.slice(0,1),list), /verify/);
});

test("deduplicates notifications within a delivery and bounds changes", () => {
  const change = { field: "leadgen", value: { leadgen_id: "456" } };
  assert.deepEqual(metaLeadEvents({ object: "page", entry: [
    { id: "123", changes: [change, change] }, { id: "123", changes: [change] }
  ] }), [{ pageId: "123", leadId: "456" }]);
  assert.throws(() => metaLeadEvents({ object: "page", entry: [
    { id: "123", changes: Array(101).fill(change) }
  ] }), /Too many webhook changes/);
});

test("extracts only matching Page lead notifications", () => {
  assert.deepEqual(metaLeadEvents({ object: "page", entry: [{ id: "123", changes: [
    { field: "leadgen", value: { page_id: "123", leadgen_id: "456" } },
    { field: "leadgen", value: { page_id: "999", leadgen_id: "457" } },
    { field: "feed", value: { leadgen_id: "458" } }
  ] }] }), [{ pageId: "123", leadId: "456" }]);
  assert.deepEqual(metaLeadEvents({ object: "instagram", entry: [] }), []);
});

test("subscription preserves existing fields and ingestion respects connected workspaces", async () => {
  const previous = process.env.ENCRYPTION_MASTER_KEY;
  process.env.ENCRYPTION_MASTER_KEY = "test-master-key";
  try {
    const pages = await metaConnectedLeadPages([{ accountId: "act_1", accessToken: "user-token" }],
      async () => ({ items: [{ id: "123", name: "Page", access_token: "page-token" }] }));
    let link, lead, sentFields, crm;
    let orgStatus = "Active";
    const db = { collection(name) {
      if (name === "meta_lead_preferences") return { findOne: async () => null };
      if (name === "organizations") return {
        findOne: async (filter) => (filter.organizationId === "org_1" && filter.status instanceof RegExp && filter.status.test(orgStatus)) ? { _id: "org_1" } : null
      };
      if (name === "meta_lead_page_links") return {
        updateOne: async (key, update) => { link = { ...link, ...key, ...update.$set }; },
        findOne: async () => link,
        find: filter => { assert.equal(filter.state, "subscribed"); return { toArray: async () => [link] }; }
      };
      if (name === "ad_accounts") return { find: filter => {
        assert.deepEqual(filter, { organizationId: "org_1", accountId: { $in: ["act_1"] } });
        return { toArray: async () => [{ accessToken: "user-token" }] };
      } };
      if (name === "meta_ads_leads") return { findOne: async () => lead, findOneAndUpdate: async (_, update) => lead ||= update.$setOnInsert };
      if (name === "crm_leads") return { updateOne: async (_, update) => { crm ||= update.$setOnInsert; } };
      throw new Error("Unexpected collection");
    } };
    await subscribeMetaLeadPage(db, "org_1", pages.get("123"), "789", async (_, token, options) => {
      assert.equal(token, "page-token");
      if (options.method === "POST") { sentFields = options.params.subscribed_fields; return { success: true }; }
      return { data: [{ id: "789", subscribed_fields: sentFields ? sentFields.split(",") : ["feed"] }] };
    });
    assert.equal(sentFields, "feed,leadgen");
    assert.equal(link.token, undefined);
    let calls = 0;
    const request = async (id, token) => {
      calls++;
      if (id === "123") {
        assert.equal(token, "user-token");
        return { id, access_token: "current-page-token" };
      }
      assert.equal(token, "current-page-token");
      return { id, field_data: [] };
    };
    await ingestMetaLeadEvent(db, { pageId: "123", leadId: "456" }, request);
    await ingestMetaLeadEvent(db, { pageId: "123", leadId: "456" }, request);
    assert.equal(calls, 2, "Duplicate delivery should use the stored lead");
    assert.ok(lead.payload);
    assert.equal(crm.id, "Meta:org_1:456");
    orgStatus = "Suspended";
    assert.equal(await ingestMetaLeadEvent(db, { pageId: "123", leadId: "999" }, request), 0, "Suspended organization must be skipped");
  } finally {
    if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = previous;
  }
});

test("paginated subscriptions preserve existing fields, ambiguous or failed requests do not create a link", async () => {
  const page = { id: "123", sourceAccountIds: ["act_1"], access_token: "test" };
  const first = { data: [], paging: { next: "not-followed", cursors: { after: "two" } } };
  const list = async (_, __, { params }) => params.after === "two"
    ? { data: [{ id: "789", subscribed_fields: ["messages", "feed"] }] } : first;
  assert.deepEqual(await metaLeadFields(page, "789", list), ["messages", "feed"]);
  await assert.rejects(metaLeadFields(page, "789", async () => first), /verified/);
  let writes = 0;
  const db = { collection: () => ({ updateOne: () => writes++ }) };
  await assert.rejects(subscribeMetaLeadPage(db, "org", page, "789", async (_, __, opts) =>
    opts.method === "POST" ? { success: false } : { data: [] }), /confirm/);
  await assert.rejects(subscribeMetaLeadPage(db, "org", page, "789", async (_, __, opts) =>
    opts.method === "POST" ? { success: true } : { data: [] }), /confirm all/);
  assert.equal(writes, 0);
});
