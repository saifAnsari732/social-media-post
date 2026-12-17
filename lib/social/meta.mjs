import crypto from "node:crypto";

export const version = () => {
  const v = process.env.META_GRAPH_VERSION || "v23.0";
  if (!/^v\d+\.\d+$/.test(v)) throw new Error("Invalid Meta API version");
  return v;
};
export const scopes = [
  "pages_show_list", "pages_read_engagement", "pages_read_user_content", "pages_manage_metadata",
  "pages_manage_engagement", "pages_messaging", "instagram_basic",
  "instagram_manage_comments", "instagram_manage_messages"
];
export const random = () => crypto.randomBytes(32).toString("base64url");
function key() {
  const secret = process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY;
  if (!secret) throw new Error("Social token encryption key is required");
  return /^[a-f\d]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : crypto.createHash("sha256").update(secret).digest();
}
export function seal(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(x => x.toString("base64url")).join(".");
}
export function open(value) {
  const [iv, tag, data] = value.split(".").map(x => Buffer.from(x, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString());
}
export function verifySignature(body, signature, secret = process.env.META_APP_SECRET) {
  if (!secret || !/^sha256=[a-f\d]{64}$/i.test(signature || "")) return false;
  const expected = crypto.createHmac("sha256", secret).update(body).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}
export async function graph(path, token, { method = "GET", params = {}, body } = {}) {
  if (!/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(path) || path.split("/").some(s=>s==="." || s==="..")) throw new Error("Invalid Graph path");
  const url = new URL(`https://graph.facebook.com/${version()}/${path}`);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  const response = await fetch(url, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000), cache: "no-store"
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    const error = new Error(data.error?.message || "Meta request failed");
    error.metaCode = data.error?.code;
    throw error;
  }
  return data;
}
// Use cursors with the fixed Graph host. Never follow token-bearing paging URLs.
export async function graphList(path, token, params = {}, maxPages = 20) {
  let after, items = [];
  for (let n = 0; n < maxPages; n++) {
    const data = await graph(path, token, { params: { ...params, after } });
    items.push(...(data.data || []));
    const next = data.paging?.next && data.paging?.cursors?.after;
    if (!next || next === after) return { items, after: null };
    after = next;
  }
  return { items, after };
}
export function messagingWindow(lastIncoming, now = Date.now()) {
  const time = new Date(lastIncoming || 0).getTime();
  return Number.isFinite(time) && time > 0 && time <= now && now - time < 86400000;
}
