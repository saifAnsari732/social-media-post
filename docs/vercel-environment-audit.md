## Vercel environment audit for social-media-post

Project settings compared with .env.example. Optional settings and fallback names are included. A listed variable does not prove that its value works. No Development targets appeared in the listing.

Production readiness returned HTTP 200. Ads OAuth credentials resolved, Ads project access was unverified, and service account mode was unconfigured. Firebase Admin verified. SMTP failed. Cron, ImageKit, Meta webhook and Razorpay webhook configuration checks passed for presence.

| Variable | Vercel type | Targets |
|---|---|---|
| `AI_CUSTOM_ALLOWED_BASE_URLS` | — | Not listed |
| `AI_TOKEN_RATES_JSON` | — | Not listed |
| `CLOUDINARY_API_KEY` | Secret | Production, Preview |
| `CLOUDINARY_API_SECRET` | Secret | Production, Preview |
| `CLOUDINARY_CLOUD_NAME` | Secret | Production, Preview |
| `CONTENT_SAFETY_BACKGROUND` | — | Not listed |
| `CORS_ALLOWED_ORIGINS` | — | Not listed |
| `CRON_SECRET` | Secret | Production |
| `CRON_WORKER_ORIGIN` | Config | Production |
| `DATABASE_URL` | Secret | Production, Preview |
| `EMAIL_FROM` | Secret | Production |
| `ENCRYPTION_KEY_ID` | — | Not listed |
| `ENCRYPTION_LEGACY_KEYS` | — | Not listed |
| `ENCRYPTION_MASTER_KEY` | Secret | Production |
| `FIREBASE_AUTH_DOMAIN` | Config | Preview, Production |
| `FIREBASE_CLIENT_EMAIL` | — | Not listed |
| `FIREBASE_MEASUREMENT_ID` | — | Not listed |
| `FIREBASE_MESSAGING_SENDER_ID` | — | Not listed |
| `FIREBASE_PRIVATE_KEY` | — | Not listed |
| `FIREBASE_PROJECT_ID` | Config | Preview, Production |
| `FIREBASE_STORAGE_BUCKET` | — | Not listed |
| `FIREBASE_WEB_API_KEY` | Config | Preview, Production |
| `FIREBASE_WEB_APP_ID` | Config | Preview, Production |
| `FIREBASE_WIF_AUDIENCE` | Config | Preview, Production |
| `FIREBASE_WIF_SERVICE_ACCOUNT` | Config | Preview, Production |
| `GEMINI_API_KEY` | Secret | Production, Preview |
| `GMB_REDIRECT_URI` | Config | Production |
| `GOOGLE_ADS_CLIENT_ID` | Config | Production |
| `GOOGLE_ADS_CLIENT_SECRET` | — | Not listed |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | — | Not listed |
| `GOOGLE_ADS_REDIRECT_URI` | Config | Production |
| `GOOGLE_ADS_WIF_AUDIENCE` | — | Not listed |
| `GOOGLE_ADS_WIF_CUSTOMER` | — | Not listed |
| `GOOGLE_ADS_WIF_MANAGER` | — | Not listed |
| `GOOGLE_ADS_WIF_OPERATOR` | — | Not listed |
| `GOOGLE_ADS_WIF_ORGANIZATION` | — | Not listed |
| `GOOGLE_ADS_WIF_PROJECT_ID` | — | Not listed |
| `GOOGLE_ADS_WIF_SERVICE_ACCOUNT` | — | Not listed |
| `GOOGLE_CLIENT_ID` | — | Not listed |
| `GOOGLE_CLIENT_SECRET` | — | Not listed |
| `IMAGEKIT_PRIVATE_KEY` | Secret | Production |
| `IMAGEKIT_PUBLIC_KEY` | Secret | Production |
| `IMAGEKIT_URL_ENDPOINT` | Secret | Production |
| `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` | — | Not listed |
| `JWT_SECRET` | Secret | Production, Preview |
| `LINKEDIN_API_VERSION` | — | Not listed |
| `LINKEDIN_CLIENT_ID` | Secret | Production, Preview |
| `LINKEDIN_CLIENT_SECRET` | Secret | Production, Preview |
| `LINKEDIN_ENABLE_ORG_SCOPES` | — | Not listed |
| `LINKEDIN_REDIRECT_URI` | Secret | Production, Preview |
| `LINKEDIN_SCOPES` | — | Not listed |
| `META_APP_ID` | Secret | Production, Preview |
| `META_APP_SECRET` | Secret | Production, Preview |
| `META_FB_SCOPES` | — | Not listed |
| `META_GRAPH_VERSION` | — | Not listed |
| `META_IG_SCOPES` | — | Not listed |
| `META_REDIRECT_URI` | Secret | Production, Preview |
| `META_WEBHOOK_VERIFY_TOKEN` | Secret | Production |
| `NEXT_PUBLIC_APP_URL` | Config | Production |
| `NEXT_PUBLIC_BASE_URL` | Config | Production |
| `NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY` | — | Not listed |
| `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` | — | Not listed |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Config | Preview, Production |
| `PINTEREST_CLIENT_ID` | Config | Preview, Production |
| `PINTEREST_CLIENT_SECRET` | — | Not listed |
| `PINTEREST_REDIRECT_URI` | Config | Preview, Production |
| `RAZORPAY_KEY_ID` | Config | Preview, Production |
| `RAZORPAY_KEY_SECRET` | Config | Preview, Production |
| `RAZORPAY_WEBHOOK_SECRET` | Secret | Production |
| `RESEND_API_KEY` | Secret | Production |
| `SCHEDULE_DISPATCH_ORIGIN` | Config | Production |
| `SCHEDULE_DISPATCH_SECRET` | Secret | Production |
| `SESSION_SIGNING_SECRET` | — | Not listed |
| `SMTP_FROM` | Secret | Production |
| `SMTP_HOST` | Secret | Production |
| `SMTP_PASS` | Secret | Production |
| `SMTP_PORT` | Secret | Production |
| `SMTP_USER` | Secret | Production |
| `SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT` | — | Not listed |
| `SOCIAL_META_REDIRECT_URI` | — | Not listed |
| `SOCIAL_META_SCOPES` | — | Not listed |
| `SOCIAL_WEBHOOK_VERIFY_TOKEN` | Secret | Production |
| `SUPPORT_EMAIL` | — | Not listed |
| `THREADS_APP_ID` | Config | Preview, Production |
| `THREADS_APP_SECRET` | Config | Preview, Production |
| `THREADS_REDIRECT_URI` | Config | Preview, Production |
| `TIKTOK_REDIRECT_URI` | Secret | Production, Preview |
| `TWITTER_CLIENT_ID` | Secret | Production, Preview |
| `TWITTER_CLIENT_SECRET` | Secret | Production, Preview |
| `TWITTER_REDIRECT_URI` | Secret | Production, Preview |
| `YOUTUBE_CLIENT_ID` | Secret | Production, Preview |
| `YOUTUBE_CLIENT_SECRET` | Secret | Production, Preview |
| `YOUTUBE_REDIRECT_URI` | Secret | Production, Preview |
