import test from "node:test";
import assert from "node:assert/strict";
import { googleLeadWebhookKey, googleLeadWebhookDelivery, validGoogleLeadKey, normalizeGoogleWebhookLead } from "../lib/googleLeadWebhook.mjs";

test("webhook keys are scoped and require configuration", () => {
  const env = { ENCRYPTION_MASTER_KEY: "test-master-key" };
  const key = googleLeadWebhookKey("org_123", "1234567890", env);
  assert.match(key, /^[a-f0-9]{32}$/);
  assert.notEqual(key, googleLeadWebhookKey("org_456", "1234567890", env));
  assert.notEqual(key, googleLeadWebhookKey("org_123", "0987654321", env));
  assert.equal(validGoogleLeadKey(key, key), true);
  assert.equal(validGoogleLeadKey(key + "x", key), false);
  assert.throws(() => googleLeadWebhookKey("../bad", "1234567890", env));
  assert.throws(() => googleLeadWebhookKey("org_123", "1234567890", {}));
});

test("delivery requires a secure origin and handles Google test leads", () => {
  const previous = process.env.ENCRYPTION_MASTER_KEY;
  process.env.ENCRYPTION_MASTER_KEY = "test-master-key";
  try {
    const delivery = googleLeadWebhookDelivery("org_123", "1234567890", "https://example.com");
    assert.equal(delivery.webhook.advertiserWebhookUrl, "https://example.com/api/google-lead-webhook/org_123/1234567890");
    assert.equal(delivery.webhook.payloadSchemaVersion, "3");
    assert.throws(() => googleLeadWebhookDelivery("org_123", "1234567890", "http://example.com"));
    assert.equal(normalizeGoogleWebhookLead({ lead_id: "abc", is_test: true,
      user_column_data: [{ column_id: "EMAIL", string_value: "a@example.com" }, { column_id: "unknown", string_value: "ignored" }] }).test, true);
    assert.deepEqual(normalizeGoogleWebhookLead({ lead_id: "abc", user_column_data: [
      { column_id: "EMAIL", string_value: "a@example.com" } ] }).fields, { EMAIL: "a@example.com" });
    assert.equal(normalizeGoogleWebhookLead({ lead_id: "../bad", user_column_data: [] }), null);
  } finally {
    if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = previous;
  }
});
