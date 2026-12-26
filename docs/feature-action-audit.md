# Feature action audit

This map follows representative UI actions to their server and storage/provider paths.
PASS refers to the listed local evidence only. It does not certify every conditional
control or live provider behavior.

| Area | UI → API → data/provider | Evidence |
| --- | --- | --- |
| Identity | Login/signup → `/api/auth` → Firebase and MongoDB sessions | PASS emulator and security HTTP tests |
| Workspace/team | Team settings → `/api/workspace-team` → scoped memberships | PASS isolated multi-workspace tests |
| Channels | Accounts/social → `/api/auth`, `/api/social`, `/api/accounts` → encrypted tokens | PASS mocked discovery and scoped disconnect; live consent NOT VERIFIED |
| Meta inbox | Social inbox → `/api/social`, `/api/conversations` → signed webhooks and MongoDB | PASS isolated webhook and message-window checks; live replies NOT VERIFIED |
| Comments | Comments → `/api/comments`, `/api/social` → Meta Graph and scoped records | PASS mocked sync and isolated HTTP checks; live moderation NOT VERIFIED |
| Publishing/calendar | Composer/calendar → `/api/post` → scoped posts, worker and channel adapters | PASS draft, schedule rejection, lease and browser handoff; live delivery NOT VERIFIED |
| Media | Library → `/api/media` → ImageKit intent and MongoDB metadata | PASS metadata, pagination, isolation and composer handoff; live upload NOT VERIFIED |
| Templates | Library → `/api/templates` → workspace-scoped MongoDB records → composer | PASS browser handoff; isolated create, idempotency, export and cross-tenant checks |
| Analytics | Analytics → `/api/analytics` → stored publication metrics | PASS period/availability tests; live provider metrics NOT VERIFIED |
| Rules | Rules → `/api/rules` → scoped rule records | PASS isolated create/update and tenant checks; live execution NOT VERIFIED |
| AI | Settings/composer → `/api/ai-providers`, `/api/ai-revise`, `/api/ai-stream` → encrypted keys and adapters | PASS mocked adapters and isolated key tests; live model access NOT VERIFIED |
| AI marketing | Marketing hub → `/api/marketing` → brand context, research and plans | PASS mocked research and browser rendering; live grounding NOT VERIFIED |
| Meta Ads | Ads → `/api/ads`, `/api/meta-lead-forms`, `/api/meta-lead-ads` → Meta API | PASS payload tests; app review and live leads NOT VERIFIED |
| Google Ads | Google Ads → `/api/google-ads` → Google Ads API | PASS payload and federation tests; developer access and live campaign NOT VERIFIED |
| Leads/CRM | Ad leads and CRM → `/api/ad-leads`, `/api/marketing`, `/api/lead-automation` → scoped leads and jobs | PASS isolated lead automation and browser CRM follow-up |
| Business Profile | GMB → `/api/gmb` → Google Business Profile and sync jobs | PASS mocked API and isolated checks; live permissions NOT VERIFIED |
| Content safety | Scanner → `/api/content-safety` → scan jobs and credit ledger | PASS local media, provenance and credit tests; live scanner services NOT VERIFIED |
| Billing | Billing → `/api/razorpay`, `/api/billing`, `/api/webhook/razorpay` → signed events and subscriptions | PASS isolated signature, replay and refund checks; live payments NOT VERIFIED |
| Coupons/invoices | Admin → `/api/admin/coupons`, `/api/admin/subscriptions` → authorized records | PASS isolated billing checks; real invoice email NOT VERIFIED |
| Administration | Admin/super-admin → `/api/admin`, `/api/super-admin` → server-verified platform roles | PASS security tests and privileged browser navigation |
| Settings/audit | Settings and webhook logs → `/api/settings`, `/api/webhook-logs` → scoped settings/logs | PASS route smoke; all conditional controls NOT VERIFIED |

Run `node tests/deep-audit-mongo.mjs` against an isolated temporary MongoDB and the
production build. Set `POSTFLY_BUILD_DIR` when using a separate build directory.
The test creates and removes its own database. The [delivery report](phase-13-delivery.md)
records the remaining deployment and live verification requirements.
