import test from "node:test";
import assert from "node:assert/strict";
import { googleAdsFederationFor } from "../lib/googleAdsFederation.mjs";

const env = {
  GOOGLE_ADS_WIF_ORGANIZATION: "workspace-a",
  GOOGLE_ADS_WIF_OPERATOR: "operator-a",
  GOOGLE_ADS_WIF_CUSTOMER: "1234567890",
  GOOGLE_ADS_WIF_MANAGER: "9876543210",
  GOOGLE_ADS_WIF_AUDIENCE: "//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/test/providers/vercel",
  GOOGLE_ADS_WIF_PROJECT_ID: "example-project",
  GOOGLE_ADS_WIF_SERVICE_ACCOUNT: "postflyr-ads@example-project.iam.gserviceaccount.com",
};
const scope = { organizationId: "workspace-a", userId: "operator-a" };

test("Google Ads federation is restricted to the configured workspace and operator", () => {
  assert.equal(googleAdsFederationFor({ ...scope, organizationId: "workspace-b" }, env), null);
  assert.equal(googleAdsFederationFor({ ...scope, userId: "operator-b" }, env), null);
  assert.equal(googleAdsFederationFor(scope, env).customer, "1234567890");
});

test("Google Ads federation fails closed for incomplete configuration or reused Firebase identity", () => {
  assert.throws(() => googleAdsFederationFor(scope, { ...env, GOOGLE_ADS_WIF_CUSTOMER: "wrong" }), /invalid/);
  assert.throws(() => googleAdsFederationFor(scope, { ...env, FIREBASE_WIF_SERVICE_ACCOUNT: env.GOOGLE_ADS_WIF_SERVICE_ACCOUNT }), /invalid/);
});
