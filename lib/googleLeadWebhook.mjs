import { createHmac, timingSafeEqual } from "node:crypto";

// Derive a separate key for each workspace and customer. Never expose the master key.
export function googleLeadWebhookKey(organizationId, customer, env = process.env) {
  const master = env.ENCRYPTION_MASTER_KEY || env.TOKEN_ENCRYPTION_KEY;
  if (!master || !/^[a-zA-Z0-9_-]{1,100}$/.test(organizationId || "") || !/^\d{10}$/.test(customer || "")) {
    throw new Error("Google lead webhook is not configured.");
  }
  return createHmac("sha256", master).update(`google-lead-webhook:v1:${organizationId}:${customer}`).digest("hex").slice(0, 32);
}

export function validGoogleLeadKey(supplied, expected) {
  if (typeof supplied !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(supplied), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function googleLeadWebhookDelivery(organizationId, customer, origin) {
  const base = new URL(origin);
  if (base.protocol !== "https:" || base.username || base.password) throw new Error("A secure public app URL is required.");
  return { webhook: {
    advertiserWebhookUrl: new URL(`/api/google-lead-webhook/${organizationId}/${customer}`, base.origin).href,
    googleSecret: googleLeadWebhookKey(organizationId, customer), payloadSchemaVersion: "3"
  } };
}

export function normalizeGoogleWebhookLead(payload) {
  if (!payload || typeof payload !== "object" || typeof payload.lead_id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,200}$/.test(payload.lead_id) || !Array.isArray(payload.user_column_data)) return null;
  const fields = Object.fromEntries(payload.user_column_data.slice(0, 100)
    .filter(f => typeof f?.column_id === "string" && /^[A-Z0-9_]{1,100}$/.test(f.column_id) && typeof f.string_value === "string")
    .map(f => [f.column_id, f.string_value.slice(0, 4000)]));
  return { leadId: payload.lead_id, campaign: /^\d+$/.test(String(payload.campaign_id || "")) ? String(payload.campaign_id) : null,
    submittedAt: typeof payload.lead_submit_time === "string" && !Number.isNaN(Date.parse(payload.lead_submit_time)) ? payload.lead_submit_time : null,
    fields, test: payload.is_test === true };
}
