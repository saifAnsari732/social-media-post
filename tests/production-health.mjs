// GET only. Never log authorization headers, provider responses or account data.
const origin = "https://postflyr.kisandigital.org";
for (const path of ["/login", "/firebase-login?mode=signup", "/register", "/api/webhook/razorpay"]) {
  const res = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  const configured = path.includes("razorpay") && res.ok ? (await res.json()).configured === true : undefined;
  console.log(JSON.stringify({ path, status: res.status, configured }));
}
const secret = process.env.SCHEDULE_DISPATCH_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) throw Error("Production dispatch authentication unavailable.");
for (const path of ["/api/health/dispatch", "/api/health/readiness"]) {
  const res = await fetch(origin + path, { redirect: "error", signal: AbortSignal.timeout(35000),
    headers: { authorization: "Bearer " + secret } });
  if (!res.ok) throw Error(path + " returned " + res.status);
  const result = await res.json();
  const safe = {};
  for (const name of ["storage", "dispatchAuthentication", "due", "firebaseAdmin", "smtp", "googleAdsConfigured",
    "googleAdsServiceAccountConfigured", "googleAdsProjectAccess", "imageKitConfigured", "razorpayWebhookConfigured",
    "metaWebhookConfigured", "cronConfigured"]) {
    const value = result[name];
    if (typeof value === "boolean" || Number.isSafeInteger(value) ||
        ["available", "verified", "unverified", "failed", "not_configured"].includes(value)) safe[name] = value;
  }
  console.log(JSON.stringify({ path, ...safe }));
}
