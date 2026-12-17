# Meta social workspace

The Google Ads workspace lives at `/google-ads`. Configure `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, and `GOOGLE_ADS_REDIRECT_URI` on the server. Register the exact HTTPS callback ending in `/api/google-ads/callback` with the Google OAuth client. The OAuth client must allow the Google Ads scope and the developer token must have access to the relevant Google Ads accounts.

The workspace lists directly accessible customers and clients under accessible manager accounts. Users with integration management permission can create paused Search campaigns with a daily budget in the account currency, then configure ads and activate the campaign in Google Ads. The same permission allows on-demand import of available lead form submissions. The import stores encrypted payloads in `google_ads_leads` and deduplicates submissions within each workspace. See [Google Ads OAuth](https://developers.google.com/google-ads/api/docs/oauth/overview) and [API release notes](https://developers.google.com/google-ads/api/docs/release-notes).

## Scheduled publishing

Set the same random `SCHEDULE_DISPATCH_SECRET` of at least 32 bytes on the web server and the publishing worker. Set `SCHEDULE_DISPATCH_ORIGIN` on the worker to the app's HTTPS origin and run `npm run social:schedule` as a supervised process. It polls for due posts about every 15 seconds. The worker needs the same running web app and MongoDB-backed workspace used by the composer.

Open and save older scheduled posts with a new future time to enroll them for dispatch. At dispatch, Postflyr checks the creator's current workspace permissions and, if enabled, the current content safety approval. A post held for review can be edited and scheduled again. For an unconfirmed send, check the destination platform before posting again.

TikTok is retired as a publishing destination. Existing history is retained. Scheduled posts that still target a retired account require review and a new selection before dispatch.

## Content safety providers

The composer uses `GEMINI_API_KEY` and the optional `CONTENT_SAFETY_GEMINI_MODEL` for quality, brand, safety, and claims analysis. Workspace administrators can enable specialist scanning in Content Safety settings. That setting permits configured specialist providers to process uploaded media.

Uploads start with Quick Scan, which uses file checks and Gemini without sending media to specialist providers. When specialist scanning is enabled, authors can choose Full Scan for provider checks on the same media. Administrators can require Full Scan for publishing approval. If a Full Scan exists, the gate checks its findings and approval as well, so switching to Quick Scan cannot override a critical result or a request for changes.

Workspace administrators can configure a monthly scan credit limit and action costs in Brand guidelines. A limit of zero leaves scans unmetered. Credits reset at the start of a UTC calendar month. Cached reports use no additional credits. Scans with a usable AI or specialist finding consume credits, and scans that return only local checks release their reservation. Scan credits are an internal workspace allowance.

In Brand guidelines, administrators can set colors, typography, voice, and restricted claims. The Brand reference images section accepts one logo, one product or packaging image, and one visual style image. Each slot accepts a JPEG, PNG, or WebP file up to 512 KB. Reference images are stored in the workspace and included only in the Gemini visual brand analysis. Changes to the guidelines or reference bytes require a fresh scan before the publishing gate can accept an approval.

For findings tied to caption wording, the composer can preview an AI-suggested replacement. Authors choose whether to apply it and can undo the last applied edit while the caption is unchanged. A changed caption needs a new scan and, when required, a new approval.

For an incompatible Instagram feed image, preview the suggested crop or JPEG conversion in the composer. Applying the preview uploads a separate rendition and runs a new scan. The original attachment stays selected if the revised upload fails.

| Check | Server configuration | Coverage |
| --- | --- | --- |
| AI-origin estimate | `CONTENT_SAFETY_SIGHTENGINE_USER`, `CONTENT_SAFETY_SIGHTENGINE_SECRET` | Images and supported short MP4 videos |
| Image and logo matches | `CONTENT_SAFETY_VISION_API_KEY` | Images and the first decoded MP4 frame when FFmpeg is configured |
| Audio fingerprinting | `CONTENT_SAFETY_ACR_HOST`, `CONTENT_SAFETY_ACR_ACCESS_KEY`, `CONTENT_SAFETY_ACR_SECRET` | First 12 seconds of the first audio track in an MP4 |
| Media extraction | `CONTENT_SAFETY_FFMPEG_PATH` | Path to the FFmpeg executable on the web server |
| Video file inspection | `CONTENT_SAFETY_FFPROBE_PATH` | Path to FFprobe for dimensions, duration, codec, frame rate, and audio track presence |
| Content Credentials verification | `CONTENT_SAFETY_C2PA_OFFLINE_COMMAND`, optional `CONTENT_SAFETY_C2PA_TRUST_PEM` | Absolute path to a network-isolated launcher for C2PA Tool 0.29.1 or newer. The optional trust PEM is a local public-certificate bundle. |

The C2PA launcher must forward file and settings arguments to the CLI and preserve stdout, stderr, and the exit code. Isolate it from the network in production because identity assertions can contain external URLs. The scan disables remote manifests and certificate lookups in its verifier settings. Change `CONTENT_SAFETY_C2PA_POLICY_VERSION` when rotating the verifier or trust bundle so cached reports use the updated policy. A trusted credential verifies the signature and asset binding. Source declarations are presented separately from the AI detector estimate. See [C2PA validation states](https://opensource.contentauthenticity.org/docs/manifest/reading/manifest-validation/) and [C2PA Tool usage](https://github.com/contentauth/c2patool/blob/main/docs/usage.md).

Missing credentials and incomplete provider responses appear as unavailable checks. A similarity result gives the reviewer sources to inspect. Detector confidence is displayed separately from the safety score. The publishing gate is opt-in per workspace.

Set `CONTENT_SAFETY_BACKGROUND=true` on the web server and the scheduled publishing worker to queue hosted-media scans in MongoDB. The worker claims eligible jobs, checks current workspace access, and retries transient failures. Composer users can follow each scan's status, and finished reports remain in workspace scan history. Local file and caption-only scans continue through the synchronous route.

The scanner checks exact duplicates within the current workspace, detects EXIF blocks in supported images, and reads file properties. EXIF presence gives no proof of camera origin. Selected compatibility rules follow [YouTube](https://developers.google.com/youtube/data/reference/rest/v3/videos), [Instagram](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media), [LinkedIn Images](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-07).

Provider references are available in the [Sightengine image guide](https://sightengine.com/docs/ai-generated-image-detection), [Sightengine video guide](https://sightengine.com/docs/ai-generated-video-detection), [Cloud Vision feature list](https://docs.cloud.google.com/vision/docs/features-list), and [ACRCloud identification reference](https://docs.acrcloud.com/reference/identification-api/identification-api).

The dashboard is available at `/social`. It uses Facebook Login with a linked Instagram Professional account. Personal Instagram accounts and Facebook profiles are outside this integration. Existing publishing and scheduling routes remain available.

## Deployment

Provide these server-side environment variables to the Next.js server and worker.

| Variable | Purpose |
| --- | --- |
| `SOCIAL_DATABASE_URL` | PostgreSQL connection string for the social schema |
| `SOCIAL_REDIS_URL` | Redis connection string for OAuth state, selection tickets and rate limits |
| `META_APP_ID`, `META_APP_SECRET` | Meta application credentials |
| `SOCIAL_META_REDIRECT_URI` | Exact public HTTPS callback, ending in `/api/social/oauth/callback` |
| `SOCIAL_WEBHOOK_VERIFY_TOKEN` | Random secret used during Meta webhook verification |
| `ENCRYPTION_MASTER_KEY` | Stable high-entropy encryption key, shared by server and worker |
| `META_GRAPH_VERSION` | Optional pinned Graph version, such as `v23.0` |
| `DATABASE_URL` | Existing Postflyr MongoDB connection for sessions and organization membership |

Configure TLS, restricted database credentials, backups, Redis authentication and secret management. Keep the encryption key stable across deployments. Existing Postflyr session secrets must also be configured. Set up the database and run the worker as a continuously supervised process.

```sh
npm ci
npm run social:migrate
npm run social:worker
npm run build
npm start
```

Run the migration before starting the worker or enabling traffic. The worker uses PostgreSQL jobs with retry, dead-letter status and periodic reconciliation. Run it independently of the web process. Monitor the Sync logs tab for failed jobs and retry dead jobs after correcting the cause. Back up the encryption key securely. Key rotation requires re-encrypting stored social account tokens.

## Meta configuration

1. Configure the exact OAuth redirect URI in the Meta app.
2. Request the permissions listed in `lib/social/meta.mjs` and obtain the required App Review and Advanced Access for customer accounts. Verify Page tasks and linked Professional accounts in the consent flow.
3. Configure Page and Instagram webhook objects in the Meta App Dashboard with callback `https://YOUR_HOST/api/webhook/meta` and the verification token. Enable the relevant Page feed/messages and Instagram comments/messages fields. Enable supported postback and mention fields as needed. The account's Subscribe webhooks action subscribes the Page to Page fields. Instagram fields are configured in the App Dashboard.
4. Connect an account, select the desired Pages and linked Instagram accounts, then subscribe and check Sync logs. Exercise a real inbound comment and message and confirm the corresponding reply in Meta.

Meta permissions and account eligibility determine which operations work. Replies are restricted to the standard 24-hour window after a known incoming message. This workspace does not implement promotional bulk messaging or extended-window message tags. Page tokens cannot be refreshed with a general refresh grant. Reconnect when a token expires or permissions are revoked. The worker checks token validity during sync.

## Verification and limitations

Run `npm run social:test` for encryption, signature, Graph pagination, messaging-window, PostgreSQL migration and tenant-scoping tests. Set `SOCIAL_TEST_DATABASE` to a dedicated migrated PostgreSQL database to also run the live PostgreSQL test. The embedded PostgreSQL test engine does not verify network connections, Redis behavior, Meta App Review or live delivery.

The social workspace stores synced Meta content in PostgreSQL. Existing local publishing drafts, scheduled and failed posts are read from the existing MongoDB publishing history for organization members. They remain editable in the existing publishing interface. The separate social connection does not automatically provision accounts in the legacy publisher.

Webhook handling persists events before acknowledgement and deduplicates identical deliveries. Message and comment events are processed asynchronously. Postback and mention notifications are retained in the event job payload but do not currently have dedicated UI handling. Reconciliation focuses on recent posts after the initial import; older changes depend on webhooks or a fresh connection. Meta may limit historical messages and available metrics. Media sending depends on the platform and supported public HTTPS URLs. The inbox response-time figure uses the most recent 200 stored messages.

For official API behavior see [Meta Graph API webhooks](https://developers.facebook.com/docs/graph-api/webhooks/), [Page subscriptions](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/), [Page conversations](https://developers.facebook.com/docs/graph-api/reference/page/conversations/) and [Messenger messaging](https://developers.facebook.com/docs/messenger-platform/send-messages/).
## Ad lead schedules

The Ad leads workspace supports on-demand imports and opt-in daily sync for connected Meta Pages and individual Google Ads customers. Vercel invokes `/api/cron/ad-leads` at 03:00 UTC using the `CRON_SECRET` bearer token. Configure a strong `CRON_SECRET` in the production project and redeploy before enabling schedules. The schedule owner must retain workspace integration-management permission. Each run records its result in the workspace. Imports deduplicate by provider submission ID and encrypt lead payloads. Provider permissions and available lead retention limits still apply.
