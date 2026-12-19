import { firebaseAuth } from "./firebaseIdentity";
import { realtimeDatabaseUrl, realtimeRequest, runRealtimeProbe } from "./firebaseRealtimeCore.mjs";

async function realtimeConnection(timeoutMs = 10000) {
  const base = realtimeDatabaseUrl(process.env.FIREBASE_PROJECT_ID, process.env.FIREBASE_DATABASE_URL);
  const credential = firebaseAuth().app.options.credential;
  let timer;
  const token = await Promise.race([
    credential.getAccessToken(),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Firebase credential timeout.")), timeoutMs); })
  ]).finally(() => clearTimeout(timer));
  return { base, accessToken: token?.access_token };
}

export async function readRealtimeOverview() {
  const { base, accessToken } = await realtimeConnection();
  return realtimeRequest(base, accessToken, "postflyr/system/overview", "GET");
}

export async function syncRealtimeOverview(metrics) {
  const { base, accessToken } = await realtimeConnection();
  const check = await runRealtimeProbe(base, accessToken);
  const snapshot = {
    checkedAt: check.checkedAt,
    totalUsers: metrics.totalUsers,
    totalOrganizations: metrics.totalOrganizations,
    publishedPosts: metrics.publishedPosts
  };
  await realtimeRequest(base, accessToken, "postflyr/system/overview", "PUT", snapshot);
  const verified = await realtimeRequest(base, accessToken, "postflyr/system/overview", "GET");
  if (verified?.checkedAt !== snapshot.checkedAt || verified?.totalUsers !== snapshot.totalUsers) {
    throw new Error("Realtime Database snapshot verification failed.");
  }
  return { ...check, snapshot: verified };
}

// The snapshot contains aggregate counts only. MongoDB remains the source of
// truth for accounts and posts. A failed mirror must never block sign-in.
export async function refreshRealtimeOverviewAfterRegistration(db) {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) return;
  try {
    const { base, accessToken } = await realtimeConnection(3500);
    const [totalUsers, totalOrganizations, publishedPosts] = await Promise.all([
      db.collection("users").countDocuments({}),
      db.collection("organizations").countDocuments({}),
      db.collection("posts").countDocuments({ status: /^published$/i })
    ]);
    await realtimeRequest(base, accessToken, "postflyr/system/overview", "PUT", {
      checkedAt: new Date().toISOString(), totalUsers, totalOrganizations, publishedPosts
    }, (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(3500) }));
  } catch {
    console.warn("[Firebase RTDB] Registration snapshot refresh failed.");
  }
}
