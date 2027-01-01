// GET only. Never log authorization headers, provider responses or account data.
const origin = "https://postflyr.kisandigital.org";
for (const path of ["/login", "/firebase-login?mode=signup", "/register", "/api/webhook/razorpay"]) {
  const res = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  const configured = path.includes("razorpay") && res.ok ? (await res.json()).configured === true : undefined;
  console.log(JSON.stringify({ path, status: res.status, configured }));
}
const firebase = await fetch(origin + "/api/auth/firebase/config", { redirect: "error", signal: AbortSignal.timeout(15000) });
if (firebase.ok) {
  const { config, enabled, adminConfigured } = await firebase.json();
  console.log({ firebaseEnabled: enabled === true, adminConfigured: adminConfigured === true,
    expectedProject: config?.projectId === "kisan-app-495111",
    matchesLocal: process.env.FIREBASE_PROJECT_ID ? config?.projectId === process.env.FIREBASE_PROJECT_ID : undefined });
} else console.error("Firebase config HTTP", firebase.status);
const secret = process.env.SCHEDULE_DISPATCH_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) throw Error("Production dispatch authentication unavailable.");
for (const path of ["/api/health/dispatch", "/api/health/readiness"]) {
  const res = await fetch(origin + path, { redirect: "error", signal: AbortSignal.timeout(35000),
    headers: { authorization: "Bearer " + secret } });
  if (!res.ok) {
    console.error(path, "HTTP", res.status);
    process.exitCode = 1;
    continue;
  }
  const result = await res.json();
  const safe = {};
  for (const name of ["storage", "dispatchAuthentication", "due", "firebaseAdmin", "smtp", "emailTransport", "googleAdsConfigured",
    "googleAdsServiceAccountConfigured", "googleAdsProjectAccess", "imageKitConfigured", "razorpayWebhookConfigured",
    "metaWebhookConfigured", "cronConfigured"]) {
    const value = result[name];
    if (typeof value === "boolean" || Number.isSafeInteger(value) ||
        ["available", "verified", "unverified", "failed", "not_configured", "resend", "smtp", "resend_sandbox"].includes(value)) safe[name] = value;
  }
  console.log(JSON.stringify({ path, ...safe }));
  if (path.endsWith("/dispatch") && (safe.storage !== "available" || safe.dispatchAuthentication !== "verified")) process.exitCode = 1;
  if (path.endsWith("/readiness") && (safe.firebaseAdmin !== "verified" || !safe.razorpayWebhookConfigured ||
      (safe.emailTransport && safe.emailTransport !== "resend" && safe.smtp !== "verified"))) process.exitCode = 1;
}
