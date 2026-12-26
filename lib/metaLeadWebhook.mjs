import { graph, graphList } from "./social/meta.mjs";
import { encryptSecret, decryptSecret } from "./security/crypto.js";
import { importAdLeadToCrm } from "./adLeadCrm.mjs";

export function metaLeadEvents(payload) {
  if (payload?.object !== "page" || !Array.isArray(payload.entry)) return [];
  if (payload.entry.length > 100) throw new Error("Too many webhook entries.");
  return payload.entry.flatMap(entry => {
    const pageId = String(entry?.id || "");
    if (!/^\d+$/.test(pageId)) return [];
    return (Array.isArray(entry.changes) ? entry.changes : []).flatMap(change => {
      const value = change?.value, leadId = String(value?.leadgen_id || "");
      if (change?.field !== "leadgen" || !/^\d+$/.test(leadId) ||
          (value.page_id && String(value.page_id) !== pageId)) return [];
      return [{ pageId, leadId }];
    });
  });
}

export async function metaConnectedLeadPages(accounts, list = graphList) {
  const pages = new Map();
  for (const token of new Set(accounts.map(a => a.accessToken).filter(Boolean))) {
    const result = await list("me/accounts", token, { fields: "id,name,access_token", limit: 100 });
    if (result.after) throw new Error("Page list exceeds the supported limit.");
    const sourceAccountIds = accounts.filter(a => a.accessToken === token).map(a => a.accountId).filter(Boolean);
    for (const page of result.items) if (/^\d+$/.test(page.id) && page.access_token) {
      const prior = pages.get(page.id)?.sourceAccountIds || [];
      pages.set(page.id, { ...page, sourceAccountIds: [...new Set([...prior, ...sourceAccountIds])] });
    }
  }
  return pages;
}

export async function subscribeMetaLeadPage(db, organizationId, page, appId, request = graph) {
  if (!/^\d+$/.test(page?.id || "") || !page.access_token || !appId) throw new Error("Page or app not configured.");
  const current = await request(`${page.id}/subscribed_apps`, page.access_token, { params: { fields: "id,subscribed_fields" } });
  const existing = (current.data || []).find(app => String(app.id) === String(appId));
  if (existing && !Array.isArray(existing.subscribed_fields)) throw new Error("Existing subscription fields could not be verified.");
  const fields = [...new Set([...(Array.isArray(existing?.subscribed_fields) ? existing.subscribed_fields : []), "leadgen"])];
  const links = db.collection("meta_lead_page_links");
  await links.updateOne({ _id: `${organizationId}:${page.id}` }, {
    $set: { organizationId, pageId: page.id, pageName: page.name || "", sourceAccountIds: page.sourceAccountIds || [],
      token: encryptSecret(page.access_token), updatedAt: new Date(), state: "pending" }
  }, { upsert: true });
  const result = await request(`${page.id}/subscribed_apps`, page.access_token, {
    method: "POST", params: { subscribed_fields: fields.join(",") }
  });
  if (result.success !== true) throw new Error("Meta did not confirm the subscription.");
  await links.updateOne({ _id: `${organizationId}:${page.id}` }, { $set: { state: "subscribed" } });
}

export async function ingestMetaLeadEvent(db, event, request = graph) {
  const links = await db.collection("meta_lead_page_links").find({ pageId: event.pageId }).toArray();
  for (const link of links) {
    const connection = await db.collection("ad_accounts").findOne({ organizationId: link.organizationId,
      accountId: { $in: link.sourceAccountIds || [] } });
    if (!connection) continue;
    const lead = await request(event.leadId, decryptSecret(link.token), {
      params: { fields: "id,created_time,field_data,ad_id,campaign_id,form_id" }
    });
    if (String(lead.id) !== event.leadId) throw new Error("Meta returned an unexpected lead.");
    await db.collection("meta_ads_leads").updateOne({ _id: `${link.organizationId}:${event.leadId}`, organizationId: link.organizationId }, {
      $setOnInsert: { pageId: event.pageId, formId: lead.form_id || null, campaign: lead.campaign_id || null,
        submittedAt: lead.created_time || null, payload: encryptSecret(JSON.stringify(lead)), importedAt: new Date() }
    }, { upsert: true });
    await importAdLeadToCrm(db, { organizationId: link.organizationId, source: "Meta",
      rowId: `${link.organizationId}:${event.leadId}`, payload: lead, row: { campaign: lead.campaign_id || null } });
  }
  return links.length;
}
