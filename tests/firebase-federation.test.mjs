import test from "node:test";
import assert from "node:assert/strict";
import { firebaseFederationOptions } from "../lib/firebaseFederation.mjs";

const production = {
  projectId: "demo-postflyr",
  audience: "//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/production/providers/vercel",
  serviceAccount: "postflyr-auth@demo-postflyr.iam.gserviceaccount.com",
};

test("Firebase federation uses fixed Google endpoints and fetches an OIDC token on demand", async () => {
  let tokens = 0;
  const options = firebaseFederationOptions(production, async () => "token-" + ++tokens);
  assert.equal(options.token_url, "https://sts.googleapis.com/v1/token");
  assert.equal(new URL(options.service_account_impersonation_url).hostname, "iamcredentials.googleapis.com");
  assert.equal(tokens, 0);
  assert.equal(await options.subject_token_supplier.getSubjectToken(), "token-1");
  assert.equal(await options.subject_token_supplier.getSubjectToken(), "token-2");
});

test("Firebase federation rejects malformed audiences and cross-project credentials", () => {
  assert.throws(() => firebaseFederationOptions({ ...production, audience: "https://example.test/token" }), /Invalid Firebase/);
  assert.throws(() => firebaseFederationOptions({ ...production, projectId: "other" }), /Invalid Firebase/);
});
