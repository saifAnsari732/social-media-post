# Meta social workspace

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
