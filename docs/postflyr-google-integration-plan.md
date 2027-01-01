# Postflyr Google integration plan

Improve and verify Postflyr’s Google integrations across Google Ads, Google Business Profile, YouTube and OAuth review workflows. The requested video scope is an unlisted verification demo only. Preserve customer data and unrelated workspace changes, avoid advertising spend, and do not push to main.

## In scope

- Deeply inspect the existing Google integration code, tests, deployment notes and demo artifacts before implementation.
- Fix confirmed issues in OAuth, Ads customer discovery and state reporting, Business Profile, YouTube upload and lead synchronization.
- Check the correct Google Cloud project, OAuth branding, scopes, redirects, API enablement, Ads developer token, Business Profile access and YouTube channel when authenticated access is available.
- Prepare and verify a genuine unlisted demonstration video for Google review. Reuse existing captures only after checking that they show the current working flow and contain no secrets or customer data.
- Prepare accurate Google Ads API and Business Profile API review materials. Submit only complete, truthful applications in the matching authorized project.
- Run focused tests and a production build, then report code and live results separately.

## Constraints

- Do not expose credentials or tokens, change unrelated Google projects, invent business or customer information, activate paid services, incur ad spend, publish a public video, or push to main.
- Google controls external approval decisions. Mark access and reviews PASS, FAIL, BLOCKED, NOT VERIFIED, SUBMITTED, PENDING or APPROVED only with direct evidence.
- Existing workspace changes must be preserved.

## Current evidence

- `docs/integration-acceptance.md` says Google Ads project access and customer linkage remain unverified, Business Profile access was blocked by zero managed businesses, and YouTube Studio opened without a Postflyr upload verification.
- The repository has Google Ads, Business Profile, YouTube and federation tests. A prior focused run passed 17 tests and skipped the live Razorpay test.
- `artifacts/google-oauth-demo/` contains existing screen captures and a 60-second Business verification video. Its freshness and suitability for OAuth review are unknown.
- Browser access was unavailable in the latest attempt. Live configuration and submission status are therefore unresolved.

## Proposed implementation and verification

1. Inventory current source, environment variable names, routes, tests, artifacts and pre-existing changes. Trace each Google connection from dashboard through OAuth, persistence and provider API call.
2. Reproduce confirmed code defects with focused tests, fix them, and test Ads account access, lead sync, Business Profile and YouTube flows. Keep mock evidence separate from provider evidence.
3. Inspect the current production application and the exact Google Cloud project using the existing authorized session. Verify OAuth client IDs, redirect URIs, requested scopes, API access and actual account/customer/channel availability.
4. Record each live integration state from provider responses and Postflyr persistence. Use an authorized test customer/channel for reversible checks. Keep Ads campaigns paused and avoid charging or publishing publicly.
5. Inspect or create a genuine unlisted review demo from the verified Postflyr flow. Check content, privacy, playback and audience setting. Prepare accurate review explanations and submit eligible applications only where the correct account and complete evidence are available.
6. Run the relevant suite and production build. Update the acceptance record with dated evidence, blockers and review references. Confirm no push to main.

## Done means

- Confirmed source issues are fixed with regression tests.
- Build and focused tests pass, with skips and unavailable infrastructure called out.
- Each Google service has a direct live status or a specific blocker.
- Any submitted review has a visible submission receipt or reference. Any video upload has a verified unlisted URL and channel.
- No unsupported approval claim, ad spend, public video, unrelated account change or push to main.

## Open questions

- Is the authenticated Google profile currently available through Chrome or Edge in this session? The task authorizes using existing sessions, but the latest browser inventory reported access unavailable.
- Which Postflyr Google Cloud project and OAuth client does the production app use? Resolve from public-safe diagnostics and matching account console evidence before changes.
- Does the existing unlisted demo accurately show the current app and requested review workflow, or should a new capture be prepared?
- Are Ads developer access, Business Profile API access or OAuth reviews already pending, and what reference IDs does Google show?

## Deferred

- Google’s approval outcomes, which depend on external review.
## Live enablement status

The requested APIs are Google Ads API, the Business Profile APIs used by the app, and YouTube Data API v3. Do not enable them until the production OAuth client/project is matched to the correct Cloud project. Browser access is currently unavailable, so none of these APIs is newly enabled or live-connected by this pass.

Current Google guidance checked on 2027-01-01:

- Google Ads API access levels are assigned to the Cloud project that owns the OAuth client or service account. The Ads OAuth client, Ads API enablement and access-level application must use the same project. [OAuth overview](https://developers.google.com/google-ads/api/docs/oauth/overview) and [access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels).
- Business Profile API use requires project access approval before enabling the associated APIs. Google lists seven Business Profile APIs and indicates 0 QPM means unapproved while 300 QPM means approved. [Prerequisites](https://developers.google.com/my-business/content/prereqs) and [basic setup](https://developers.google.com/my-business/content/basic-setup).
- YouTube Data API v3 upload uses `videos.insert`. Current YouTube guidance says unverified API projects can upload public or unlisted videos within default quota, subject to account and API terms. [Quota and compliance audits](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) and [revision history](https://developers.google.com/youtube/data/revision_history).
- OAuth verification demo needs to show the complete OAuth consent screen, exact requested scopes, and app features that use each scope. Existing artifacts must be checked against these requirements and the current production UI before reuse. [Demo video requirements](https://support.google.com/cloud/answer/13804565).

The implementation already has Ads OAuth/customer discovery, Google Business Profile endpoints and YouTube upload code. Focused tests and production build pass locally. This does not prove API enablement, account authorization or live provider acceptance.


## Deferred

- Google’s approval outcomes, which depend on external review.
