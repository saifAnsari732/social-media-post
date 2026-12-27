import clientPromise from "@/lib/mongodb";
import { encryptSecret, decryptSecret } from "@/lib/security/crypto";
import { googleLeadWebhookKey, validGoogleLeadKey, normalizeGoogleWebhookLead } from "@/lib/googleLeadWebhook.mjs";
import { importAdLeadToCrm } from "@/lib/adLeadCrm.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readLimited(req, limit = 65536) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error("too_large"); }
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function POST(req, { params }) {
  let key;
  try { key = googleLeadWebhookKey(params.organizationId, params.customer); }
  catch { return reply({ message: "Invalid webhook." }, 404); }
  let payload;
  try { payload = await readLimited(req); }
  catch (error) { return reply({ message: "Invalid payload." }, error.message === "too_large" ? 413 : 400); }
  if (!validGoogleLeadKey(payload?.google_key, key)) return reply({ message: "Invalid key." }, 403);
  const lead = normalizeGoogleWebhookLead(payload);
  if (!lead) return reply({ message: "Invalid lead." }, 400);
  // Google sends synthetic data during its setup test. Do not put it in the real lead list.
  try {
    const db = (await clientPromise).db("postfly");
    const { organizationId, customer } = params;
    if (!await db.collection("organizations").findOne({ organizationId, status: /^active$/i }, { projection: { _id: 1 } }))
      return reply({ message: "Workspace unavailable." }, 404);
    if (lead.test) return reply({ received: true, test: true });
    const leads = db.collection("google_ads_leads");
    // Older deliveries used an unqualified key. Reuse only a matching customer.
    const oldId = `${organizationId}:webhook:${lead.leadId}`;
    const legacy = await leads.findOne({ _id: oldId, organizationId, customerId: customer }, { projection: { _id: 1 } });
    const rowId = legacy ? oldId : `${organizationId}:webhook:${customer}:${lead.leadId}`;
    const row = await leads.findOneAndUpdate({
      _id: rowId, organizationId
    }, { $setOnInsert: {
      customerId: params.customer, campaign: lead.campaign, submittedAt: lead.submittedAt,
      payload: encryptSecret(JSON.stringify(lead.fields)), importedAt: new Date(), webhookLeadId: lead.leadId
    } }, { upsert: true, returnDocument: "after" });
    await importAdLeadToCrm(db, { organizationId: params.organizationId, source: "Google Ads", rowId,
      payload: JSON.parse(decryptSecret(row.payload)), row });
    return reply({ received: true });
  } catch { return reply({ message: "Lead storage unavailable." }, 503); }
}
