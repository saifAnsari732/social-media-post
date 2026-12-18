# Five-step blueprint audit

Reviewed 18 December 2026. This is a source and local-test assessment. Production provider acceptance has not been established.

| Step | Status | Implemented | Remaining verification or gaps |
|---|---|---|---|
| 1. Core SaaS | Partial | Firebase-first customer sign-in, Google popup, email verification and reset, Firebase MFA sign-in, application MFA and sessions, MongoDB organizations, invitations, role checks, structured business profile and dashboard overview | Live Firebase configuration and delivery, full subscription lifecycle, secondary-workspace support for legacy modules and complete dashboard comparisons |
| 2. Social and creative | Partial | Composer, publishing, media, Meta inbox and comments, MongoDB social jobs, calendar views and filters, drag-and-drop confirmation, bulk scheduling and date handoff | Live OAuth, webhooks and publishing, real MongoDB schedule writes and dispatch, festival dates, calendar suggestions, creative formats and media management |
| 3. AI marketing | Partial | Approved business context, Gemini agent runs, grounded research, daily scheduling, history, editable campaign plans with approval and credit reservations | Live Gemini grounding, richer structured brand assets and provider cost accounting |
| 4. Ads and leads | Partial | Meta paused lead ad set, creative and ad builder, Google paused Search campaign with keywords and responsive ads, lead sync, encrypted CRM, assignments, follow-up dates, CSV import and export | Live provider permissions and acceptance, complete audience and billing management, automated follow-up notifications and full cross-provider reports |
| 5. Analytics and automation | Partial | Stored metrics or unavailable states, lead automation with follow-up and notifications, scheduled research and lead sync, admin agent credit policy and token usage | Full historical comparisons, unified AI cost ledger across all features, generalized workflow builder, billing lifecycle and performance coach validation |

## Verification

Run `npm run build`, `npm run social:test`, and `node --test tests/*.test.mjs`. After a production build, `node tests/http-smoke.mjs` starts an isolated local server and checks public routes, authorization, origin protection and missing storage behavior.

`node tests/dashboard-dev-smoke.mjs` checks authenticated page responses, business profile and CRM writes, workspace isolation, automation rule creation and selected API reads using the development-only in-memory store. It does not exercise real Firebase, MongoDB or provider APIs. Run development and production builds separately because Next.js shares its build directory.

Live Firebase, Meta, Google Ads, Google Business, YouTube and other channel acceptance tests require configured provider accounts. The optional MongoDB test requires a dedicated test deployment.

Run `node tests/dashboard-browser-smoke.mjs` with Chrome installed, or set `CHROME_PATH` to the executable. This isolated headless test uses development storage. It covers dashboard rendering, mobile navigation, CRM conversion and follow-ups, calendar drag-and-drop, rejection without durable storage and opening the publisher on a selected date. See `docs/firebase-mongodb.md` for setup and test instructions.

PostgreSQL and Redis are no longer required. Existing data in a previous social store needs a separate migration.
