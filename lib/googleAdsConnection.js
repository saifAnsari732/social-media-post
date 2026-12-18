import { decryptSecret } from "./security/crypto";
import { adsCustomers, adsRequest, googleAdsScope, googleAdsToken } from "./googleAds.mjs";
import { googleFederatedCredential } from "./firebaseFederation.mjs";
import { googleAdsFederationFor } from "./googleAdsFederation.mjs";

let credential;

export async function getGoogleAdsConnection(db, scope) {
  const federation = googleAdsFederationFor(scope);
  if (federation) {
    credential ??= googleFederatedCredential(federation, googleAdsScope);
    const { access_token: accessToken } = await credential.getAccessToken();
    const { customer, manager } = federation;
    const result = await adsRequest("customers/" + customer + "/googleAds:search", accessToken, {
      query: "SELECT customer.id, customer.descriptive_name, customer.manager FROM customer",
    }, manager);
    const account = result.results?.[0]?.customer;
    if (String(account?.id) !== customer || account.manager === true) {
      throw new Error("Google Ads could not verify the configured client account.");
    }
    return { accessToken, customers: [{
      id: customer, name: account.descriptiveName, manager: false, loginCustomerId: manager,
    }] };
  }
  const connection = await db.collection("google_ads_connections").findOne({
    organizationId: scope.organizationId, userId: scope.userId,
  });
  if (!connection) return null;
  const token = await googleAdsToken({
    grant_type: "refresh_token", refresh_token: decryptSecret(connection.refreshToken),
  });
  return { accessToken: token.access_token, customers: await adsCustomers(token.access_token) };
}
