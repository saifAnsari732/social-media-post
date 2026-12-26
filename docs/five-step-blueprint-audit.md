# Five-step blueprint audit

Reviewed 19 December 2026 against the master product blueprint and repository. Status describes local implementation and test evidence. Production provider acceptance requires separate live checks.

| Step | Status | Evidence | Remaining gaps or checks |
|---|---|---|---|
| 1. Core SaaS and dashboard | Partial | Firebase signup, OTP, Google sign-in, session binding and revocation tested in emulator; MongoDB workspace isolation, roles, invitations, business profile and dashboard routes present. | Verify production Firebase/SMTP, Google consent and actual workspace isolation. Full subscription lifecycle and historical dashboard comparisons need validation. |
| 2. Social and creative | Partial | Composer, calendar, media, inbox, comments, scheduled jobs and content safety modules present. Tests cover scheduling claims, platform connection checks, media provenance, brand references, scan credits and edits. | Verify real OAuth, publishing, delivery, webhooks and media storage per channel. Daily Vercel cron entries cannot guarantee minute-level delivery. Copyright and AI scores are indicators and require licensed sources or provider evidence. |
| 3. AI marketing | Partial | Business context, Gemini research, agent runs, campaign plans, approval and credit reservations present. Dashboard smoke checks AI marketing page. | Verify live Gemini grounding, scheduled research and real credit consumption. Validate cost accounting and generated outputs per workspace. |
| 4. Ads and leads | Partial | Paused Google Search campaign payloads, lead forms, Meta builders, CRM, CSV and lead automation present. Tests cover provider request construction, workspace isolation and lead processing. | Confirm Google Ads developer access, Meta permissions, GMB access, paused campaign acceptance and real lead ingestion. Billing and audience management need live provider validation. |
| 5. Analytics and operations | Partial | Analytics summaries, unavailable metric states, automation, Razorpay signature handling, admin role controls and credit policies present. | Verify historical comparisons, end-to-end billing and refunds, live analytics sync, AI cost ledger and production scheduler. Unknown metrics remain unavailable. |

## Verification performed

### Implemented in the latest pass

- Billing status uses current plan expiry and state, with a shared SSR/API policy. Quarterly purchases now use 90 days.
- Analytics period selection filters published posts, compares available metrics to the previous period and derives the UTC posting heatmap from stored timestamps.
- An optional supervised cron worker polls protected social, ad lead and lead automation jobs every five minutes and marketing hourly. Deployment and monitoring of the worker remain necessary.

- Production Next.js build passed.
- Node test suite passed 74 of 82 tests, with 8 skipped. Live security and payment tests require an isolated configured server.
- Social suite passed 10 tests with 3 MongoDB tests skipped in that invocation.
- Firebase Auth emulator and isolated MongoDB suite passed 3 authentication tests and 4 MongoDB tests.
- HTTP smoke passed public routes, unauthorized API rejection, origin checks and missing-storage handling.
- Authenticated development smoke passed dashboard route responses, business profile, CRM writes, lead automation and workspace isolation using development storage.
- Headless Chrome smoke passed dashboard and marketing page rendering, mobile navigation, CRM submission and follow-ups, campaign drafts, calendar views and scheduling rejection. It uses development storage.
- Production read-only HTTP checks returned 200 for signup and dashboard page shells, and 401 for unauthenticated marketing and cron APIs. Firebase configuration reported enabled and Admin configured for kisan-app-495111. These flags do not establish successful live authentication or provider delivery.

## Production verification checklist

### Latest production connectivity check

- Firebase Admin successfully completed a read-only Auth API request. SMTP authenticated successfully without sending mail. These checks do not establish end-to-end OTP delivery or Google sign-in.
- The production dispatch health endpoint authenticated successfully and MongoDB was available. The check reported zero due jobs at the time. A continuously supervised worker and a controlled scheduled delivery still need verification.
- Google Ads, ImageKit, Razorpay webhook and Meta webhook configuration checks reported incomplete. Provider credentials and matching webhook configuration must be supplied before live acceptance can be established.
- The requested signup OTP attempt for an existing account returned HTTP 409 and sent no email. Use a dedicated unregistered test address to verify signup delivery and code entry.
- New Google Ads lead forms now include a workspace/customer-scoped webhook. Invalid-key rejection and duplicate delivery passed isolated tests. Live Google delivery remains unverified.
- Meta Page webhook handling now supports leadgen at `/api/webhook/facebook` alongside existing Page events. Use Ad Leads → Manage webhooks to subscribe an authorized Page after configuring the Meta app's Page callback and `META_WEBHOOK_VERIFY_TOKEN`. Reconnect Meta Ads for `pages_manage_metadata` and `leads_retrieval` if needed. Meta app review and Page permissions remain provider-controlled.
- Both provider webhook paths and scheduled/manual lead sync import into CRM with deterministic source IDs and enqueue existing lead automation rules. Google webhook and polling identifiers can differ, so cross-delivery deduplication between those two mechanisms is not guaranteed.
- Google Ads API access levels are managed by the OAuth/service-account Cloud project following the developer-token sunset. Check the [Google Ads API Overview](https://console.cloud.google.com/google/ads-apis/overview) for production access. A developer token is optional under the [current Google guidance](https://developers.google.com/google-ads/api/docs/api-policy/developer-token).
- The production readiness endpoint is protected by the dispatch secret and returns configuration status only. It does not send messages or create campaigns.

1. Verify Firebase email and Google login, OTP delivery, password reset and session revocation with a dedicated test account.
2. Connect each authorized social account and verify a controlled scheduled post reaches the provider. Check dispatch frequency and retry logs.
3. Verify Gemini research with approved business context and reconcile credits.
4. Create a paused test campaign with an authorized Ads account and verify lead ingestion and CRM attribution.
5. Check live metrics, billing webhook signatures and idempotency, admin permissions and scheduled automation.

PostgreSQL and Redis are not required. MongoDB stores application data and Firebase handles customer identity. See [setup](firebase-mongodb.md) for configuration.
