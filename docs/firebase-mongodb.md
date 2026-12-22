# Firebase and MongoDB

Firebase Authentication is the primary customer identity provider when configured. MongoDB stores organizations, memberships, application sessions, content, leads, and social jobs. PostgreSQL and Redis are not required.

## Configuration

1. In Firebase Console, select the project and enable Email/Password and Google under Authentication → Sign-in method. Add the production domain to Authorized domains.
2. Register a web app. Set `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_APP_ID` and `FIREBASE_AUTH_DOMAIN` to its public configuration. The default domain is `PROJECT_ID.firebaseapp.com`. Configure the Google provider consent screen and approved domains for your audience.
3. Configure Firebase Admin using `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`, or provide Application Default Credentials with Firebase Authentication access. Store the private key only in server-side secrets. Escaped newline sequences in the key are supported.
4. Set `DATABASE_URL`, `SESSION_SIGNING_SECRET`, and `ENCRYPTION_MASTER_KEY` securely. Configure `CRON_SECRET` for scheduled jobs. Run `npm run social:migrate` against the intended database to create indexes before enabling traffic.
5. Deploy and verify email signup, verification, Google popup login, password reset, workspace isolation, MFA and session revocation with test accounts.

Existing verified customer accounts can link by signing in with the same verified Firebase email. Existing Postflyr MFA is required for linking. Platform administrators retain the existing secure login at `/login?legacy=1`. Linking revokes existing sessions. Linked users must use Firebase password recovery. The web SDK supports Firebase phone and TOTP sign-in challenges, as well as Postflyr authenticator and recovery codes. Native Firebase MFA enrollment is managed in Firebase and requires the appropriate Identity Platform configuration.

Firebase-backed sessions are checked against Firebase account status and token revocation. Authentication fails closed if Firebase or MongoDB is unavailable. Live provider configuration and delivery require verification in the target project.

## Tests

Run `npm run build`, then `npm run test:integration` to run MongoDB indexes, concurrent schedule claims, lead automation and HTTP security tests against a temporary local MongoDB. Run `npm run test:firebase` to test signup, verification, password reset requests, CRM automation, AI credit refunds and Firebase session revocation using the local Auth Emulator. The first run downloads the official MongoDB test binary, and the Firebase command uses the Firebase CLI. Both suites start a loopback-only app with temporary credentials and isolated data.

Vercel runs each cron route once daily. For timely processing, use a trusted scheduler with the same server-side CRON_SECRET as a Bearer token to call /api/cron/social and /api/cron/lead-automation every five minutes and /api/cron/marketing hourly. The daily marketing fallback picks up the most recent eligible local day.

An optional supervised worker is available with `npm run cron:worker`. Set `CRON_WORKER_ORIGIN` to the trusted HTTPS application origin and `CRON_SECRET` to the same server-side secret configured on the app. It polls social, ad leads and lead automation every five minutes and marketing hourly. Run it on an always-on worker host with restart monitoring. The app's daily cron entries remain a fallback. The worker is not started by a Git push.

Run `npm run social:test` and `node --test tests/*.test.mjs`. Live security tests are opt-in via `RUN_LIVE_SECURITY_TESTS=1` and `TEST_BASE_URL` and must target an isolated test server. Set `SOCIAL_TEST_MONGODB` only to a dedicated test MongoDB deployment for the optional Mongo integration test. It creates and drops a randomly named test database.
