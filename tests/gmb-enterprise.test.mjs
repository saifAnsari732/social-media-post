import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizedBusinessCall,
  buildLocalSeoScorecard,
  businessLocations,
  businessRequest,
  completeLocationVerification,
  createBusinessLocation,
  createLocalPost,
  createLocationQuestion,
  createPlaceActionLink,
  deleteLocationQuestion,
  deletePlaceActionLink,
  deleteQuestionAnswer,
  deleteReviewReply,
  deriveLocationStatus,
  fetchLocationPerformance,
  fetchSearchKeywords,
  fetchVerificationOptions,
  listLocationQuestions,
  listPlaceActionLinks,
  patchBusinessLocation,
  replyToReview,
  searchGoogleLocations,
  startLocationVerification,
  upsertQuestionAnswer,
  validateBusinessProfilePayload,
  validateLocalPostPayload
} from "../lib/googleBusiness.mjs";
import { analyzeReviewTopics, isSensitiveReview } from "../lib/gmbSync.mjs";
import { businessProfileLocationLinkMutation } from "../lib/googleAds.mjs";
import { buildBusinessConsistencyReport, buildLocationProfileCompleteness, GMB_TOOL_REGISTRY } from "../lib/gmb-agent/tools.js";

function mockJsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] ?? headers[name] ?? null;
      }
    },
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    }
  };
}

test("1-2. New client with zero accessible GBP accounts returns empty arrays cleanly", async () => {
  const req = async (root, path) => {
    assert.equal(root, "accounts");
    assert.equal(path, "/accounts");
    return { accounts: [] };
  };
  const res = await businessLocations("valid-token", req);
  assert.deepEqual(res.accounts, []);
  assert.deepEqual(res.locations, []);
  assert.deepEqual(res.partialErrors, []);
});

test("3-5. Existing profile discovery paginates across multiple accounts and multiple locations", async () => {
  const calls = [];
  const req = async (root, path) => {
    calls.push(`${root}:${path}`);
    if (root === "accounts" && path === "/accounts") {
      return {
        accounts: [{ name: "accounts/101", accountName: "HQ Group", type: "ORGANIZATION", role: "OWNER" }],
        nextPageToken: "acc-p2"
      };
    }
    if (root === "accounts" && path === "/accounts?pageToken=acc-p2") {
      return {
        accounts: [{ name: "accounts/202", accountName: "Branch Group", type: "LOCATION_GROUP", role: "MANAGER" }]
      };
    }
    if (root === "info" && path.startsWith("/accounts/101/locations") && !path.includes("pageToken=")) {
      return {
        locations: [{ name: "locations/1001", title: "Downtown Clinic" }],
        nextPageToken: "loc-p2"
      };
    }
    if (root === "info" && path.startsWith("/accounts/101/locations") && path.includes("pageToken=loc-p2")) {
      return {
        locations: [{ name: "locations/1002", title: "Uptown Clinic" }]
      };
    }
    if (root === "info" && path.startsWith("/accounts/202/locations")) {
      return {
        locations: [{ name: "locations/2001", title: "Westside Branch" }]
      };
    }
    throw new Error(`Unexpected call: ${root}:${path}`);
  };

  const res = await businessLocations("tok", req);
  assert.equal(res.accounts.length, 2);
  assert.equal(res.locations.length, 3);
  assert.deepEqual(
    res.locations.map((l) => `${l.accountId}/${l.locationId}:${l.title}`),
    [
      "accounts/101/locations/1001:Downtown Clinic",
      "accounts/101/locations/1002:Uptown Clinic",
      "accounts/202/locations/2001:Westside Branch"
    ]
  );
  assert.equal(res.partialErrors.length, 0);
  assert.equal(calls.length, 5);
});

test("6. Existing listing discovery detects potential duplicates and returns claim URI", async () => {
  const req = async (root, path, _tok, opts) => {
    assert.equal(root, "info");
    assert.equal(path, "/googleLocations:search");
    assert.equal(opts.method, "POST");
    return {
      googleLocations: [
        {
          name: "googleLocations/999",
          requestAdminRightsUri: "https://business.google.com/add/info?placeid=ChIJ123",
          location: {
            title: "Acme Dental Austin",
            storefrontAddress: { addressLines: ["100 Congress Ave"], locality: "Austin", administrativeArea: "TX", regionCode: "US" },
            phoneNumbers: { primaryPhone: "+1 512-555-0101" },
            metadata: { placeId: "ChIJ123" }
          }
        }
      ]
    };
  };

  const res = await searchGoogleLocations("tok", { query: "Acme Dental Austin" }, req);
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].title, "Acme Dental Austin");
  assert.equal(res.matches[0].requestAdminRightsUri, "https://business.google.com/add/info?placeid=ChIJ123");
});

test("7. Create validation rejects ineligible types, P.O. boxes, URLs in descriptions, and missing required fields", () => {
  const ineligible = validateBusinessProfilePayload({
    title: "DropShip Online",
    businessType: "online_only",
    primaryCategory: { displayName: "E-commerce service" }
  });
  assert.equal(ineligible.valid, false);
  assert.ok(ineligible.errors.some((e) => /not eligible/i.test(e)));

  const poBox = validateBusinessProfilePayload({
    title: "Acme Plumbing",
    businessType: "storefront",
    primaryCategory: { name: "gcid:plumber", displayName: "Plumber" },
    description: "Visit https://spam.example.com for cheap deals!",
    storefrontAddress: { addressLines: ["P.O. Box 442"], locality: "Austin", regionCode: "US" }
  });
  assert.equal(poBox.valid, false);
  assert.ok(poBox.errors.some((e) => /P\.O\. Boxes/i.test(e)));
  assert.ok(poBox.errors.some((e) => /URLs or HTML/i.test(e)));

  const sabMissingArea = validateBusinessProfilePayload({
    title: "Mobile Locksmith",
    businessType: "service_area",
    primaryCategory: { name: "gcid:locksmith", displayName: "Locksmith" },
    serviceAreas: []
  });
  assert.equal(sabMissingArea.valid, false);
  assert.ok(sabMissingArea.errors.some((e) => /service area/i.test(e)));
});

test("8. Successful mocked location creation sends validateOnly and idempotent requestId", async () => {
  const seen = [];
  const req = async (root, path, _tok, opts) => {
    seen.push({ root, path, method: opts.method, body: opts.body });
    return {
      name: "locations/777888",
      title: opts.body.title,
      categories: opts.body.categories,
      storefrontAddress: opts.body.storefrontAddress
    };
  };

  const validPayload = {
    title: "Austin Family Dental",
    businessType: "storefront",
    primaryCategory: { name: "gcid:dentist", displayName: "Dentist" },
    description: "Preventive and restorative family dentistry serving Austin patients since 2018.",
    storefrontAddress: { addressLines: ["500 Lamar Blvd"], locality: "Austin", administrativeArea: "TX", postalCode: "78701", regionCode: "US" },
    primaryPhone: "+1 512-555-0199",
    websiteUri: "https://austinfamilydental.example"
  };

  const preflight = await createBusinessLocation("tok", "accounts/101", validPayload, { validateOnly: true, requestId: "req-123" }, req);
  assert.equal(preflight.validateOnly, true);
  assert.match(seen[0].path, /^\/accounts\/101\/locations\?validateOnly=true&requestId=req-123$/);

  const created = await createBusinessLocation("tok", "accounts/101", validPayload, { validateOnly: false, requestId: "req-123" }, req);
  assert.equal(created.location.name, "locations/777888");
  assert.equal(seen[1].path, "/accounts/101/locations?requestId=req-123");
});

test("9-10. Verification status derivation covers all 8 states & rejects unsupported API verification methods", async () => {
  assert.equal(deriveLocationStatus({}, { hasVoiceOfMerchant: true }).code, "verified");
  assert.equal(deriveLocationStatus({ metadata: { hasPendingEdits: true } }, { hasVoiceOfMerchant: true }).code, "pending_review");
  assert.equal(deriveLocationStatus({}, { hasVoiceOfMerchant: false, verify: {} }).code, "verification_required");
  assert.equal(deriveLocationStatus({}, { hasVoiceOfMerchant: false }, [{ state: "PENDING", method: "SMS" }]).code, "verification_pending");
  assert.equal(deriveLocationStatus({}, { waitForVoiceOfMerchant: {} }).code, "pending_review");
  assert.equal(deriveLocationStatus({ metadata: { duplicateLocation: true } }, {}).code, "duplicate");
  assert.equal(deriveLocationStatus({}, { complyWithGuidelines: { recommendationReason: "SUSPENDED" } }).code, "suspended");
  assert.equal(deriveLocationStatus({}, { resolveOwnershipConflict: {} }).code, "access_required");
  assert.equal(deriveLocationStatus({}, null, []).code, "created");

  const optsRes = await fetchVerificationOptions(
    "tok",
    "locations/1001",
    { languageCode: "en" },
    async () => ({ options: [{ verificationMethod: "SMS" }, { verificationMethod: "VETTED_PARTNER" }] })
  );
  assert.equal(optsRes.options[0].apiSupported, true);
  assert.equal(optsRes.options[1].apiSupported, false);

  await assert.rejects(
    () => startLocationVerification("tok", "locations/1001", { method: "VIDEO_CALL" }),
    (err) => err.code === "unsupported_verification_method"
  );

  await assert.rejects(
    () => completeLocationVerification("tok", "locations/1001/verifications/v1", "12"),
    (err) => err.code === "validation_error"
  );
});

test("11. Expired token auto-refreshes proactively and on HTTP 401", async () => {
  let refreshCount = 0;
  const expiredAcc = {
    accessToken: "old-token",
    refreshToken: "ref-token",
    tokenExpiresAt: new Date(Date.now() - 5000).toISOString()
  };
  const proactive = await authorizedBusinessCall(
    expiredAcc,
    async () => {
      refreshCount += 1;
      return "fresh-token-1";
    },
    async (tok) => ({ used: tok })
  );
  assert.equal(proactive.refreshed, true);
  assert.equal(proactive.result.used, "fresh-token-1");
  assert.equal(refreshCount, 1);

  const validAcc = {
    accessToken: "revoked-early",
    refreshToken: "ref-token",
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString()
  };
  let attempts = 0;
  const retry401 = await authorizedBusinessCall(
    validAcc,
    async () => {
      refreshCount += 1;
      return "fresh-token-2";
    },
    async (tok) => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error("Unauthorized"), { status: 401, code: "unauthorized" });
      return { used: tok };
    }
  );
  assert.equal(retry401.refreshed, true);
  assert.equal(retry401.result.used, "fresh-token-2");
  assert.equal(refreshCount, 2);
});

test("12-13. Permission denied, approval required (quota 0), and 429 quota exhausted are cleanly classified", async () => {
  await assert.rejects(
    () =>
      businessRequest(
        "accounts",
        "/accounts",
        "tok",
        {},
        async () =>
          mockJsonResponse(403, {
            error: { status: "PERMISSION_DENIED", message: "My Business Account Management API has not been used in project 123 or it is disabled." }
          })
      ),
    (err) => err.code === "approval_required" && err.status === 403
  );

  await assert.rejects(
    () =>
      businessRequest(
        "accounts",
        "/accounts",
        "tok",
        {},
        async () =>
          mockJsonResponse(403, {
            error: { status: "PERMISSION_DENIED", message: "The caller does not have permission to access this location." }
          })
      ),
    (err) => err.code === "permission_denied" && err.status === 403
  );

  await assert.rejects(
    () =>
      businessRequest(
        "accounts",
        "/accounts",
        "tok",
        {},
        async () =>
          mockJsonResponse(
            429,
            { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for quota metric Requests." } },
            { "retry-after": "120" }
          )
      ),
    (err) => err.code === "quota_exhausted" && err.status === 429 && err.retryAfterSeconds === 120
  );
});

test("14. Review reply PUT/DELETE, sensitive complaint flagging, and recurring topic extraction work accurately", async () => {
  const seen = [];
  const req = async (root, path, _tok, opts) => {
    seen.push({ root, path, method: opts.method, body: opts.body });
    return { comment: opts.body?.comment || "", updateTime: "2026-12-26T10:00:00Z" };
  };
  await replyToReview("tok", "accounts/101", "locations/1001", "rev_99", "Thank you for visiting!", req);
  await deleteReviewReply("tok", "accounts/101", "locations/1001", "rev_99", req);
  assert.equal(seen[0].method, "PUT");
  assert.equal(seen[0].path, "/accounts/101/locations/1001/reviews/rev_99/reply");
  assert.equal(seen[1].method, "DELETE");

  const sensitive = isSensitiveReview({ starRating: "ONE", comment: "I was overcharged and will contact my lawyer about this fraud!" });
  assert.equal(sensitive.flagged, true);
  assert.equal(sensitive.reasons.length, 2);

  const summary = analyzeReviewTopics([
    { starRating: "FIVE", comment: "Friendly staff and quick service!", reviewReply: { comment: "Thanks!" } },
    { starRating: "TWO", comment: "Long wait time and rude staff, expensive price." }
  ]);
  assert.equal(summary.totalReviews, 2);
  assert.equal(summary.unansweredCount, 1);
  assert.equal(summary.flaggedCount, 1);
  assert.ok(summary.topics.some((t) => t.topic === "Customer Service" && t.count === 2));
});

test("15-16. Post validation, uncertain delivery on 5xx, and strict patch updateMask enforcement", async () => {
  const badOffer = validateLocalPostPayload({ topicType: "OFFER", summary: "20% off" });
  assert.equal(badOffer.valid, false);

  const invertedOffer = validateLocalPostPayload({
    topicType: "OFFER",
    summary: "Save 20% on dental checkups.",
    event: { title: "Inverted Dates", schedule: { startDate: "2027-05-10", endDate: "2027-05-01" } }
  });
  assert.equal(invertedOffer.valid, false);
  assert.ok(invertedOffer.errors.some((e) => /end date/i.test(e)));

  const goodOffer = validateLocalPostPayload({
    topicType: "OFFER",
    summary: "Save 20% on dental checkups this month.",
    title: "20% Off Checkup",
    startDate: "2026-12-27",
    endDate: "2027-01-15",
    offer: { couponCode: "SMILE20" },
    callToAction: { actionType: "BOOK", url: "https://clinic.example/book" }
  });
  assert.equal(goodOffer.valid, true);

  await assert.rejects(
    () =>
      createLocalPost("tok", "accounts/101", "locations/1001", goodOffer.body, async (...args) =>
        businessRequest(args[0], args[1], args[2], args[3], async () => mockJsonResponse(503, { error: { message: "Backend timeout" } }))
      ),
    (err) => err.uncertainDelivery === true && err.code === "unavailable"
  );

  await assert.rejects(
    () => patchBusinessLocation("tok", "locations/1001", { metadata: { placeId: "hack" } }, ["metadata"]),
    (err) => err.code === "validation_error"
  );
});

test("17-18. Performance parsing, completeness audit, consistency check, and Google Ads LOCATION_SYNC mutation", async () => {
  const perf = await fetchLocationPerformance(
    "tok",
    "locations/1001",
    { startDate: "2026-11-01", endDate: "2026-11-02" },
    async () => ({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
              timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 1 }, value: "42" }] }
            },
            {
              dailyMetric: "CALL_CLICKS",
              timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 1 }, value: "7" }] }
            }
          ]
        }
      ]
    })
  );
  assert.equal(perf.totals.SEARCH_IMPRESSIONS, 42);
  assert.equal(perf.totals.CALL_CLICKS, 7);

  const kw = await fetchSearchKeywords("tok", "locations/1001", {}, async () => ({
    searchKeywordsCounts: [{ searchKeyword: "austin dentist", insightsValue: { value: "120" } }]
  }));
  assert.equal(kw.keywords[0].keyword, "austin dentist");
  assert.equal(kw.keywords[0].impressions, 120);

  const comp = buildLocationProfileCompleteness({ title: "Austin Dental", primaryCategory: "Dentist" });
  assert.equal(comp.score, 25);

  const cons = buildBusinessConsistencyReport(
    { title: "Austin Dental", websiteUri: "http://insecure.example", description: "Best clinic https://url.example" },
    { businessName: "Austin Dental", website: "https://austindental.example" }
  );
  assert.equal(cons.consistent, false);
  assert.ok(cons.issues.length >= 2);

  const adsMut = businessProfileLocationLinkMutation("1234567890", {
    emailAddress: "owner@business.example",
    accessToken: "gbp-oauth-token",
    businessAccountId: "accounts/555"
  });
  assert.equal(adsMut.mutateOperations.length, 2);
  assert.equal(adsMut.mutateOperations[0].assetSetOperation.create.type, "LOCATION_SYNC");
  assert.equal(
    adsMut.mutateOperations[0].assetSetOperation.create.locationSet.businessProfileLocationSet.businessAccountId,
    "555"
  );
});

test("17. Google Q&A API & Place Actions API enforce location ownership, HTTPS/SSRF guards, and official paths", async () => {
  const calls = [];
  const req = async (root, path, _tok, opts = {}) => {
    calls.push({ root, path, method: opts.method || "GET", body: opts.body });
    if (root === "qanda" && !opts.method) {
      return {
        totalSize: 1,
        questions: [
          {
            name: "locations/1001/questions/q1",
            text: "Do you offer weekend appointments?",
            author: { displayName: "Alex", type: "REGULAR_USER" },
            topAnswers: [{ name: "locations/1001/questions/q1/answers/a1", text: "Yes, Saturdays 9am-2pm.", author: { displayName: "Owner", type: "MERCHANT" } }]
          }
        ]
      };
    }
    if (root === "placeActions" && !opts.method) {
      return {
        placeActionLinks: [
          { name: "locations/1001/placeActionLinks/lnk1", placeActionType: "APPOINTMENT", uri: "https://austin.example/book", isPreferred: true }
        ]
      };
    }
    return { ok: true };
  };

  const qa = await listLocationQuestions("tok", "locations/1001", {}, req);
  assert.equal(qa.questions.length, 1);
  assert.equal(qa.questions[0].answeredByOwner, true);

  await createLocationQuestion("tok", "locations/1001", "Is free parking available?", req);
  await upsertQuestionAnswer("tok", "locations/1001", "q1", "Yes, free garage parking behind Suite 400.", req);
  await deleteQuestionAnswer("tok", "locations/1001", "q1", req);
  await deleteLocationQuestion("tok", "locations/1001", "q1", req);

  // Cross-location question injection must be rejected
  await assert.rejects(
    () => upsertQuestionAnswer("tok", "locations/1001", "locations/9999/questions/q1", "Cross-tenant hijack", req),
    (err) => err.status === 403 && err.code === "forbidden"
  );

  // Place Actions HTTPS / SSRF validation & happy path
  await assert.rejects(
    () => createPlaceActionLink("tok", "locations/1001", { placeActionType: "APPOINTMENT", uri: "http://127.0.0.1/admin" }, req),
    (err) => err.status === 400 && err.code === "validation_error"
  );
  await createPlaceActionLink("tok", "locations/1001", { placeActionType: "ONLINE_APPOINTMENT", uri: "https://austin.example/book" }, req);
  const links = await listPlaceActionLinks("tok", "locations/1001", {}, req);
  assert.equal(links.placeActionLinks[0].placeActionType, "APPOINTMENT");
  await deletePlaceActionLink("tok", "locations/1001", "lnk1", req);

  // Cross-location action link deletion must be rejected
  await assert.rejects(
    () => deletePlaceActionLink("tok", "locations/1001", "locations/9999/placeActionLinks/lnk1", req),
    (err) => err.status === 403 && err.code === "forbidden"
  );
});

test("18. Deterministic Local SEO Scorecard accurately scores complete vs incomplete locations", () => {
  const full = buildLocalSeoScorecard({
    location: {
      locationId: "locations/1001",
      title: "Austin Studio",
      verified: true,
      primaryCategory: "Marketing agency",
      primaryPhone: "+1 512-555-0192",
      websiteUri: "https://austin.example",
      regularHours: { periods: [{ openDay: "MONDAY" }] },
      description: "A".repeat(300)
    },
    reviews: [{ locationId: "locations/1001", replied: true }],
    posts: [{ locationId: "locations/1001", createTime: new Date().toISOString() }],
    questions: [{ answeredByOwner: true }],
    actionLinks: [{ placeActionType: "APPOINTMENT", uri: "https://austin.example/book" }]
  });
  assert.equal(full.overallScore, 100);
  assert.equal(full.grade, "A+");
  assert.equal(full.passedCount, full.totalChecks);

  const sparse = buildLocalSeoScorecard({
    location: { locationId: "locations/1002", title: "New Branch", verified: false, description: "Short" },
    reviews: [{ locationId: "locations/1002", replied: false }],
    posts: [],
    questions: [],
    actionLinks: []
  });
  assert.equal(sparse.overallScore, 0);
  assert.equal(sparse.grade, "Needs Work");
});

test("19. GMB_TOOL_REGISTRY registers all 11 Growth & Q&A actions", () => {
  const names = new Set(GMB_TOOL_REGISTRY.map((t) => t.name));
  for (const action of [
    "list_questions",
    "create_question",
    "upsert_question_answer",
    "delete_question_answer",
    "delete_question",
    "draft_qa_answer",
    "list_place_action_links",
    "create_place_action_link",
    "delete_place_action_link",
    "bulk_create_posts",
    "get_local_seo_audit"
  ]) {
    assert.ok(names.has(action), `Missing tool registration for ${action}`);
  }
});
