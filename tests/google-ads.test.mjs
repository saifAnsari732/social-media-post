import test from "node:test";
import assert from "node:assert/strict";
import { adsRequest, googleAdsClient } from "../lib/googleAds.mjs";

test("Google Ads requests use the developer token, scoped account path, and GAQL payload", async () => {
  process.env.GOOGLE_ADS_DEVELOPER_TOKEN = "test-developer-token";
  const data = await adsRequest("customers/1234567890/googleAds:search","access",{query:"SELECT campaign.id FROM campaign"},null,async (url,options)=>{
    assert.equal(url,"https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search");
    assert.equal(options.headers.Authorization,"Bearer access");
    assert.equal(options.headers["developer-token"],"test-developer-token");
    assert.equal(options.method,"POST");
    return Response.json({results:[{campaign:{id:"1"}}]});
  });
  assert.equal(data.results[0].campaign.id,"1");
  await assert.rejects(adsRequest("customers/../invalid","access",null,null,()=>assert.fail("Unexpected network call")),/Invalid/);
});

test("Google Ads requests support Cloud project access without a developer token", async () => {
  const previous = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  try {
    await adsRequest("customers:listAccessibleCustomers", "access", null, null, async (_url, options) => {
      assert.equal(options.headers.Authorization, "Bearer access");
      assert.equal("developer-token" in options.headers, false);
      return Response.json({ resourceNames: [] });
    });
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    else process.env.GOOGLE_ADS_DEVELOPER_TOKEN = previous;
  }
});

test("Google Ads reuses secrets only for the same OAuth client", () => {
  assert.deepEqual(googleAdsClient({ GOOGLE_ADS_CLIENT_ID: "a", YOUTUBE_CLIENT_ID: "a", YOUTUBE_CLIENT_SECRET: "s" }),
    { clientId: "a", clientSecret: "s" });
  assert.equal(googleAdsClient({ GOOGLE_ADS_CLIENT_ID: "a", GOOGLE_CLIENT_ID: "b", GOOGLE_CLIENT_SECRET: "s" }).clientSecret, undefined);
  assert.equal(googleAdsClient({ GOOGLE_ADS_CLIENT_ID: "a", GOOGLE_ADS_CLIENT_SECRET: "dedicated" }).clientSecret, "dedicated");
});
