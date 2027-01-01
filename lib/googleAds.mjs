import { randomUUID } from "node:crypto";

const endpoint = "https://googleads.googleapis.com/v26";
export const googleAdsScope = "https://www.googleapis.com/auth/adwords";

export async function adsCustomers(token, fetcher = fetch) {
  const accessible = await adsRequest("customers:listAccessibleCustomers", token, null, null, fetcher);
  const roots = (accessible.resourceNames || []).flatMap(name =>
    /^customers\/\d{10}$/.test(name) ? [name.slice(10)] : []);
  const customers = new Map();
  const inaccessible = [];
  for (const root of roots) {
    let details;
    try {
      details = await adsRequest(`customers/${root}/googleAds:search`, token, {
        query:"SELECT customer.id, customer.descriptive_name, customer.manager FROM customer"
      }, null, fetcher);
    } catch (err) {
      if (["project_not_approved", "developer_token_rejected", "reconnect_required", "rate_limited"].includes(err?.code)) {
        throw err;
      }
      inaccessible.push({ id: root, reason: err?.message || "Customer is not accessible or not enabled." });
      continue;
    }
    const customer = details.results?.[0]?.customer;
    if (!customer) {
      inaccessible.push({ id: root, reason: "Google Ads did not return customer details." });
      continue;
    }
    customers.set(root, {id:root,name:customer.descriptiveName,manager:customer.manager === true});
    if (!customer.manager) continue;
    let pageToken;
    try {
      do {
        const page = await adsRequest(`customers/${root}/googleAds:search`, token, {
          query: "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager FROM customer_client WHERE customer_client.status = 'ENABLED'",
          ...(pageToken ? { pageToken } : {})
        }, root, fetcher);
        for (const { customerClient } of page.results || []) {
          const id = String(customerClient?.id);
          if (!/^\d{10}$/.test(id)) continue;
          const existing = customers.get(id);
          customers.set(id, {
            id,
            name: customerClient.descriptiveName || existing?.name,
            manager: customerClient.manager === true,
            loginCustomerId: existing ? existing.loginCustomerId : root
          });
        }
        pageToken = page.nextPageToken;
      } while (pageToken);
    } catch (err) {
      if (["project_not_approved", "developer_token_rejected", "reconnect_required", "rate_limited"].includes(err?.code)) throw err;
      inaccessible.push({ id: root, reason: err?.message || "Could not list child accounts for this manager." });
    }
  }
  const result = [...customers.values()];
  result.inaccessibleCustomers = inaccessible;
  return result;
}

export async function adsRequest(path, token, body, manager, fetcher = fetch) {
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!/^(customers:listAccessibleCustomers|customers\/\d{10}\/googleAds:(search|mutate))$/.test(path) ||
      (manager && !/^\d{10}$/.test(manager))) throw new Error("Invalid Google Ads account.");
  const response = await fetcher(`${endpoint}/${path}`, {
    method:body ? "POST" : "GET", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
    headers:{ Authorization:`Bearer ${token}`,...(developerToken ? {"developer-token":developerToken} : {}),
      ...(manager ? {"login-customer-id":manager} : {}), ...(body ? {"Content-Type":"application/json"} : {}) },
    ...(body ? {body:JSON.stringify(body)} : {})
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const reasons = (Array.isArray(payload.error?.details) ? payload.error.details : [])
      .flatMap(detail => Array.isArray(detail?.errors) ? detail.errors : [])
      .flatMap(error => Object.values(error?.errorCode || {}));
    if (response.status === 401 || reasons.includes("OAUTH_TOKEN_INVALID") || reasons.includes("OAUTH_TOKEN_EXPIRED") || reasons.includes("OAUTH_TOKEN_REVOKED")) {
      throw Object.assign(new Error("Google Ads authorization expired or was revoked. Reconnect your Google Ads account."), { code: "reconnect_required", status: 401 });
    }
    if (reasons.includes("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION")) {
      throw Object.assign(new Error("Google Ads does not allow this OAuth client's Cloud project to access production accounts. Check its Google Ads API access level."), { code: "project_not_approved", status: 403 });
    }
    if (reasons.some(r => /^DEVELOPER_TOKEN_/i.test(String(r)))) {
      throw Object.assign(new Error("Google Ads rejected the developer token. Verify your Google Ads API access level or developer token."), { code: "developer_token_rejected", status: 403 });
    }
    if (reasons.includes("USER_PERMISSION_DENIED") || reasons.includes("CUSTOMER_NOT_ENABLED")) {
      throw Object.assign(new Error("Google Ads denied access to this customer. Confirm that the signed-in Google user can access the client account and its manager."), { code: "permission_denied", status: 403 });
    }
    if (response.status === 429 || reasons.includes("RESOURCE_EXHAUSTED")) {
      throw Object.assign(new Error("Google Ads rate limit reached. Check the project's quota and retry later."), { code: "rate_limited", status: 429 });
    }
    throw Object.assign(new Error(`Google Ads rejected the request (HTTP ${response.status}). Check Cloud project access, OAuth consent and customer permissions.`), { code: "api_error", status: response.status });
  }
  return response.json();
}

export function pausedSearchCampaign(customer, name, dailyBudget, creative) {
  const budget = Number(dailyBudget);
  const amountMicros = Math.round(budget * 1000000);
  if (!/^\d{10}$/.test(customer) || typeof name !== "string" || !name.trim() || name.trim().length > 128 ||
      typeof dailyBudget !== "string" || !/^\d+(\.\d{1,6})?$/.test(dailyBudget) ||
      !Number.isSafeInteger(amountMicros) || amountMicros < 1) {
    throw new Error("Enter a campaign name and a positive daily budget in the account currency.");
  }
  const campaignBudget = `customers/${customer}/campaignBudgets/-1`;
  const mutation = {
    mutateOperations: [
      { campaignBudgetOperation: { create: {
        resourceName: campaignBudget,
        name: `${name.trim().slice(0, 180)} ${randomUUID()}`,
        amountMicros: String(amountMicros),
        explicitlyShared: false,
        deliveryMethod: "STANDARD"
      } } },
      { campaignOperation: { create: {
        resourceName: `customers/${customer}/campaigns/-2`,
        name: name.trim(),
        campaignBudget,
        status: "PAUSED",
        advertisingChannelType: "SEARCH",
        manualCpc: {},
        networkSettings: { targetGoogleSearch: true },
        containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING"
      } } }
    ]
  };
  if (creative !== undefined) {
    if (!creative || typeof creative!=="object") throw new Error("Enter valid ad text and keywords.");
    const lines=(values,max,maxLength)=>{
      if (!Array.isArray(values) || values.length>max || values.some(v=>typeof v!=="string" || !v.trim() || v.trim().length>maxLength))
        throw new Error("Enter valid ad text and keywords.");
      return [...new Set(values.map(v=>v.trim()))];
    };
    const headlines=lines(creative.headlines,15,30), descriptions=lines(creative.descriptions,4,90), keywords=lines(creative.keywords,50,80);
    let url;
    try { url=new URL(creative.finalUrl); } catch {}
    const bid=Math.round(Number(creative.maxCpc)*1000000);
    if (headlines.length<3 || descriptions.length<2 || !keywords.length || url?.protocol!=="https:" || url.username || url.password ||
        typeof creative.maxCpc!=="string" || !/^\d+(\.\d{1,6})?$/.test(creative.maxCpc) || !Number.isSafeInteger(bid) || bid<1)
      throw new Error("Provide three headlines, two descriptions, keywords, an HTTPS landing page and a positive maximum CPC.");
    const group=`customers/${customer}/adGroups/-3`;
    mutation.mutateOperations.push(
      {adGroupOperation:{create:{resourceName:group,campaign:`customers/${customer}/campaigns/-2`,
        name:"Search ad group",status:"ENABLED",type:"SEARCH_STANDARD",cpcBidMicros:String(bid)}}},
      ...keywords.map(text=>({adGroupCriterionOperation:{create:{adGroup:group,status:"ENABLED",keyword:{text,matchType:"PHRASE"}}}})),
      {adGroupAdOperation:{create:{adGroup:group,status:"ENABLED",ad:{finalUrls:[url.href],responsiveSearchAd:{
        headlines:headlines.map(text=>({text})),descriptions:descriptions.map(text=>({text}))
      }}}}}
    );
  }
  return mutation;
}

export function leadFormAsset(customer, campaign, fields) {
  const { businessName, headline, description, privacyUrl, webhookDelivery } = fields;
  let privacy;
  try { privacy = new URL(privacyUrl); } catch {}
  if (!/^\d{10}$/.test(customer) || !/^\d+$/.test(campaign) ||
      typeof businessName !== "string" || !businessName.trim() || businessName.length > 25 ||
      typeof headline !== "string" || !headline.trim() || headline.length > 30 ||
      typeof description !== "string" || !description.trim() || description.length > 200 ||
      privacy?.protocol !== "https:" || privacy.username || privacy.password) {
    throw new Error("Enter a business name, headline, description and HTTPS privacy policy URL.");
  }
  const asset = `customers/${customer}/assets/-1`;
  return {
    mutateOperations: [
      { assetOperation: { create: {
        resourceName: asset,
        name: `Lead form ${randomUUID()}`,
        leadFormAsset: {
          businessName: businessName.trim(), headline: headline.trim(), description: description.trim(),
          privacyPolicyUrl: privacy.href, callToActionType: "LEARN_MORE",
          callToActionDescription: "Request information",
          fields: ["FULL_NAME", "EMAIL", "PHONE_NUMBER"].map(inputType => ({ inputType })),
          ...(webhookDelivery ? { deliveryMethods: [webhookDelivery] } : {})
        }
      } } },
      { campaignAssetOperation: { create: {
        campaign: `customers/${customer}/campaigns/${campaign}`, asset, fieldType: "LEAD_FORM"
      } } }
    ]
  };
}

export function businessProfileLocationLinkMutation(customer, {
  emailAddress,
  accessToken,
  businessAccountId = "",
  businessNameFilter = "",
  labelFilters = [],
  listingIdFilters = [],
  assetSetName = ""
} = {}) {
  if (!/^\d{10}$/.test(String(customer || ""))) {
    throw new Error("Select a valid 10-digit Google Ads customer account.");
  }
  const cleanEmail = String(emailAddress || "").trim();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("A connected Google Business Profile email address is required to link locations.");
  }
  const cleanToken = String(accessToken || "").trim();
  if (!cleanToken) {
    throw new Error("An active Google Business Profile OAuth access token is required for httpAuthorizationToken.");
  }

  const businessProfileLocationSet = {
    emailAddress: cleanEmail,
    httpAuthorizationToken: cleanToken,
    ...(businessAccountId ? { businessAccountId: String(businessAccountId).replace(/^accounts\//, "").trim() } : {}),
    ...(businessNameFilter ? { businessNameFilter: String(businessNameFilter).trim().slice(0, 120) } : {}),
    ...(Array.isArray(labelFilters) && labelFilters.length ? { labelFilters: labelFilters.slice(0, 20).map((s) => String(s).trim()).filter(Boolean) } : {}),
    ...(Array.isArray(listingIdFilters) && listingIdFilters.length ? { listingIdFilters: listingIdFilters.slice(0, 50).map((s) => String(s).trim()).filter(Boolean) } : {})
  };

  const assetSetResource = `customers/${customer}/assetSets/-1`;
  const name = String(assetSetName || `Postflyr GBP Location Sync (${cleanEmail})`).trim().slice(0, 120);

  return {
    mutateOperations: [
      {
        assetSetOperation: {
          create: {
            resourceName: assetSetResource,
            name,
            type: "LOCATION_SYNC",
            locationSet: {
              locationOwnershipType: "BUSINESS_OWNER",
              businessProfileLocationSet
            }
          }
        }
      },
      {
        customerAssetSetOperation: {
          create: {
            assetSet: assetSetResource,
            customer: `customers/${customer}`
          }
        }
      }
    ]
  };
}

// Reuse a configured Google client secret only when its client ID matches.
export function googleAdsClient(env = process.env) {
  const clientId = env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = env.GOOGLE_ADS_CLIENT_SECRET ||
    (clientId && clientId === env.YOUTUBE_CLIENT_ID ? env.YOUTUBE_CLIENT_SECRET : undefined) ||
    (clientId && clientId === env.GOOGLE_CLIENT_ID ? env.GOOGLE_CLIENT_SECRET : undefined);
  return { clientId, clientSecret };
}

export async function googleAdsToken(params) {
  const { clientId, clientSecret } = googleAdsClient();
  if (!clientId || !clientSecret) throw Object.assign(new Error("Google Ads OAuth client is not configured."), { code: "not_configured", status: 503 });
  const response = await fetch("https://oauth2.googleapis.com/token",{
    method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,...params})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string") {
    const isRevoked = data.error === "invalid_grant" || response.status === 400 || response.status === 401;
    throw Object.assign(
      new Error("Google Ads authorization expired or was revoked. Reconnect your Google account."),
      { code: isRevoked ? "reconnect_required" : "oauth_error", status: 401 }
    );
  }
  return data;
}
