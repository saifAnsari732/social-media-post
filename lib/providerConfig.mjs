export function googleChannelClient(channel, env = process.env) {
  const [primary, fallback] = channel === "youtube" ? ["YOUTUBE", "GOOGLE"] : ["GOOGLE", "YOUTUBE"];
  const prefix = env[primary + "_CLIENT_ID"] ? primary : fallback;
  const clientId = env[prefix + "_CLIENT_ID"];
  const other = prefix === primary ? fallback : primary;
  const clientSecret = env[prefix + "_CLIENT_SECRET"] ||
    (clientId && clientId === env[other + "_CLIENT_ID"] ? env[other + "_CLIENT_SECRET"] : undefined);
  return { clientId, clientSecret };
}

export function providerChecks(env, ads) {
  const rows = [];
  const present = value => Boolean(value?.trim());
  function check(name, fields, path = "") {
    const missing = Object.keys(fields).filter(key => !present(fields[key]));
    rows.push({ name, missing, path });
  }
  const { META_APP_ID, META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN, DATABASE_URL } = env;
  check("Meta login", { META_APP_ID, META_APP_SECRET }, "/api/auth/callback/facebook");
  check("Facebook events", { META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN }, "/api/webhook/facebook");
  check("Instagram events", { META_APP_SECRET,
    "INSTAGRAM_WEBHOOK_VERIFY_TOKEN or META_WEBHOOK_VERIFY_TOKEN": env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || META_WEBHOOK_VERIFY_TOKEN
  }, "/api/webhook/instagram");
  check("Social events", { META_APP_SECRET,
    "SOCIAL_WEBHOOK_VERIFY_TOKEN or META_WEBHOOK_VERIFY_TOKEN": env.SOCIAL_WEBHOOK_VERIFY_TOKEN || META_WEBHOOK_VERIFY_TOKEN
  }, "/api/webhook/meta");
  for (const [channel, name] of [["gmb", "Google Business Profile"], ["youtube", "YouTube"]]) {
    const client = googleChannelClient(channel, env);
    const prefix = channel === "youtube" ? "YOUTUBE" : "GOOGLE";
    check(name, { [prefix + "_CLIENT_ID"]: client.clientId, "Matching OAuth client secret": client.clientSecret }, "/api/auth/callback/" + channel);
  }
  check("Google Ads OAuth", { GOOGLE_ADS_CLIENT_ID: ads.clientId, GOOGLE_ADS_CLIENT_SECRET: ads.clientSecret }, "/api/google-ads/callback");
  check("Storage", { DATABASE_URL, "ENCRYPTION_MASTER_KEY or TOKEN_ENCRYPTION_KEY": env.ENCRYPTION_MASTER_KEY || env.TOKEN_ENCRYPTION_KEY });
  for (const key of ["CRON_SECRET", "SCHEDULE_DISPATCH_SECRET"]) {
    check(key === "CRON_SECRET" ? "Background jobs" : "Scheduled publishing",
      { [key + " (32 bytes minimum)"]: Buffer.byteLength(env[key] || "") >= 32 ? env[key] : "" });
  }
  return rows;
}
