import test from "node:test";
import assert from "node:assert/strict";
import { isMetaInboxConversation } from "../lib/metaInbox.mjs";

test("API inbox includes verified Meta DM ids and excludes coexistence or unlabeled rows", () => {
  assert.equal(isMetaInboxConversation({ platform: "facebook", externalId: "fb_dm_123" }), true);
  assert.equal(isMetaInboxConversation({ platform: "instagram", externalId: "meta_dm_instagram_123" }), true);
  assert.equal(isMetaInboxConversation({ platform: "instagram", syncedFromMeta: true }), true);
  assert.equal(isMetaInboxConversation({ platform: "facebook", externalId: "wa_123", coexistence: true }), false);
  assert.equal(isMetaInboxConversation({ platform: "facebook", externalId: "wa_123", source: "whatsapp_coexistence" }), false);
  assert.equal(isMetaInboxConversation({ platform: "facebook", externalId: "unknown_123" }), false);
  assert.equal(isMetaInboxConversation({ platform: "whatsapp", externalId: "fb_dm_123" }), false);
});
