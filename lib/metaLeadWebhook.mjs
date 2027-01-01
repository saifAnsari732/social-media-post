import { graph, discoverMetaPages } from "./social/meta.mjs";
import { encryptSecret, decryptSecret } from "./security/crypto.js";
import { importAdLeadToCrm } from "./adLeadCrm.mjs";

export function metaLeadEvents(payload) {
  if (payload?.object !== "page" || !Array.isArray(payload.entry)) return [];
  if (payload.entry.length > 100) throw new Error("Too many webhook entries.");
  const seen = new Set();
  return payload.entry.flatMap(entry => {
    const pageId = String(entry?.id || "");
    if (!/^\d+$/.test(pageId)) return [];
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    if (changes.length > 100) throw new Error("Too many webhook changes.");
    return changes.flatMap(change => {
      const value = change?.value, leadId = String(value?.leadgen_id || "");
      if (change?.field !== "leadgen" || !/^\d+$/.test(leadId) ||
          (value.page_id && String(value.page_id) !== pageId)) return [];
      const key = `${pageId}:${leadId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ pageId, leadId }];
    });
  });
}

export async function discoverLeadConnections(accounts, list = null) {
  const pages = new Map();
  let failedConnections = 0;
  for (const token of new Set(accounts.map(a => a.accessToken).filter(Boolean))) {
    let result;
    try {
      const fields = "id,name,access_token";
      result = list ? await list("me/accounts", token, { fields, limit: 100 })
        : await discoverMetaPages(token, { fields });
    } catch {
      failedConnections++;
      continue;
    }
    const items = result?.pages || result?.items;
    if (!Array.isArray(items) || result.after || result.truncated ||
        (!items.length && result.warnings?.some(w => w.startsWith("me/accounts:")))) {
      failedConnections++;
      continue;
    }
    const sourceAccountIds = accounts.filter(a => a.accessToken === token).map(a => a.accountId).filter(Boolean);
    for (const page of items) if (/^\d+$/.test(page.id) && page.access_token) {
      const prior = pages.get(page.id)?.sourceAccountIds || [];
      pages.set(page.id, { ...page, sourceAccountIds: [...new Set([...prior, ...sourceAccountIds])] });
    }
  }
  return { pages, failedConnections };
}

export async function metaConnectedLeadPages(accounts, list = null) {
  const { pages, failedConnections } = await discoverLeadConnections(accounts, list);
  if (!pages.size && failedConnections) throw new Error("Could not verify connected Meta Pages.");
  return pages;
}

export async function metaLeadFields(page, appId, request = graph) {
  if (!/^\d+$/.test(page?.id || "") || !page.access_token || !appId) throw new Error("Page or app not configured.");
  const seen = new Set();
  let after;
  for (let i = 0; i < 20; i++) {
    const current = await request(`${page.id}/subscribed_apps`, page.access_token,
      { params: { fields: "id,subscribed_fields", after } });
    if (!Array.isArray(current?.data)) break;
    const existing = current.data.find(app => String(app.id) === String(appId));
    if (existing) {
      if (!Array.isArray(existing.subscribed_fields)) break;
      return existing.subscribed_fields;
    }
    if (!current.paging?.next) return [];
    after = current.paging.cursors?.after;
    if (!after || seen.has(after)) break;
    seen.add(after);
  }
  throw new Error("Existing subscription fields could not be verified.");
}

export async function subscribeMetaLeadPage(db, organizationId, page, appId, request = graph) {
  if (!organizationId || !page?.sourceAccountIds?.length) throw new Error("Missing workspace connection.");
  const fields = await metaLeadFields(page, appId, request);
  if (!fields.includes("leadgen")) {
    const result = await request(`${page.id}/subscribed_apps`, page.access_token, {
      method: "POST", params: { subscribed_fields: [...new Set([...fields, "leadgen"])].join(",") }
    });
    if (result.success !== true) throw new Error("Meta did not confirm the subscription.");
    const confirmed = await metaLeadFields(page, appId, request);
    if (![...fields, "leadgen"].every(field => confirmed.includes(field))) {
      throw new Error("Meta did not confirm all Page fields. Refresh subscription status and retry.");
    }
  }
  // Only commit confirmed links. Never overwrite a working link on provider failure.
  await db.collection("meta_lead_page_links").updateOne({ _id: `${organizationId}:${page.id}` }, {
    $set: { organizationId, pageId: page.id, pageName: page.name || "", sourceAccountIds: page.sourceAccountIds,
      updatedAt: new Date(), state: "subscribed" },
    $unset: { token: "" }
  }, { upsert: true });
}

async function deliverLead(db, link, event, request) {
  const { organizationId } = link;
  if (!organizationId || !link.sourceAccountIds?.length) return false;
  const org = await db.collection("organizations").findOne({ organizationId, status: /^active$/i }, { projection: { _id: 1 } });
  if (!org) return false;
  const accounts = await db.collection("ad_accounts").find({ organizationId,
    accountId: { $in: link.sourceAccountIds } }, { projection: { accessToken: 1 } }).toArray();
  if (!accounts.length) return false;
  const rowId = `${organizationId}:${event.leadId}`;
  const leads = db.collection("meta_ads_leads");
  let row = await leads.findOne({ _id: rowId, organizationId });
  const policy = await db.collection("meta_lead_preferences").findOne({ organizationId, pageId: event.pageId });
  if (!row) {
    // A Page token cached at subscription time may outlive the user's access.
    let lead;
    for (const encrypted of new Set(accounts.map(a => a.accessToken).filter(Boolean))) {
      try {
        const token = decryptSecret(encrypted);
        if (!token) continue;
        const page = await request(event.pageId, token, { params: { fields: "id,access_token" } });
        if (String(page.id) !== event.pageId || !page.access_token) continue;
        const result = await request(event.leadId, page.access_token, {
          params: { fields: "id,created_time,field_data,ad_id,adset_id,campaign_id,form_id" }
        });
        if (String(result.id) !== event.leadId || !Array.isArray(result.field_data)) continue;
        lead = result;
        break;
      } catch { /* Try another authorized connection for this Page. */ }
    }
    if (!lead) throw new Error("Page lead could not be retrieved.");
    const current = await db.collection("meta_lead_preferences").findOne({ organizationId, pageId: event.pageId });
    if (current?.revision !== policy?.revision) throw new Error("Form selection changed. Retry delivery.");
    if (policy && !policy.forms.includes(String(lead.form_id))) return false;
    // Recheck after remote calls so a local disconnect cancels in-flight delivery.
    const active = await db.collection("meta_lead_page_links").findOne({
      _id: link._id, organizationId, state: "subscribed", updatedAt: link.updatedAt
    });
    if (!active) return false;
    row = await leads.findOneAndUpdate({ _id: rowId, organizationId }, {
      $setOnInsert: { pageId: event.pageId, formId: lead.form_id || null, campaign: lead.campaign_id || null,
        submittedAt: lead.created_time || null, payload: encryptSecret(JSON.stringify(lead)), importedAt: new Date() }
    }, { upsert: true, returnDocument: "after" });
  }
  if (row.pageId !== event.pageId) throw new Error("Page mismatch.");
  if (policy && !policy.forms.includes(String(row.formId))) return false;
  // Resume a partial write from the canonical encrypted row, even on redelivery.
  await importAdLeadToCrm(db, { organizationId, source: "Meta", rowId,
    payload: JSON.parse(decryptSecret(row.payload)), row: { ...row, mapping: policy?.mapping } });
  return true;
}

export async function ingestMetaLeadEvent(db, event, request = graph) {
  const filter = { pageId: event.pageId, state: "subscribed" };
  if (event.organizationId) {
    filter.organizationId = event.organizationId;
    filter.updatedAt = event.linkUpdatedAt;
  }
  const links = await db.collection("meta_lead_page_links").find(filter).toArray();
  let processed = 0, failed = false;
  for (const link of links) {
    try { if (await deliverLead(db, link, event, request)) processed++; }
    catch { failed = true; }
  }
  if (failed) throw new Error("One or more lead imports need redelivery.");
  return processed;
}

export async function ingestMetaLeadBatch(db, data, request = graph) {
  let failed = false;
  for (const event of metaLeadEvents(data)) {
    try { await ingestMetaLeadEvent(db, event, request); } catch { failed = true; }
  }
  if (failed) throw new Error("Lead batch needs redelivery.");
}
