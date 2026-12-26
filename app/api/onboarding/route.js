import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import clientPromise from "@/lib/mongodb";
import { getAccounts } from "@/lib/db";
import { inspectSocialConnection } from "@/lib/socialConnectionCheck.mjs";
import { createHash } from "node:crypto";
import { firebaseRateLimit } from "@/lib/firebaseRateLimit.mjs";
import { hasWorkspacePosts } from "@/lib/security/workspacePosts";

export const dynamic = "force-dynamic";
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function context(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return { error: auth.error };
  if (!auth.organizationId) return { error: reply({ error: "Workspace required." }, 403) };
  const db = (await clientPromise).db("postfly");
  return { db, scope: { organizationId: auth.organizationId, userId: auth.userId } };
}
export async function GET(req) {
  const c = await context(req);
  if (c.error) return c.error;
  const [row, ai, hasPosts] = await Promise.all([
    c.db.collection("onboarding_progress").findOne(c.scope),
    c.db.collection("workspace_ai_settings").findOne({ organizationId: c.scope.organizationId }),
    hasWorkspacePosts(c.scope)
  ]);
  return reply({ skipped: row?.skipped || [], connectionChecks: Object.values(row?.connectionChecks || {}),
    hasPosts,
    aiConfigured: Boolean(ai?.mode === "workspace" && ai.providers?.[ai.provider]?.enabled && ai.providers[ai.provider].key) });
}
export async function POST(req) {
  const c = await context(req);
  if (c.error) return c.error;
  if (!isTrustedAppOrigin(req)) return reply({ error: "Invalid origin." }, 403);
  const body = await req.json().catch(() => null);
  if (body?.step === "checkConnection") {
    if (typeof body.accountId !== "string" || body.accountId.length > 128) return reply({ error: "Choose an account." }, 400);
    const accounts = await getAccounts(c.scope.userId, c.scope.organizationId);
    const account = accounts.find(a => String(a._id) === body.accountId);
    if (!account) return reply({ error: "Account not found." }, 404);
    if (!await firebaseRateLimit(c.db, "onboarding-check:" + c.scope.organizationId + ":" + c.scope.userId, 60, 60000)) {
      return reply({ error: "Too many connection checks. Try again in a minute." }, 429);
    }
    const key = createHash("sha256").update(body.accountId).digest("hex");
    const result = await inspectSocialConnection(account);
    const check = { accountId: body.accountId, status: result.status, canPublish: result.canPublish,
      reason: result.reason, checkedAt: new Date() };
    await c.db.collection("onboarding_progress").updateOne(c.scope, {
      $set: { ["connectionChecks." + key]: check, updatedAt: new Date() }
    }, { upsert: true });
    return reply({ check });
  }
  if (body?.step !== "aiProviders" || typeof body.skipped !== "boolean") return reply({ error: "Invalid optional step." }, 400);
  await c.db.collection("onboarding_progress").updateOne(c.scope, {
    $set: { skipped: body.skipped ? [body.step] : [], updatedAt: new Date() }
  }, { upsert: true });
  return reply({ success: true });
}
