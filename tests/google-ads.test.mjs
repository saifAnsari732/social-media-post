import test from "node:test";
import assert from "node:assert/strict";
import { adsRequest, adsCustomers, googleAdsClient, pausedSearchCampaign, leadFormAsset } from "../lib/googleAds.mjs";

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

test("Google Ads reports project approval and customer permission failures separately", async () => {
  const call = reason => adsRequest("customers:listAccessibleCustomers", "access", null, null, async () =>
    Response.json({error:{details:[{errors:[{errorCode:{authorizationError:reason},message:"private provider context"}]}]}},{status:403})
  );
  await assert.rejects(call("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"), /Cloud project to access production/);
  await assert.rejects(call("USER_PERMISSION_DENIED"), /signed-in Google user can access/);
  await assert.rejects(call("OTHER"), error => !error.message.includes("private provider context"));
});

test("Manager accounts expose client accounts with the correct login customer", async () => {
  const customers = await adsCustomers("access", async (url, options) => {
    if (url.endsWith("listAccessibleCustomers")) return Response.json({resourceNames:["customers/1234567890"]});
    const query = JSON.parse(options.body).query;
    if (query.includes("FROM customer_client")) {
      assert.equal(options.headers["login-customer-id"], "1234567890");
      return Response.json({results:[{customerClient:{id:"9876543210",descriptiveName:"Client",manager:false}}]});
    }
    return Response.json({results:[{customer:{id:"1234567890",manager:true}}]});
  });
  assert.equal(customers.find(c => c.id === "1234567890").manager, true);
  assert.equal(customers.find(c => c.id === "9876543210").loginCustomerId, "1234567890");
});

test("Campaigns start paused and reject invalid budgets; lead forms require HTTPS", () => {
  const campaign = pausedSearchCampaign("1234567890", "Test", "12.50");
  assert.equal(campaign.mutateOperations[0].campaignBudgetOperation.create.amountMicros, "12500000");
  assert.equal(campaign.mutateOperations[1].campaignOperation.create.status, "PAUSED");
  for (const budget of ["0", "-1", "NaN", "1e9"]) assert.throws(() => pausedSearchCampaign("1234567890", "Test", budget));
  const fields = {businessName:"Postflyr",headline:"Contact us",description:"Request information",privacyUrl:"https://example.com/privacy"};
  assert.equal(leadFormAsset("1234567890", "42", fields).mutateOperations[1].campaignAssetOperation.create.fieldType, "LEAD_FORM");
  assert.throws(() => leadFormAsset("1234567890", "42", {...fields,privacyUrl:"http://example.com"}));
});

test("Google Ads isolates disabled/inaccessible customers without breaking accessible accounts & classifies developer token / 401 errors", async () => {
  const customers = await adsCustomers("access", async (url) => {
    if (url.endsWith("listAccessibleCustomers")) {
      return Response.json({ resourceNames: ["customers/1111111111", "customers/2222222222"] });
    }
    if (url.includes("customers/1111111111")) {
      return Response.json({ error: { details: [{ errors: [{ errorCode: { authorizationError: "CUSTOMER_NOT_ENABLED" } }] }] } }, { status: 403 });
    }
    return Response.json({ results: [{ customer: { id: "2222222222", descriptiveName: "Active Client", manager: false } }] });
  });
  assert.equal(customers.length, 1);
  assert.equal(customers[0].id, "2222222222");
  assert.equal(customers.inaccessibleCustomers.length, 1);
  assert.equal(customers.inaccessibleCustomers[0].id, "1111111111");

  await assert.rejects(
    adsRequest("customers:listAccessibleCustomers", "access", null, null, async () =>
      Response.json({ error: { details: [{ errors: [{ errorCode: { authorizationError: "DEVELOPER_TOKEN_INVALID" } }] }] } }, { status: 403 })
    ),
    (err) => err.code === "developer_token_rejected"
  );
  await assert.rejects(
    adsRequest("customers:listAccessibleCustomers", "expired", null, null, async () =>
      Response.json({ error: { message: "Unauthorized" } }, { status: 401 })
    ),
    (err) => err.code === "reconnect_required"
  );
});
