import { syncSelectedPages } from "./metaLeadImport.mjs";
import { encryptSecret } from "./security/crypto";
import { adsRequest } from "./googleAds.mjs";
import { getGoogleAdsConnection } from "./googleAdsConnection";
import { discoverLeadConnections } from "./metaLeadWebhook.mjs";
import { getAdAccounts } from "./db";
import { importAdLeadToCrm } from "./adLeadCrm.mjs";

export function metaLeadSyncMessage(error) {
  if (error.message === "Connect Meta Ads first.") return error.message;
  if (error.message === "No accessible Meta Pages were returned.") return error.message;
  if (error.message === "Some Meta Pages could not be synced. Check Page access and retry.") return error.message;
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
  const seen = new Set();
  let imported = 0;
  do {
    const page = await adsRequest(`customers/${customer}/googleAds:search`, token, {
      query: "SELECT lead_form_submission_data.resource_name, lead_form_submission_data.campaign, lead_form_submission_data.submission_date_time, lead_form_submission_data.lead_form_submission_fields, lead_form_submission_data.custom_lead_form_submission_fields FROM lead_form_submission_data",
      ...(pageToken ? { pageToken } : {})
    }, manager);
    for (const { leadFormSubmissionData: lead } of page.results || []) {
      if (!lead?.resourceName?.startsWith(`customers/${customer}/leadFormSubmissionData/`)) continue;
      const rowId = `${organizationId}:${lead.resourceName}`;
      const result = await leads.updateOne({
        _id: rowId, organizationId
      }, { $setOnInsert: {
        customerId: customer, campaign: lead.campaign || null, submittedAt: lead.submissionDateTime || null,
        payload: encryptSecret(JSON.stringify(lead)), importedAt: new Date()
      } }, { upsert: true });
      await importAdLeadToCrm(db, { organizationId, source: "Google Ads", rowId, payload: lead,
        row: { campaign: lead.campaign || null } });
      imported += result.upsertedCount;
    }
    pageToken = page.nextPageToken;
    if (pageToken && (typeof pageToken !== "string" || seen.has(pageToken))) throw Error("Google Ads returned an invalid page token.");
    if (pageToken) seen.add(pageToken);
  } while (pageToken);
  return imported;
}

export async function syncMetaLeads(db, organizationId, userId) {
  const accounts = await getAdAccounts(userId, organizationId);
  if (!accounts.some(account => account.accessToken)) throw new Error("Connect Meta Ads first.");
  const { pages, failedConnections } = await discoverLeadConnections(accounts);
  if (!pages.size && !failedConnections) throw new Error("No accessible Meta Pages were returned.");
  const imported = await syncSelectedPages(db, organizationId, pages);
  if (failedConnections) throw Error("Some Meta Pages could not be synced. Check Page access and retry.");
  return imported;

}

export async function runLeadSync(db, job) {
  if (job.provider === "meta") return syncMetaLeads(db, job.organizationId, job.userId);
  if (job.provider !== "google" || !/^\d{10}$/.test(job.customer)) throw new Error("Invalid sync job.");
  const connection = await getGoogleAdsConnection(db, job);
  if (!connection) throw new Error("Google Ads connection unavailable.");
  const customer = connection.customers.find(account => account.id === job.customer && !account.manager);
  if (!customer) throw new Error("Google Ads customer access unavailable.");
  return syncGoogleLeads(db, job.organizationId, customer.id, connection.accessToken, customer.loginCustomerId);
}
