import { createHmac } from "node:crypto";
import { encryptSecret } from "./security/crypto.js";
import { leadEvent } from "./leadAutomation.mjs";

export function adLeadDetails(payload, row = {}) {
  const fields = Object.fromEntries((Array.isArray(payload?.field_data) ? payload.field_data : [])
    .map(f => [String(f.name || "").toLowerCase(), f.values?.[0]]));
  for (const f of Array.isArray(payload?.leadFormSubmissionFields) ? payload.leadFormSubmissionFields : [])
    fields[String(f.fieldType || f.inputType || "").toLowerCase()] = f.fieldValue || f.value;
  // Google webhook payloads use uppercase column IDs.
  for (const [key, value] of Object.entries(payload || {}))
    if (typeof value === "string") fields[key.toLowerCase()] = value;
  const email = String(fields.email || fields.email_address || "").trim().toLowerCase();
  return { name: String(fields.full_name || fields.name || [fields.first_name, fields.last_name].filter(Boolean).join(" ") || "Lead"),
    email, phone: String(fields.phone_number || fields.phone || ""), form: row.formName || "", campaign: row.campaign || null };
}

export async function importAdLeadToCrm(db, { organizationId, source, rowId, payload, row = {}, actor = "system:webhook" }) {
  const master = process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY;
  if (!master || !organizationId || !rowId || !["Meta", "Google Ads"].includes(source)) throw new Error("Invalid lead import configuration.");
  const details = adLeadDetails(payload, row);
  const emailHash = details.email ? createHmac("sha256", master).update(details.email).digest("hex") : null;
  const now = new Date(), id = `${source}:${rowId}`;
  return db.collection("crm_leads").updateOne({ organizationId, id }, { $setOnInsert: {
    organizationId, id, source, status: "New", assignee: null, followUpAt: null,
    createdAt: row.importedAt ? new Date(row.importedAt) : now, updatedAt: now,
    details: encryptSecret(JSON.stringify(details)), emailHash,
    pendingAutomation: [leadEvent("created", "New", actor)], activity: [{ type: "imported", by: actor, at: now }]
  } }, { upsert: true });
}
