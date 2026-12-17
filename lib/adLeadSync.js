import { encryptSecret, decryptSecret } from "./security/crypto";
import { adsCustomers, adsRequest, googleAdsToken } from "./googleAds.mjs";
import { graphList } from "./social/meta.mjs";
import { getAdAccounts } from "./db";

export function metaLeadSyncMessage(error) {
  if (error.message === "Connect Meta Ads first.") return error.message;
  if (error.message === "No accessible Meta Pages were returned.") return error.message;
  if (error.metaCode === 190) return "Meta authorization expired. Reconnect Meta Ads.";
  if ([10, 200, 294].includes(error.metaCode)) {
    return "Meta denied lead access. Check leads_retrieval, Page access and App Review.";
  }
  if (error.message?.includes("exceeds the supported limit")) return error.message;
  return "Meta lead sync failed. Check the Meta Ads connection and Page lead permissions.";
}

export async function syncGoogleLeads(db, organizationId, customer, token, manager) {
  const leads = db.collection("google_ads_leads");
  let pageToken;
  let imported = 0;
  do {
    const page = await adsRequest(`customers/${customer}/googleAds:search`, token, {
      query: "SELECT lead_form_submission_data.resource_name, lead_form_submission_data.campaign, lead_form_submission_data.submission_date_time, lead_form_submission_data.lead_form_submission_fields, lead_form_submission_data.custom_lead_form_submission_fields FROM lead_form_submission_data",
      ...(pageToken ? { pageToken } : {})
    }, manager);
    for (const { leadFormSubmissionData: lead } of page.results || []) {
      if (!lead?.resourceName?.startsWith(`customers/${customer}/leadFormSubmissionData/`)) continue;
      const result = await leads.updateOne({
        _id: `${organizationId}:${lead.resourceName}`, organizationId
      }, { $setOnInsert: {
        customerId: customer, campaign: lead.campaign || null, submittedAt: lead.submissionDateTime || null,
        payload: encryptSecret(JSON.stringify(lead)), importedAt: new Date()
      } }, { upsert: true });
      imported += result.upsertedCount;
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return imported;
}

export async function syncMetaLeads(db, organizationId, userId) {
  const accounts = await getAdAccounts(userId, organizationId);
  if (!accounts.some(account => account.accessToken)) throw new Error("Connect Meta Ads first.");
  const pages = new Map();
  for (const token of new Set(accounts.map(account => account.accessToken).filter(Boolean))) {
    const result = await graphList("me/accounts", token, { fields: "id,name,access_token", limit: 100 });
    if (result.after) throw new Error("Meta Page list exceeds the supported limit.");
    for (const page of result.items) {
      if (/^\d+$/.test(page.id) && page.access_token) pages.set(page.id, page);
    }
  }
  if (!pages.size) throw new Error("No accessible Meta Pages were returned.");
  let imported = 0;
  const leads = db.collection("meta_ads_leads");
  for (const [pageId, page] of pages) {
    const forms = await graphList(`${pageId}/leadgen_forms`, page.access_token, { fields: "id,name", limit: 100 });
    if (forms.after) throw new Error("Meta form list exceeds the supported limit.");
    for (const form of forms.items) {
      if (!/^\d+$/.test(form.id)) continue;
      const submissions = await graphList(`${form.id}/leads`, page.access_token, {
        fields: "id,created_time,field_data,ad_id,campaign_id,form_id", limit: 100
      });
      for (const lead of submissions.items) {
        if (!/^\d+$/.test(lead.id)) continue;
        const result = await leads.updateOne({ _id: `${organizationId}:${lead.id}`, organizationId }, {
          $setOnInsert: {
            pageId, formId: form.id, formName: form.name || "", campaign: lead.campaign_id || null,
            submittedAt: lead.created_time || null, payload: encryptSecret(JSON.stringify(lead)), importedAt: new Date()
          }
        }, { upsert: true });
        imported += result.upsertedCount;
      }
      if (submissions.after) throw new Error("Meta submission list exceeds the supported limit.");
    }
  }
  return imported;
}

export async function runLeadSync(db, job) {
  if (job.provider === "meta") return syncMetaLeads(db, job.organizationId, job.userId);
  if (job.provider !== "google" || !/^\d{10}$/.test(job.customer)) throw new Error("Invalid sync job.");
  const connection = await db.collection("google_ads_connections").findOne({
    organizationId: job.organizationId, userId: job.userId
  });
  if (!connection) throw new Error("Google Ads connection unavailable.");
  const token = await googleAdsToken({ grant_type: "refresh_token", refresh_token: decryptSecret(connection.refreshToken) });
  const customer = (await adsCustomers(token.access_token)).find(account => account.id === job.customer && !account.manager);
  if (!customer) throw new Error("Google Ads customer access unavailable.");
  return syncGoogleLeads(db, job.organizationId, customer.id, token.access_token, customer.loginCustomerId);
}
