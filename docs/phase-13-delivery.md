# Postflyr implementation and verification

## Architecture and data flow

- Firebase authenticates the customer. The application verifies the identity and issues
  its own session. Workspace membership, roles and trial/subscription access are checked
  on the server before workspace operations.
- Next.js pages call scoped APIs. MongoDB stores workspaces, drafts, leads, provider
  settings and job state. Provider credentials are encrypted server-side.
- OAuth redirects return to server callbacks, which bind state to the initiating
  workspace and exchange authorization codes. Provider scopes and destination health
  must be checked before publishing.
- The composer sends approved context to the selected AI adapter. Optional fallback
  requires workspace consent. Suggestions remain editable before saving or publishing.
- Scheduled posts are claimed by workers using leases. Dispatch checks destination
  results and records failures or uncertain outcomes. A supervised worker is required
  for timely delivery.
- Signed provider webhooks enter the social job pipeline. Sync writes scoped
  conversations and comments; lead imports feed CRM and follow-up automation.
- ImageKit receives media uploads. The server verifies the upload against a workspace
  intent and stores library metadata in MongoDB.
- Razorpay verification and webhooks update subscription access. The shared policy
  enforces the five-day trial and paid access on both pages and APIs.

## UI

Shared Inter and Plus Jakarta Sans typography, white surfaces, slate text, blue actions,
consistent focus states and responsive grouped navigation are defined in
`app/globals.css` and `components/layout`. The dashboard, channel, inbox, publishing,
calendar, media, analytics, AI, ads, CRM, business, team, billing and settings screens
were exercised in isolated Chrome. See the [UI QA report](phase-13-ui-qa.md) for
screenshots and limits.

## Verification

| Check | Result |
| --- | --- |
| Next.js production build | PASS |
| Social and AI adapter unit tests | PASS |
| Isolated MongoDB security, workspace, trial and scheduling tests | PASS |
| Firebase Auth emulator | PASS in the earlier verification pass |
| Chrome responsive layout, 360–1920 px | PASS |
| CRM create/update, calendar handoff, media handoff, schedule rejection | PASS |
| Live provider OAuth, publishing, inbox delivery and lead capture | NOT VERIFIED |
| Live payment, email and ImageKit upload | NOT VERIFIED |
| Full screen-reader audit and all conditional button states | NOT VERIFIED |

The Meta disconnect path now removes the linked publisher representation and vice versa.
The isolated HTTP regression checks both paths and preserves other workspaces.
The deep MongoDB audit also passed social sync, signed webhook, billing and tenant checks.
Super Admin navigation and AI credits were tested with a temporary administrator.
The legacy Admin page now checks the server identity. Its former tenant impersonation
control only changed browser storage and was removed. Authorized membership remains
necessary to access a workspace.

## Deployment

Use the [configuration and readiness guide](production-readiness.md),
[Firebase setup](firebase-mongodb.md), and [provider matrix](provider-integration-matrix.md).
Set production secrets securely, run the additive index migration and deploy a monitored
worker with the required dispatch configuration. Test with authorized accounts before
enabling live publication or billing. Preserve database backups and encryption keys for
rollback. No production publishing or payment was performed in this verification.

The [file inventory](workspace-change-inventory.md) includes changes already present in
the workspace. Review them before committing.

The [feature action audit](feature-action-audit.md) maps the main workflows to their
APIs and records the scope of local evidence.

## Analytics follow-up

The analytics screen now offers suggested posting windows using synced Facebook
and Instagram likes and comments per post. Recommendations require observations
on three distinct UTC dates per window and link to the composer with a proposed
local schedule. The user must still choose accounts and explicitly schedule.
Missing metrics produce an empty state. The sample is capped at 5,000 recent
posts and the UI discloses the cap. Run the additive social index migration
before deploying to support the tenant-scoped query.
