import { randomUUID } from "node:crypto";

export function realtimeDatabaseUrl(projectId, configured) {
  const value = configured || (projectId === "kisan-app-495111" ? "https://kisan-app-495111-default-rtdb.firebaseio.com" : "");
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId || "") || !value) {
    throw new Error("Realtime Database is not configured.");
  }
  const url = new URL(value);
  const hostPattern = new RegExp("^" + projectId + "-default-rtdb(?:\\.[a-z0-9-]+)?\\.(?:firebaseio\\.com|firebasedatabase\\.app)$");
  if (url.protocol !== "https:" || !hostPattern.test(url.hostname) || url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Invalid Realtime Database URL.");
  }
  return url.origin;
}

export async function realtimeRequest(base, accessToken, path, method, body, fetcher = fetch) {
  if (!accessToken) throw new Error("Firebase credentials are unavailable.");
  if (!/^postflyr\/system\/(?:probes\/[a-f0-9-]+|overview)$/.test(path)) throw new Error("Invalid database path.");
  const response = await fetcher(`${base}/${path}.json`, {
    method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  if (!response.ok) throw new Error(`Realtime Database returned HTTP ${response.status}.`);
  return response.json();
}

export async function runRealtimeProbe(base, accessToken, fetcher = fetch) {
  const id = randomUUID();
  const request = (method, body) => realtimeRequest(base, accessToken, `postflyr/system/probes/${id}`, method, body, fetcher);
  let written = false;
  try {
    await request("PUT", { id, checkedAt: new Date().toISOString() });
    written = true;
    const result = await request("GET");
    if (result?.id !== id) throw new Error("Realtime Database read verification failed.");
  } finally {
    if (written) await request("DELETE");
  }
  return { status: "connected", checkedAt: new Date().toISOString() };
}
