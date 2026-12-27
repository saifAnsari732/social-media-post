# Postflyr release verification · 27 December 2026

**Hold general client rollout.** The isolated release passed the checks below. Production signup routing works. Payment reconciliation, background delivery and third-party account access still need evidence. No live posts, messages, ad spend or payments were initiated.

[52 page files, 83 API handlers and changed files](routes.md) · Candidate 84b3e91 on main. The final test-only change checks redaction independently from actual deletion counts.

PASS applies only to the stated test. FAIL means a check returned an unexpected result. BLOCKED means a required service or credential was unavailable. NOT VERIFIED means there is insufficient evidence.

## Feature evidence

| Area | Result | Evidence and correction | Live status |
| --- | --- | --- | --- |
| 1. Route audit | PASS | Inventory above. Fixed /register returning 404 in middleware.js | PASS on production. Both /register and /signup redirect with 307 to /firebase-login?mode=signup which returns 200 |
| 2. Registration and onboarding | PASS | Firebase emulator tested single-use OTP, Google session, disabled users and refresh. tests/dashboard-browser-smoke.mjs checked onboarding skip and reload | NOT VERIFIED for fresh production email delivery, Google consent and first workspace creation in one session |
| 3. Facebook and Instagram | PASS | app/api/webhook/{facebook,instagram,meta} and lib/social/webhookLease.mjs scope deliveries and recover expired claims in isolated tests | BLOCKED for external subscription verification. Meta app credentials alone do not confirm [Page subscription](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/) or review |
| YouTube, LinkedIn, X, Threads | NOT VERIFIED | No live upload or callback proof. Check [YouTube upload](https://developers.google.com/youtube/v3/docs/videos/insert), [LinkedIn posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) and [X create post](https://docs.x.com/x-api/posts/create-post) against authorized account grants | NOT VERIFIED including Threads permissions |
| Pinterest | BLOCKED | PINTEREST_CLIENT_SECRET absent from production inventory | BLOCKED for [pin creation](https://developers.pinterest.com/docs/api/v5/pins-create/) |
| 4. Meta inbox and comments | PASS | tests/deep-audit-mongo.mjs tested signed fixtures, same Page in separate workspaces, message echoes, comments and reply window. lib/automation/reply-sender.js restricts automated replies | NOT VERIFIED for provider delivery or actual messaging window enforcement |
| 5. Business Profile | PASS | lib/gmbPostTargets.mjs, lib/gmbSync.mjs, lib/platforms/gmb.js and app/api/post preserve selected locations and reject ambiguous targets. tests/gmb-mongo-e2e.mjs covers 403, retry, reviews and account isolation | BLOCKED pending [project access](https://developers.google.com/my-business/content/prereqs) and account permissions. A simulated 403 recovery does not prove production access. [Location creation](https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations/create) and verification remain untested |
| 6. Client AI providers | PASS | lib/ai/requestGuard.mjs checks repeated request IDs and limits before credit use in generation, revision and chat. Integration tests exercised workspace selection with provider doubles | NOT VERIFIED for live keys, every model or grounded search. Legacy callers can omit request IDs |
| 7. Composer | PASS | app/(dashboard)/publisher/page.jsx and app/api/generate-content support hooks, CTA, keywords and alt text. Tested simulated AI to draft, failed media, manual edits, text scheduling and dispatch | NOT VERIFIED for external publishing and media upload |
| 8. Meta lead generation | PASS | lib/metaLeadWebhook.mjs and components/MetaLeadWebhookPanel.jsx check subscribed destinations and fresh Page access. Tested retries after CRM receipt loss and expired permissions. Local stop leaves other workspaces subscribed | BLOCKED for actual lead delivery, Advanced Access and campaign creation |
| Google Ads and lead distribution | PASS | app/api/google-lead-webhook and app/(dashboard)/ad-leads/page.jsx validate advertiser scope, filter managers and reset stale campaigns. Tested [Google lead webhook](https://developers.google.com/google-ads/webhook/docs/implementation) fixtures, CRM recovery and automation | BLOCKED for advertiser grant, paused campaign and real pull. Cross-source deduplication with different webhook and polling IDs remains NOT VERIFIED |
| CRM, templates, calendar and media | PASS | Browser exercised follow-up, notes, conversion, template and media transfer. lib/postMedia.mjs rejects failed and oversized downloads | PASS for ImageKit read and endpoint match only. NOT VERIFIED for writes |
| Billing and trial | PASS | tests/razorpay.test.mjs and deep audit tested capture, replay, refund, stale work and out-of-order events. Integration checked five-day cutoff | FAIL on production configuration. GET /api/webhook/razorpay reports configured=false. No live payment lifecycle |
| Analytics, reports, all plan gates and team actions | NOT VERIFIED | Page rendering sampled. No full comparison to provider metrics or exhaustive role-by-control verification | NOT VERIFIED |
| 9. Dashboard | PASS | WorkspaceOverview, publisher, ad-leads and webhook-logs use existing typography, grouped controls, explicit empty/error states, confirmation and labeled filters. Removed unsigned simulator from log UI. Checked non-admin denial, admin filters and refresh | NOT VERIFIED for full WCAG review, all device keyboards, real-user performance and every button |
| 10. Background sync | PASS | Concurrent dispatch requests produced one simulated publish and no repeat on another poll. app/api/cron/ad-leads checks billing. social/migrate.mjs exercised locally | FAIL for authenticated production dispatch probe with available credentials, HTTP 401. Actual worker uptime and timely delivery NOT VERIFIED |
| Scheduled marketing | NOT VERIFIED | Review app/api/cron/marketing/route.js and lib/marketingRuns.js before enabling. Separate marketing credits are reserved before workspace provider resolution. Expired-plan handling and client-key accounting require a dedicated check | NOT VERIFIED |
| 11. Tenant security | PASS | lib/security/tenant.js fixes mismatched deletion counters, limits legacy scope and redacts exports. Checked isolation, deletion, encrypted data and rotation with temporary records | NOT VERIFIED for production index rollout or independent penetration testing |
| 12–13. Build and regression | PASS | Results below, including retry recovery and test assertion repair | PASS for Vercel Ready and public routes only |

## Reproduction and results

Used a clean temporary release build without local production environment files. MongoDB ran in isolation. Firebase used the emulator. tests/release-provider-mock.cjs denies unknown outbound fetches in the deep audit. Counts overlap between suites.

- npm run build completed with 69 of 69 static pages.
- npm run social:test passed 10, skipped 4. The four gated cases ran in integration.
- node --test tests/*.test.mjs passed 147, skipped 11. Ten gated cases ran separately. C2PA CLI verification was unavailable.
- npm run test:integration passed 23. npm run test:firebase passed 8 including five Mongo checks.
- node tests/deep-audit-mongo.mjs passed after correcting deletion count mapping and checking the redacted audit field separately from stored data.
- node tests/gmb-mongo-e2e.mjs and node tests/encryption-rotation-mongo.mjs passed.
- node tests/audit-controls.mjs found no candidate dead buttons. This static scan can miss parsing failures and does not validate action results.
- BROWSER_SMOKE_ALL_PAGES=1 with node tests/dashboard-browser-smoke.mjs passed the 25-page selection at 360, 768, 1024, 1440 and 1920 pixels plus focused dashboard, logs and admin checks. The control scan found names for 492 controls. Only selected flows were clicked.

### Screenshots from local Chrome

[Desktop dashboard](overview-1440.png) · [Mobile dashboard](overview-360.png) · [Desktop leads](overview-leads-1440.png) · [Mobile leads](overview-leads-360.png). Synthetic workspace only. No matching before captures. The mobile leads subtitle can truncate.

## Release requirements

1. Configure the same dedicated signing secret in Razorpay and Vercel Production as RAZORPAY_WEBHOOK_SECRET, redeploy and verify a [signed test delivery](https://razorpay.com/docs/webhooks/validate-test/), replay and refund. Do not substitute the API key.
2. Align the worker and deployment dispatch secret securely. Check node social/scheduled-worker.mjs --check before starting the supervised npm run social:schedule process. The four daily entries in vercel.json do not perform scheduled post dispatch. Confirm protected readiness and a private test delivery. Review indexes and run npm run social:migrate on the intended database before rollout.
3. Verify the Meta challenge token configuration, Page permissions, subscribed fields and test lead receipt. Neither META_WEBHOOK_VERIFY_TOKEN nor SOCIAL_WEBHOOK_VERIFY_TOKEN appeared in the production inventory. Confirm Google Ads authorization for the target customer and [project access](https://developers.google.com/google-ads/api/docs/api-policy/developer-token). Dedicated Ads client secret and Ads service-account federation were not confirmed. A shared OAuth client must match its redirect configuration.
4. Production ImageKit public key, endpoint and private key settings were added and their names verified. Check a private upload and cleanup. Complete an actual [Firebase sign-in](https://firebase.google.com/docs/auth/admin/verify-id-tokens) and OTP round trip. Present configuration names do not establish account access. Do not share tokens or OTPs in the report.
