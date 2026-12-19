import { getVercelOidcToken } from "@vercel/oidc";
import { ExternalAccountClient } from "google-auth-library";

export function firebaseFederationOptions({ audience, serviceAccount, projectId }, getToken = getVercelOidcToken) {
  const providerPath = /^\/\/iam\.googleapis\.com\/projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/;
  const serviceAccountPattern = /^[a-z][a-z0-9-]{4,29}@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/;
  if (!providerPath.test(audience) || !serviceAccountPattern.test(serviceAccount) ||
      !serviceAccount.endsWith("@" + projectId + ".iam.gserviceaccount.com")) {
    throw new Error("Invalid Firebase workload identity configuration.");
  }
  return {
    type: "external_account",
    audience,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url:
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + serviceAccount + ":generateAccessToken",
    subject_token_supplier: { getSubjectToken: () => getToken() },
  };
}

export function googleFederatedCredential(settings, scope) {
  const client = ExternalAccountClient.fromJSON(firebaseFederationOptions(settings));
  client.scopes = Array.isArray(scope) ? scope : [scope];
  return {
    async getAccessToken() {
      const { token } = await client.getAccessToken();
      const remaining = Math.floor((Number(client.credentials.expiry_date) - Date.now()) / 1000);
      if (!token || !Number.isFinite(remaining) || remaining <= 0) {
        throw new Error("Google Cloud did not issue a usable Firebase access token.");
      }
      return { access_token: token, expires_in: remaining };
    },
  };
}

export function firebaseFederatedCredential(settings) {
  return googleFederatedCredential(settings, [
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/firebase.database",
    "https://www.googleapis.com/auth/userinfo.email"
  ]);
}
