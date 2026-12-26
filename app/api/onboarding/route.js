import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import clientPromise from "@/lib/mongodb";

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
  const row = await c.db.collection("onboarding_progress").findOne(c.scope);
  const ai = await c.db.collection("workspace_ai_settings").findOne({ organizationId: c.scope.organizationId });
  return reply({ skipped: row?.skipped || [], aiConfigured: Boolean(ai?.mode === "workspace" && ai.providers?.[ai.provider]?.enabled && ai.providers[ai.provider].key) });
}
export async function POST(req) {
  const c = await context(req);
  if (c.error) return c.error;
  if (!isTrustedAppOrigin(req)) return reply({ error: "Invalid origin." }, 403);
  const body = await req.json().catch(() => null);
  if (body?.step !== "aiProviders" || typeof body.skipped !== "boolean") return reply({ error: "Invalid optional step." }, 400);
  await c.db.collection("onboarding_progress").updateOne(c.scope, {
    $set: { skipped: body.skipped ? [body.step] : [], updatedAt: new Date() }
  }, { upsert: true });
  return reply({ success: true });
}
