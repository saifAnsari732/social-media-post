import test from "node:test";
import assert from "node:assert/strict";
import { metaLeadEvents, metaConnectedLeadPages, subscribeMetaLeadPage, ingestMetaLeadEvent, metaLeadFields } from "../lib/metaLeadWebhook.mjs";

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
      return { data: [{ id: "789", subscribed_fields: ["feed"] }] };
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
  assert.equal(writes, 0);
});
