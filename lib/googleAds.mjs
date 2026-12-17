const endpoint = "https://googleads.googleapis.com/v26";
export const googleAdsScope = "https://www.googleapis.com/auth/adwords";

export async function adsRequest(path, token, body, manager, fetcher = fetch) {
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!developerToken) throw new Error("Google Ads developer token is not configured.");
  if (!/^(customers:listAccessibleCustomers|customers\/\d{10}\/googleAds:search)$/.test(path) ||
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

export async function googleAdsToken(params) {
  const response = await fetch("https://oauth2.googleapis.com/token",{
    method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({client_id:process.env.GOOGLE_ADS_CLIENT_ID,client_secret:process.env.GOOGLE_ADS_CLIENT_SECRET,...params})
  });
  const data = await response.json();
  if (!response.ok || typeof data.access_token !== "string") throw new Error("Google Ads authorization failed. Reconnect your Google account.");
  return data;
}
