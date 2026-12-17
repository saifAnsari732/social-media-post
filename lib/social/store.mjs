import pg from "pg";
import { createClient } from "redis";
import { random } from "./meta.mjs";

let pool, redisPromise;
export function sql() {
  if (!process.env.SOCIAL_DATABASE_URL) throw new Error("Social PostgreSQL is not configured");
  return pool ||= new pg.Pool({ connectionString: process.env.SOCIAL_DATABASE_URL, max: 10 });
}
export function redis() {
  if (!process.env.SOCIAL_REDIS_URL) throw new Error("Social Redis is not configured");
  return redisPromise ||= (async () => {
    const client = createClient({ url: process.env.SOCIAL_REDIS_URL });
    client.on("error", () => console.error("Social Redis connection error"));
    await client.connect();
    return client;
  })().catch(error => { redisPromise = null; throw error; });
}
export function createStore(getPool) {
  const query = (text, values = []) => getPool().query(text, values);
  async function audit(tenant, actor, action, details = {}) {
    await query("INSERT INTO social_audit(tenant,actor,action,details) VALUES($1,$2,$3,$4)", [tenant, actor, action, details]);
  }
  async function enqueue(tenant, kind, payload, id = random()) {
    await query("INSERT INTO social_jobs(id,tenant,kind,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [id, tenant, kind, payload]);
  }
  async function account(tenant, platform, id) {
    const { rows } = await query("SELECT * FROM social_accounts WHERE tenant=$1 AND platform=$2 AND id=$3 AND status='connected'", [tenant, platform, id]);
    if (!rows[0]) throw new Error("Account unavailable");
    return rows[0];
  }
  return { query, audit, enqueue, account };
}
export const { query, audit, enqueue, account } = createStore(sql);
