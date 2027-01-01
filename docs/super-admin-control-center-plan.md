# Postflyr super admin control center

Super admins need a professional dashboard with separate pages for platform operations. They should be able to find and use controls for clients, organizations, integrations, security, AI credits and system health.

## In scope

- Replace the current tab-based super admin screen with separate pages and persistent sidebar navigation.
- Give each page a clear header, relevant metrics, searchable records and visible actions.
- Expose existing controls for inspecting, suspending, blocking and deleting eligible clients, including the current deletion preview and typed confirmation.
- Cover organization management, integrations, AI credit policy, security events and platform health.
- Audit each visible control against its API route and role checks, then repair incomplete flows.
- Apply one responsive visual system with consistent type, color, spacing, cards, tables, forms and feedback.

## Current implementation

- `app/super-admin/page.jsx` contains overview, users, organizations, integrations and security as tabs. AI credits has a separate page.
- `components/admin/DeleteClientDialog.jsx` contains a deletion preview and confirmation. Its button appears in the Users table for eligible clients.
- `app/api/super-admin/` contains dedicated routes for overview, users, organizations, integrations, security, Firebase status and AI credits.
- The current layout mixes many metrics with service details. The screenshot shows a Firebase Realtime Database failure prominently, making the overall screen difficult to scan.

## Proposed page structure

1. Overview shows key operational metrics, alerts and links to action pages.
2. Clients & users shows search, filters, account details, access actions and client deletion.
3. Organizations shows workspace ownership, plans, limits, exports and organization actions.
4. Integrations shows provider configuration, connectivity and safe diagnostics.
5. Security shows access events, sessions, blocks and audit history.
6. AI credits shows policy, limits and usage.
7. System health shows database, jobs, webhooks and service status.

## Delivery order

1. Map every current UI action to an API and verify access controls.
2. Create a shared admin shell and separate routes without changing stored data.
3. Move existing actions into their corresponding pages and make client deletion easy to find.
4. Apply the visual system across desktop, tablet and mobile.
5. Verify navigation, role restrictions, error states and client deletion against isolated data.

## Decision

- Super admins get platform wide controls. Support, billing and security administrators retain their narrower permissions.
