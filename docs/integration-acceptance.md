# Postflyr integration acceptance

## Verification on 2027-01-01

Postflyr serves a Next.js dashboard and route handlers. Firebase Auth handles identity, MongoDB stores sessions, OTP proofs, workspace records and delivery jobs. Vercel runs the HTTP endpoints. A separate worker can poll them. A successful readiness probe does not establish worker uptime.

- PASS in production — redeployed the existing release with Resend and the approved Postflyr sender on techmine.online. Resend reported delivered with the expected sender at 07:08 UTC. After the isolated code release, a second signup request also reached the verification screen and Resend confirmed delivery at 07:27 UTC. This sender applies to other transactional mail through lib/email.js too. FAIL for the legacy SMTP login. BLOCKED for recipient confirmation and a fresh live client session.
- PASS in production — tests/production-health.mjs reported MongoDB available, Firebase Admin verified for kisan-app-495111 and authenticated dispatch with zero due posts. social/scheduled-worker.mjs --check independently verified the bearer credential. The earlier 503 involved MongoServerSelectionError. Its infrastructure trigger remains unknown. Local Firebase targets a different project.
- PASS for production configuration — SCHEDULE_DISPATCH_SECRET and RAZORPAY_WEBHOOK_SECRET are configured. An empty signed payload passed signature verification and returned HTTP 400 for the missing event name as expected. The Razorpay SDK used a live merchant key ID matched to Vercel. The API returned exactly one enabled Postflyr callback with six enabled events (payment.authorized, payment.failed, payment.captured, order.paid, refund.created, refund.processed). No other callback was edited. Actual provider payment and refund delivery remain NOT VERIFIED. No customer was charged.
- PASS — tests/dashboard-browser-smoke.mjs used isolated Edge, signup API session and temporary MongoDB. Dashboard widths, CRM submission, follow-ups, draft/calendar and admin controls passed. Ads and GMB page rendering did not involve a connected customer.
- PASS — tests/mongo-recovery.test.mjs demonstrates a shared failed attempt followed by a successful connection. lib/mongodb.js now clears a rejected connection so subsequent requests can retry. This cannot restore connectivity to an unavailable server.
- PASS — Firebase emulator tested signup OTP replay prevention, Google session creation and client cleanup. tests/meta-lead-pipeline.test.mjs tested encrypted CRM ingestion in isolation.
- BLOCKED — Meta for Developers requested sign-in. Google Business Profile Manager listed zero businesses. The Postflyr Google Ads manager table listed zero linked accounts. A separate Ads account showed setup in progress. YouTube Studio opened the channel dashboard. These checks did not grant Postflyr access to those accounts.

## Verification scope

The production configuration checks above are separate from the following tests against local data. External provider responses in isolated tests are fixtures. The tests did not run ads, charge a card, send social messages or publish any public posts.

| Check | Result | Evidence |
|---|---|---|
| Next.js production build | PASS | npm run build compiled and generated 69 static pages |
| JavaScript suite | PASS for 181 tests, 16 skipped, zero failed | node --test tests/*.test.mjs social/tests/*.test.mjs |
| Authentication and billing | PASS in isolation | npm run test:firebase and npm run test:integration. The emulator seeds a code. tests/otp-delivery.test.mjs separately tests sender selection, ambiguous responses, SMTP fallback and concurrent sends against temporary MongoDB |
| Webhook and CRM | PASS in isolation | tests/deep-audit-mongo.mjs verifies raw signatures, durable enqueue, authorized cron execution, a failed connection, attribution, recovery after an interrupted import, no duplicates and workspace isolation |
| GMB, social and scheduling | PASS in isolation | tests/gmb-mongo-e2e.mjs and tests/audit-fixes-e2e.mjs verify access controls, sync, failures and retries. tests/deep-audit-mongo.mjs covers a scheduled mock dispatch and Razorpay refund handling |

## Code and remaining checks

Vercel promoted dpl_3xK8e9Ah7gqK5YddDLJPsp3GxrAr, based on 0962dd03d04e33cab03e06568fb15dbf002fc75e with only the seven files below. The previous deployment with the new sender was dpl_AhJoqVxzdEwUmZDMpnFdUkpU3ZC6. The live health check reported emailTransport=resend after promotion. The CLI-created temporary automation entry was revoked and deployment protection was verified. Keep the local patch in the next source release to avoid reverting this direct deployment.

The targeted production patch contains lib/mongodb.js, lib/email.js, lib/otpDispatch.mjs, lib/firebaseOtp.js, app/api/auth/firebase/route.js, components/auth/TechmineAuthScreen.jsx and app/api/health/readiness/route.js. It clears failed connection attempts, checks the provider receipt, bounds send times, preserves existing codes after a failed resend and guards against stale Firebase identity updates. OTP codes are excluded from new subject lines. The email transport in readiness identifies the selected route. It cannot verify delivery itself.

The local Meta changes are separate. lib/metaLeadWebhook.mjs, lib/metaLeadImport.mjs, lib/adLeadSync.js, app/api/meta-lead-forms/route.js, app/api/meta-lead-webhooks/route.js and components/MetaLeadWebhookPanel.jsx keep functioning connections available during partial failures, warn about incomplete discovery, skip paused forms and recheck changed form preferences. tests/release-provider-mock.cjs provides synthetic campaign identifiers.

Google Ads OAuth settings and ImageKit were present on the live readiness endpoint. Google Ads project access remains NOT VERIFIED and service-account federation was not fully configured. The group checked in app/api/health/readiness/route.js is GOOGLE_ADS_WIF_ORGANIZATION, GOOGLE_ADS_WIF_OPERATOR, GOOGLE_ADS_WIF_CUSTOMER, GOOGLE_ADS_WIF_AUDIENCE, GOOGLE_ADS_WIF_SERVICE_ACCOUNT and GOOGLE_ADS_WIF_PROJECT_ID. The response does not say which individual values are absent. Do not switch identity projects or expose secrets in diagnostics.

| Meta capability | Permissions to check with an external tenant | Status |
|---|---|---|
| Page discovery and posting | pages_show_list, pages_read_engagement, pages_manage_posts | NOT VERIFIED |
| Lead delivery | pages_manage_metadata, leads_retrieval, Page leadgen subscription | BLOCKED at sign-in |
| Campaign attribution and management | ads_read, ads_management | NOT VERIFIED |
| Instagram and messaging | instagram_basic, instagram_content_publish, instagram_manage_messages, pages_messaging | NOT VERIFIED |
| Moderation | pages_manage_engagement, instagram_manage_comments | NOT VERIFIED |

| Workflow | Evidence | Live acceptance |
|---|---|---|
| Workspace and access | tests/isolated-mongo.mjs runs registration, session, trial, team and deletion checks against temporary MongoDB. Firebase requires a separate emulator run. | NOT VERIFIED for a fresh production tenant |
| Meta login and assets | app/api/auth/connect and callback handle channel OAuth. lib/social/services.mjs handles the separate social flow. lib/social/meta.mjs defines feature scopes. | BLOCKED pending external client session, asset grants and current approval evidence |
| Lead capture | components/MetaLeadWebhookPanel.jsx → app/api/meta-lead-webhooks → lib/metaLeadWebhook.mjs checks Page fields before persisting meta_lead_page_links. app/api/webhook/facebook → lib/metaLeadQueue.mjs → meta_lead_jobs → meta_ads_leads and crm_leads. | PASS for isolated queue, deduplication, CRM mapping and subscription tests. BLOCKED for actual Page and Instant Form delivery |
| Social events | app/api/webhook/instagram and facebook use lib/social/legacyMetaWebhook.js. The combined app/api/webhook/meta endpoint is separate. | NOT VERIFIED for real messages, comments, replies or publishing |
| Google Ads | app/api/google-ads/[action] handles accounts, form-campaigns, create-lead-form, create-campaign and sync-leads. app/api/google-lead-webhook/[organizationId]/[customer] is customer specific. | NOT VERIFIED for authorized customer, attribution, costs or lead delivery |
| Business Profile | app/api/gmb/route.js includes existing location search, validation, creation, verification, reviews, posts, performance and notification settings. lib/gmbSync.mjs refreshes credentials. | BLOCKED pending project access, quota and eligible managed location. Pub/Sub delivery NOT VERIFIED |
| YouTube | lib/platforms/youtube.js and deletePostFromPlatform.js use paired credentials for refresh. | NOT VERIFIED for channel selection and upload |
| AI and scheduling | tests/ai-providers-http.test.mjs and tests/scheduled-publishing.test.mjs exercise local behavior. | NOT VERIFIED for real generation, draft and timed delivery |
| Workers | lib/runSyncQueues.mjs isolates thrown job errors in social/worker.mjs and app/api/cron/social. Failed queues stop for this cycle and the cron reports HTTP 503. | PASS for simulated failure isolation. NOT VERIFIED for live process uptime, hung requests or provider retries |

## Setup and verification

1. Run the production build, then npm run test:integration with an isolated database. Use npm run test:firebase separately with the Firebase emulator. Run node social/migrate.mjs against the intended deployment database before enabling consumers. Use a reviewed deployment and check Super Admin → Integrations. app/api/super-admin/integrations returns names of missing settings only. Presence does not establish key validity.
2. Register the HTTPS domain and exact redirect paths shown by the diagnostic panel. Also check SOCIAL_META_REDIRECT_URI for /api/social/oauth/callback. Check any custom redirect overrides against the actual authorization request. Keep the Meta privacy, terms and deletion URLs public. Review app roles, business verification and Advanced Access in the provider console.
3. For Facebook use /api/webhook/facebook with META_WEBHOOK_VERIFY_TOKEN. Instagram uses /api/webhook/instagram with INSTAGRAM_WEBHOOK_VERIFY_TOKEN or the Facebook token if unset. Validate META_APP_SECRET against the sending app. For the combined route use SOCIAL_WEBHOOK_VERIFY_TOKEN or the Meta fallback. Avoid duplicate routing of the same events. Configure Instagram in the product matching the actual login flow.
4. Inspect the permissions requested in app/api/auth/connect/[provider]/route.js and lib/social/meta.mjs. Record granted scopes and target asset IDs for an external user. Test pages_show_list and pages_read_engagement through Page selection. Test pages_manage_metadata through subscribed_apps and leads_retrieval through a chosen form. Check ads_read with account reports and ads_management with a paused campaign only. For social, check pages_messaging and instagram_manage_messages with an inbound test message, pages_manage_engagement and instagram_manage_comments with a test comment. Check pages_manage_posts and instagram_content_publish separately. These are code checks to perform, not a statement of current approval.
5. Record a new client from sign-in through Page selection, form selection and subscription readback. Submit one authorized test lead. Confirm one record in that workspace, correct campaign identifiers when present, assignment, follow-up and sync history. Replay the delivery and check for duplicates and cross-workspace leakage. Hide personal information and tokens. Compare docs/meta-ads-review-draft.md with current review status before submission.
6. In Google Cloud check consent branding, scopes, authorized domains, callbacks, enabled APIs and quotas. Verify [Google Ads OAuth](https://developers.google.com/google-ads/api/docs/oauth/overview), actual project access and customer linkage independently. Check [Business Profile prerequisites](https://developers.google.com/my-business/content/prereqs) before location changes. Use an authorized existing listing first. For notifications verify topic IAM, subscription and actual delivery separately. Record consent and each requested scope in use for review.
7. vercel.json schedules daily jobs. For shorter intervals supervise npm run cron:worker with CRON_WORKER_ORIGIN and CRON_SECRET, or supervise npm run social:worker for direct queue processing. Check scheduled publishing separately with npm run social:schedule and SCHEDULE_DISPATCH_SECRET. Monitor 503 responses, queue age and dead letters.

## Limits

The complete endpoint/version/rate-limit inventory, every dashboard interaction, provider review submissions and live scenarios A–E remain NOT VERIFIED. Review docs/provider-integration-matrix.md before a broader release. No push to main was performed.

## Google integration follow-up — 2027-01-01

The approved implementation scope prioritizes enabling and connecting Google Ads API, Business Profile APIs and YouTube Data API v3 to Postflyr. OAuth verification media is for an unlisted demo only. The project explicitly excludes ad spend, public video publication and pushes to main.

- Local verification: 61 focused Google Ads, federation, Business Profile, Google lead webhook, YouTube connection and Razorpay tests passed with zero failures. One Razorpay live-provider test was skipped. `npm run build` completed successfully and generated 69 static pages.
- Code inspection: the existing source already implements Google Ads OAuth and customer discovery, Business Profile operations and YouTube resumable uploads. Existing workspace diffs include OAuth client matching, API error wording and Ads connection-state UI changes. These were pre-existing changes and were not attributed to this pass.
- Live Google state: NOT VERIFIED. Browser access was unavailable and direct production DNS lookup failed in this environment. No Google API was enabled, no provider connection was created, and no video was uploaded or submitted.
- Google Ads: current Google documentation assigns API access levels to the Cloud project owning the OAuth client or service account. The production Ads client project must be identified before enabling Ads API or applying for access.
- Business Profile: Google requires project access approval before API use, and API access does not grant access to any listing. Current official prerequisites require an active verified profile managed for 60+ days and an associated business website.
- YouTube: current official guidance allows unlisted uploads within default quota from unverified API projects. An OAuth verification demo still must show the full consent flow, exact scopes and the app features using them. Existing OAuth draft media has not been checked against the current workflow.
- No API configuration, OAuth review or public-facing content was changed. No push to main was performed.

Official references checked on 2027-01-01: [Google Ads OAuth](https://developers.google.com/google-ads/api/docs/oauth/overview), [Google Ads access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [Business Profile prerequisites](https://developers.google.com/my-business/content/prereqs), [YouTube quota and audits](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits), and [OAuth demo video requirements](https://support.google.com/cloud/answer/13804565).
