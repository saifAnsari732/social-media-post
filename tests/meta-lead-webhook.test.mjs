import test from "node:test";
import assert from "node:assert/strict";
import { metaLeadEvents, metaConnectedLeadPages, subscribeMetaLeadPage, ingestMetaLeadEvent } from "../lib/metaLeadWebhook.mjs";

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
    const db = { collection(name) {
      if (name === "meta_lead_page_links") return {
        updateOne: async (_, update) => { link = { ...link, ...update.$set }; },
        find: () => ({ toArray: async () => [link] })
      };
      if (name === "ad_accounts") return { findOne: async () => ({ accountId: "act_1" }) };
      if (name === "meta_ads_leads") return { updateOne: async (_, update) => { lead ||= update.$setOnInsert; } };
      if (name === "crm_leads") return { updateOne: async (_, update) => { crm ||= update.$setOnInsert; } };
      throw new Error("Unexpected collection");
    } };
    await subscribeMetaLeadPage(db, "org_1", pages.get("123"), "789", async (_, token, options) => {
      assert.equal(token, "page-token");
      if (options.method === "POST") { sentFields = options.params.subscribed_fields; return { success: true }; }
      return { data: [{ id: "789", subscribed_fields: ["feed"] }] };
    });
    assert.equal(sentFields, "feed,leadgen");
    assert.notEqual(link.token, "page-token");
    const request = async (id, token) => { assert.equal(token, "page-token"); return { id, field_data: [] }; };
    await ingestMetaLeadEvent(db, { pageId: "123", leadId: "456" }, request);
    await ingestMetaLeadEvent(db, { pageId: "123", leadId: "456" }, request);
    assert.ok(lead.payload);
    assert.equal(crm.id, "Meta:org_1:456");
  } finally {
    if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = previous;
  }
});
