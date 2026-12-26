import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { encryptSecret, decryptSecret } from "@/lib/security/crypto";
import { syncMetaLeads, metaLeadSyncMessage } from "@/lib/adLeadSync";

export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  try {
    const params = new URL(req.url).searchParams;
    const offset = Number(params.get("offset") || 0);
    const source = params.get("source") || "";
    const status = params.get("status") || "";
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000 ||
        !["", "Meta", "Google Ads"].includes(source) ||
        !["", "New", "Contacted", "Qualified", "Won", "Lost"].includes(status)) {
      return json({ error: "Invalid lead filters." }, 400);
    }
    const filter = { organizationId: auth.organizationId };
    if (status === "New") filter.$or = [{ status: "New" }, { status: { $exists: false } }];
    else if (status) filter.status = status;
    const db = (await clientPromise).db("postfly");
    const read = name => db.collection(name).find(filter).sort({ importedAt: -1, _id: -1 }).limit(offset + 101).toArray();
    const [meta, google] = await Promise.all([
      source === "Google Ads" ? [] : read("meta_ads_leads"),
      source === "Meta" ? [] : read("google_ads_leads")
    ]);
    const results = [
      ...meta.map(lead => ({ ...lead, source: "Meta" })),
      ...google.map(lead => ({ ...lead, source: "Google Ads" }))
    ].sort((a, b) => new Date(b.importedAt) - new Date(a.importedAt) || String(b._id).localeCompare(String(a._id)));
    const items = results.slice(offset, offset + 100)
      .map(({ _id, source, payload, campaign, submittedAt, importedAt, customerId, pageId, status, notes }) => ({
        id: _id, source, campaign, submittedAt, importedAt, accountId: customerId || pageId,
        status: status || "New", notes: notes ? decryptSecret(notes) : "",
        details: JSON.parse(decryptSecret(payload))
      }));
    return json({ items, nextOffset: results.length > offset + 100 ? offset + 100 : null });
  } catch {
    return json({ error: "Could not load lead submissions." }, 502);
  }
}

export async function PATCH(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  const origin = req.headers.get("origin");
  const publicOrigin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!origin || origin !== new URL(publicOrigin).origin) return json({ error: "Invalid request origin." }, 403);
  const input = await req.json().catch(() => null);
  if (!input || !["Meta", "Google Ads"].includes(input.source) ||
      typeof input.id !== "string" || !input.id.startsWith(`${auth.organizationId}:`) ||
      !["New", "Contacted", "Qualified", "Won", "Lost"].includes(input.status) ||
      typeof input.notes !== "string" || input.notes.length > 4000) {
    return json({ error: "Invalid lead update." }, 400);
  }
  try {
    const db = (await clientPromise).db("postfly");
    const collection = db.collection(input.source === "Meta" ? "meta_ads_leads" : "google_ads_leads");
    const result = await collection.updateOne({ _id: input.id, organizationId: auth.organizationId }, {
      $set: { status: input.status, notes: encryptSecret(input.notes), updatedAt: new Date(), updatedBy: auth.userId }
    });
    if (!result.matchedCount) return json({ error: "Lead not found." }, 404);
    return json({ success: true });
  } catch {
    return json({ error: "Could not update lead." }, 502);
  }
}

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  const origin = req.headers.get("origin");
  const publicOrigin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!origin || origin !== new URL(publicOrigin).origin) return json({ error: "Invalid request origin." }, 403);
  try {
    const db = (await clientPromise).db("postfly");
    const imported = await syncMetaLeads(db, auth.organizationId, auth.userId);
    return json({ imported });
  } catch (error) {
    const msg = metaLeadSyncMessage(error);
    const status =
      error?.message === "Connect Meta Ads first." || error?.message === "No accessible Meta Pages were returned."
        ? 409
        : 502;
    return json({ error: msg }, status);
  }
}
