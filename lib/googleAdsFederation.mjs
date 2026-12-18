export function googleAdsFederationFor(scope, env = process.env) {
  if (!env.GOOGLE_ADS_WIF_ORGANIZATION || !env.GOOGLE_ADS_WIF_OPERATOR ||
      scope.organizationId !== env.GOOGLE_ADS_WIF_ORGANIZATION ||
      scope.userId !== env.GOOGLE_ADS_WIF_OPERATOR) return null;
  const customer = env.GOOGLE_ADS_WIF_CUSTOMER;
  const manager = env.GOOGLE_ADS_WIF_MANAGER;
  const audience = env.GOOGLE_ADS_WIF_AUDIENCE;
  const serviceAccount = env.GOOGLE_ADS_WIF_SERVICE_ACCOUNT;
  const projectId = env.GOOGLE_ADS_WIF_PROJECT_ID;
  if (!/^\d{10}$/.test(customer || "") || (manager && (!/^\d{10}$/.test(manager) || manager === customer)) ||
      !audience || !projectId || !serviceAccount || serviceAccount === env.FIREBASE_WIF_SERVICE_ACCOUNT) {
    throw new Error("Google Ads service account configuration is incomplete or invalid.");
  }
  return { customer, manager, audience, serviceAccount, projectId };
}
