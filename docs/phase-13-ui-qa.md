# Phase 13 dashboard design and QA

## Design system

The dashboard uses Inter for interface text and Plus Jakarta Sans for headings, with
white surfaces, slate text, restrained blue accents, consistent borders, rounded cards,
visible focus treatment and compact navigation. Shared styles live in `app/globals.css`.
`components/layout/Sidebar.jsx`, `DashboardShell.jsx` and `WorkspaceBreadcrumbs.jsx`
provide grouped navigation, active routes and responsive navigation. The overview in
`app/(dashboard)/dashboard` and `components/dashboard` uses workspace data and explicit
loading, empty and disconnected states.

## Coverage

The route smoke test covers accounts, social workspace, inbox, comments, posts, publisher,
calendar, media, analytics, rules, AI marketing and assistant, Meta Ads, Google Ads, ad leads,
CRM, Google Business, business profile, content safety, team, billing, settings, profile,
templates and lead automation. Onboarding and the dashboard are also checked.
The dashboard and route layouts were checked at 360, 768, 1024, 1440 and 1920 pixels.

The browser test exercises CRM create/update and reload, mobile navigation, calendar views,
draft creation, date handoff and rejected scheduling. It checks page overflow, font loading
and uncaught browser errors. These checks do not establish full WCAG compliance or every
provider-dependent button action. Keyboard and screen-reader review of all dialogs remains open.

Calendar, connection, media preview, invoice, Google Business confirmation and trial
dialogs now manage focus and keyboard containment. The Chrome smoke test checks
calendar initial focus, Shift+Tab containment and Escape dismissal. Other inline
dialogs still need individual keyboard and screen-reader review.

## Screenshots

Local isolated test data is used in the [desktop](../phase13-review-1440.png) and
[mobile](../phase13-review-360.png) screenshots. No baseline before screenshots were captured.

The [control inventory](phase13-control-inventory.json) records visible controls on 25
routes in one isolated browser state. It is not an exhaustive interaction test. The
source-level check `node tests/audit-controls.mjs` flags buttons without an explicit
handler or submit type for review. The media library now persists verified ImageKit
assets per workspace, supports pagination and passes selected media into a new composer.
Live ImageKit uploads and screen-reader testing remain unverified.

## Verification

Production build, isolated MongoDB security and workspace tests, Firebase Auth emulator tests,
and the full Chrome smoke suite passed. Provider publishing, external OAuth consent,
real email delivery and paid billing require authorized live accounts and remain unverified.
See [production readiness](production-readiness.md) for deployment requirements.
