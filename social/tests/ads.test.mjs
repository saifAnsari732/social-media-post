import test from "node:test";
import assert from "node:assert/strict";
import { adsCustomers, adsRequest, pausedSearchCampaign, leadFormAsset } from "../../lib/googleAds.mjs";
import { graphList } from "../../lib/social/meta.mjs";
test("Search campaign includes a paused campaign, keywords and responsive ad",()=>{
  const creative={headlines:["First headline","Second headline","Third headline"],descriptions:["First description","Second description"],
    keywords:["local service"],finalUrl:"https://example.com/landing",maxCpc:"12.50"};
  const result=pausedSearchCampaign("1234567890","Test","100",creative);
  assert.equal(result.mutateOperations[1].campaignOperation.create.status,"PAUSED");
  assert.equal(result.mutateOperations[2].adGroupOperation.create.cpcBidMicros,"12500000");
  assert.equal(result.mutateOperations[3].adGroupCriterionOperation.create.keyword.matchType,"PHRASE");
  assert.equal(result.mutateOperations[4].adGroupAdOperation.create.ad.responsiveSearchAd.headlines.length,3);
  assert.throws(()=>pausedSearchCampaign("1234567890","Test","100",{...creative,finalUrl:"http://example.com"}));
});

test("Google Ads discovers direct clients and manager children with the correct login customer", async () => {
  process.env.GOOGLE_ADS_DEVELOPER_TOKEN = "test";
  const root = "1234567890";
  const direct = "2345678901";
  const child = "3456789012";
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith(":listAccessibleCustomers")) return Response.json({ resourceNames: [`customers/${root}`, `customers/${direct}`] });
    const query = JSON.parse(options.body);
    if (query.query.includes("FROM customer_client")) {
      if (!query.pageToken) return Response.json({ results: [{ customerClient: { id: root, manager: true } }], nextPageToken: "next" });
      return Response.json({ results: [{ customerClient: { id: child, descriptiveName: "Child" } }] });
    }
    return Response.json({ results: [{ customer: { id: url.includes(root) ? root : direct, manager: url.includes(root) } }] });
  };
  const accounts = await adsCustomers("token", fetcher);
  assert.equal(accounts.find(account => account.id === root).manager, true);
  assert.equal(accounts.find(account => account.id === direct).manager, false);
  assert.equal(accounts.find(account => account.id === child).loginCustomerId, root);
  await adsRequest(`customers/${child}/googleAds:search`, "token", { query: "test" }, root, fetcher);
  assert.equal(calls.at(-1).options.headers["login-customer-id"], root);
});

test("Search campaign creation is paused and validates the budget", () => {
  const operations = pausedSearchCampaign("1234567890", "Search", "12.34").mutateOperations;
  assert.equal(operations[0].campaignBudgetOperation.create.amountMicros, "12340000");
  assert.equal(operations[1].campaignOperation.create.status, "PAUSED");
  assert.equal(operations[1].campaignOperation.create.campaignBudget, operations[0].campaignBudgetOperation.create.resourceName);
  assert.throws(() => pausedSearchCampaign("1234567890", "Search", "-1"));
  assert.throws(() => pausedSearchCampaign("1234567890", "Search", "1e9"));
});

test("Meta pagination uses cursors and never follows provider paging URLs", async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    return Response.json(urls.length === 1
      ? { data: [{ id: "1" }], paging: { next: "https://example.invalid/?access_token=secret", cursors: { after: "cursor" } } }
      : { data: [{ id: "2" }] });
  };
  try {
    const result = await graphList("123/leads", "token");
    assert.equal(result.items.length, 2);
    assert.ok(urls.every(url => new URL(url).hostname === "graph.facebook.com"));
    assert.equal(new URL(urls[1]).searchParams.get("after"), "cursor");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google lead forms validate privacy URLs and attach the new asset to the selected campaign", () => {
  const fields = {
    businessName: "Example", headline: "Contact us", description: "Request information",
    privacyUrl: "https://example.com/privacy"
  };
  const [asset, association] = leadFormAsset("1234567890", "123", fields).mutateOperations;
  assert.equal(asset.assetOperation.create.leadFormAsset.fields[0].inputType, "FULL_NAME");
  assert.equal(association.campaignAssetOperation.create.asset, asset.assetOperation.create.resourceName);
  assert.equal(association.campaignAssetOperation.create.campaign, "customers/1234567890/campaigns/123");
  assert.throws(() => leadFormAsset("1234567890", "123", { ...fields, privacyUrl: "http://example.com" }));
  assert.throws(() => leadFormAsset("1234567890", "123 OR 1=1", fields));
});
