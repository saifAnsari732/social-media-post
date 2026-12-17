const endpoint = "https://googleads.googleapis.com/v26";
export const googleAdsScope = "https://www.googleapis.com/auth/adwords";

export async function adsCustomers(token, fetcher = fetch) {
  const accessible = await adsRequest("customers:listAccessibleCustomers", token, null, null, fetcher);
  const roots = (accessible.resourceNames || []).flatMap(name =>
    /^customers\/\d{10}$/.test(name) ? [name.slice(10)] : []);
  const customers = new Map(roots.map(id => [id, { id }]));
  for (const root of roots) {
    let pageToken;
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
  }
  return [...customers.values()];
}

export async function adsRequest(path, token, body, manager, fetcher = fetch) {
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!developerToken) throw new Error("Google Ads developer token is not configured.");
  if (!/^(customers:listAccessibleCustomers|customers\/\d{10}\/googleAds:(search|mutate))$/.test(path) ||
      (manager && !/^\d{10}$/.test(manager))) throw new Error("Invalid Google Ads account.");
  const response = await fetcher(`${endpoint}/${path}`, {
    method:body ? "POST" : "GET", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
    headers:{ Authorization:`Bearer ${token}`,"developer-token":developerToken,
      ...(manager ? {"login-customer-id":manager} : {}), ...(body ? {"Content-Type":"application/json"} : {}) },
    ...(body ? {body:JSON.stringify(body)} : {})
  });
  if (!response.ok) throw new Error(`Google Ads rejected the request (HTTP ${response.status}). Check account permissions and developer token access.`);
  return response.json();
}

export function pausedSearchCampaign(customer, name, dailyBudget) {
  const budget = Number(dailyBudget);
  const amountMicros = Math.round(budget * 1000000);
  if (typeof name !== "string" || !name.trim() || name.trim().length > 128 ||
      typeof dailyBudget !== "string" || !/^\d+(\.\d{1,6})?$/.test(dailyBudget) ||
      !Number.isSafeInteger(amountMicros) || amountMicros < 1) {
    throw new Error("Enter a campaign name and a positive daily budget in the account currency.");
  }
  const campaignBudget = `customers/${customer}/campaignBudgets/-1`;
  return {
    mutateOperations: [
      { campaignBudgetOperation: { create: {
        resourceName: campaignBudget,
        name: `${name.trim()} ${crypto.randomUUID()}`,
        amountMicros: String(amountMicros),
        explicitlyShared: false,
        deliveryMethod: "STANDARD"
      } } },
      { campaignOperation: { create: {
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
}

export async function googleAdsToken(params) {
  const response = await fetch("https://oauth2.googleapis.com/token",{
    method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({client_id:process.env.GOOGLE_ADS_CLIENT_ID,client_secret:process.env.GOOGLE_ADS_CLIENT_SECRET,...params})
  });
  const data = await response.json();
  if (!response.ok || typeof data.access_token !== "string") throw new Error("Google Ads authorization failed. Reconnect your Google account.");
  return data;
}
