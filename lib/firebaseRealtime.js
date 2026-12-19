import { firebaseAuth } from "./firebaseIdentity";
import { realtimeDatabaseUrl, realtimeRequest, runRealtimeProbe } from "./firebaseRealtimeCore.mjs";

async function realtimeConnection() {
  const base = realtimeDatabaseUrl(process.env.FIREBASE_PROJECT_ID, process.env.FIREBASE_DATABASE_URL);
  const credential = firebaseAuth().app.options.credential;
  const token = await credential.getAccessToken();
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
