# Postflyr production readiness

The guarded migration and isolated test procedure are documented in
[Encryption key rotation](encryption-rotation.md).

Audit date 2026-12-26. This is an engineering assessment, not a live provider certification.

## Architecture

Browser → Next.js dashboard → authenticated, permission-checked API → MongoDB workspace collections.
OAuth callbacks exchange authorization codes server-side and persist encrypted tokens. Social
webhooks validate signatures and enqueue work. The social worker handles retries and synchronization.
Scheduled publication requires the dispatch worker, shared secret and a reachable web origin.
Razorpay verification activates subscriptions. Firebase verifies identity and the application creates
its own session. AI requests resolve a workspace provider or the explicitly configured platform mode.

## Provider settings

Settings → API & AI offers OpenAI, Gemini and Claude. An integration manager can save, test,
replace and remove a key. Only key presence is returned to the browser. Select workspace mode
to use the selected key for composer and marketing requests. Feature selections can override the default for composer, marketing and streaming. Grounded research currently requires
Gemini. Optional workspace fallback requires explicit consent and is limited to eligible non-streaming requests. Existing workspaces without
an explicit selection retain their legacy Gemini composer behavior. Legacy keys can be adopted
by explicitly saving Gemini settings. Other existing AI features still use their legacy Gemini paths.

| Provider | Text | JSON | Streaming adapter | Grounded research | Live verification |
| --- | --- | --- | --- | --- | --- |
| OpenAI | Implemented | JSON object + application validation | Implemented | Not available | NOT VERIFIED |
| Gemini | Implemented | JSON MIME + application validation | Implemented | Existing Gemini search | NOT VERIFIED |
| Claude | Implemented | Prompt + application validation | Implemented | Not available | NOT VERIFIED |

Model selections are an allowlist, not proof of account entitlement. Run the connection test
with the intended key and model. Tests make a small provider request that may incur charges.
The streaming endpoint is `POST /api/ai-stream`. The composer supports an explicitly selected
JPEG, PNG or WebP image up to 3 MB for visual context. It is sent to the selected provider on
generation and is not stored by the composer. Save provider settings before using image context.
The shared adapters limit concurrent requests to three per workspace using expiring MongoDB
leases. Run the social migration to install the lease TTL index. Transient gateway responses
retry with bounded backoff, within the request deadline. Custom endpoints receive DNS checks
before requests. Completed non-streaming requests record available token counts and optional
estimated USD cost in `ai_execution_audit`. Set `AI_TOKEN_RATES_JSON` to operator-maintained
per-million-token rates keyed by `provider:model`, each with numeric `input` and `output`.
Unknown usage or rates remain null. Estimates exclude cached-token and other provider-specific
charges. Optional fallback requires an authorized workspace manager to explicitly consent to
the selected backup provider. It applies to non-streaming workspace-key requests after
gateway errors, with separate usage accounting. Managed Gemini, grounded research and streams
do not switch providers. Video input and streaming cost estimates remain pending.
The shared provider path supports an optional monthly request cap and counts attempts in UTC.
Legacy Gemini paths and connection tests do not count against this cap. Marketing also has a
separate credit policy. Composer suggestions can be reviewed, applied and undone without
overwriting subsequent manual edits. The optional creative brief supplies audience, objective,
language, keywords and offer details to generation.
Do not assume all AI endpoints use the new provider resolver.

## Configuration and rotation

Configure `DATABASE_URL`, Firebase authentication, session secrets, and a stable high-entropy
`ENCRYPTION_MASTER_KEY` on all relevant services. Platform Gemini requires `GEMINI_API_KEY`.
See `.env.example` and [social deployment](../social/README.md) for provider variables.
Never commit keys. Back up encrypted data and the old key securely before rotating.
Set the new active `ENCRYPTION_KEY_ID` and master key, retain the previous key in
`ENCRYPTION_LEGACY_KEYS`, then migrate ciphertext under controlled maintenance.
Verify reads and rollback before retiring the old key. A migration for all secret collections
must be validated before removing legacy keys.

The scheduled worker uses `SCHEDULE_DISPATCH_SECRET` and `SCHEDULE_DISPATCH_ORIGIN`.
Run `npm run social:schedule` under a supervisor. The daily Vercel crons in
`vercel.json` cannot provide minute-level dispatch. Run and monitor the social worker for
webhook processing and retry recovery. Verify provider app reviews, redirect URIs and quotas
before onboarding external clients.

## Channel matrix

| Channel | Code path | Live verification |
| --- | --- | --- |
| Facebook / Instagram | OAuth, linked account discovery, publishing, Meta inbox and comments | NOT VERIFIED |
| YouTube | Google OAuth, video upload | NOT VERIFIED |
| Threads | OAuth and publishing | NOT VERIFIED |
| LinkedIn | OAuth and publishing | NOT VERIFIED |
| X | OAuth and publishing | NOT VERIFIED |
| Pinterest | OAuth and publishing | NOT VERIFIED |
| TikTok | Retired; preserve history | N/A |

Reachability does not prove publishing permission. Check the actual destination, permissions,
media constraints and provider confirmation. For unconfirmed publication, inspect the provider
before retrying. Meta messaging windows and permissions apply. Live Meta inbox and comment
delivery require approved apps and authorized test Pages and accounts.

## Verification

| Check | Result |
| --- | --- |
| Production build | PASS |
| Provider adapter mocked tests | PASS |
| AI key encryption, cross-workspace isolation and origin rejection against isolated MongoDB | PASS |
| Social tests without MongoDB | PASS with 3 skipped |
| Isolated MongoDB social jobs, scheduling and lead automation | PASS |
| Authentication, RBAC, CSRF and tenant isolation integration tests | PASS |
| Chrome dashboard smoke and responsive checks | PASS for 24 routes, onboarding and AI settings; five viewport widths |
| Fresh onboarding with live OAuth and provider keys | NOT VERIFIED |
| Firebase production, provider publishing, live billing and scheduled delivery | NOT VERIFIED |

The connected Vercel project's environment-variable metadata was inspected without decrypting
values. Production has Firebase WIF, SMTP, Meta, YouTube and Razorpay variable entries.
The listing did not include `SCHEDULE_DISPATCH_SECRET`, `CRON_SECRET`,
`SCHEDULE_DISPATCH_ORIGIN`, `GOOGLE_ADS_CLIENT_SECRET` or `GOOGLE_ADS_DEVELOPER_TOKEN`.
Variable presence does not establish credential validity or worker availability. Configure the
missing values and a supervised worker before enabling live scheduled delivery or Ads tests.
The local workspace build is not the currently deployed production commit.

The onboarding checklist links to setup screens, displays the next step, tests account
reachability and persists optional AI-step dismissal per user and workspace. Signup provisions
the initial workspace. Team members can create and switch workspaces. Workspace access follows
the owner's subscription or five-day trial. Payment controls require the workspace owner.
Social accounts, posts, rules, analytics, Meta inbox/comments and several other endpoints
support organization-scoped access. Some legacy endpoints remain restricted in secondary
workspaces pending migration. Provider-aware media validation and exhaustive accessibility
and action audits remain incomplete. No public posts, real messages or payments were sent
during these tests.

The Firebase Auth emulator passed signup OTP, Google sign-in and session revocation tests.
This does not verify the production Firebase project, email delivery or external OAuth.
Run `npm run test:firebase` with Java and the pinned Firebase CLI available. For a separate
build directory, set `POSTFLY_BUILD_DIR=.next-verify` consistently for build and tests.

## Implementation map

- `app/(dashboard)/dashboard`, `components/dashboard`, `components/layout` and
  `app/globals.css` contain the overview, navigation and shared visual styles.
- `app/api/ai-providers`, `lib/ai`, `components/settings/AIProviders.jsx` implement
  encrypted workspace settings, usage limits, provider adapters and streaming.
- `app/api/ai-revise`, `components/marketing/CaptionRevision.jsx` and
  `CreativeBrief.jsx` provide reviewable variants, undo and brief inputs in the composer.
- `app/api/onboarding`, `components/onboarding` implement progress and optional-step persistence.
- `social/migrate.mjs` adds indexes for AI settings, rate limits and onboarding progress.
- `tests/dashboard-browser-smoke.mjs`, `tests/ai-providers*.mjs` and
  `tests/isolated-mongo.mjs` cover local browser and isolated database checks.

See [provider integration review](provider-integration-matrix.md) for operational checks.
Local screenshots using isolated test data are [desktop](../phase13-review-1440.png) and
[mobile](../phase13-review-360.png).

## Media library

The library stores workspace-scoped metadata in MongoDB. Configure the ImageKit public
and private keys and URL endpoint before uploading. The server verifies uploaded file
metadata against a short-lived workspace upload intent before registering it.
Removing an asset from the library leaves its CDN file available to existing posts.
Run the social migration for indexes before deployment. A live ImageKit upload and
provider-side cleanup policy still need verification. The local integration test covers
pagination, tenant isolation and removal.

The [workspace change inventory](workspace-change-inventory.md) includes pre-existing
working-tree changes. Review the diff before committing or deploying. Roll back the
application to the previous deployment if needed, retaining the database and encryption
keys. The new indexes and media metadata are additive.

## Official references

Reviewed 2026-12-26. Provider access and model availability can change.

- [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses)
- [OpenAI models](https://platform.openai.com/docs/models)
- [Gemini models](https://ai.google.dev/gemini-api/docs/models)
- [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [Claude Messages API](https://platform.claude.com/docs/en/api/messages)
- [Claude model retirement dates](https://platform.claude.com/docs/en/about-claude/model-deprecations)
- [Meta Instagram changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)
- [Meta conversations permissions](https://developers.facebook.com/docs/graph-api/reference/page/conversations/)
- [Meta webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram)
- [YouTube uploads](https://developers.google.com/youtube/v3/docs/videos/insert)
- [LinkedIn posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api)
- [Threads API](https://developers.facebook.com/docs/threads/threads-api/)
- [X create post](https://docs.x.com/x-api/posts/create-post)
- [Pinterest API](https://developers.pinterest.com/docs/api/v5/pins-create/)
