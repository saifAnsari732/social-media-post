import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import clientPromise from "@/lib/mongodb";
import { resolveWorkspaceAI } from "@/lib/ai/workspace";
import { streamWithProvider } from "@/lib/ai/stream.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const fail = (error, status) => Response.json({ error }, { status });
export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  const db = (await clientPromise).db("postfly");
  const row = await db.collection("workspace_ai_settings").findOne({ organizationId: auth.organizationId });
  const selection = row?.features?.stream || row || { mode: "platform", provider: "gemini", model: "gemini-2.5-flash" };
  return Response.json({ mode: selection.mode, provider: selection.provider, model: selection.model }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req) || !auth.organizationId) return fail("Invalid request.", 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 12000) return fail("Invalid prompt.", 400);
  try {
    const db = (await clientPromise).db("postfly");
    const ai = await resolveWorkspaceAI(db, auth.organizationId, "stream");
    const bucket = Math.floor(Date.now() / 60000);
    const limit = await db.collection("ai_request_limits").findOneAndUpdate(
      { _id: auth.organizationId + ":stream:" + bucket }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 60000) } },
      { upsert: true, returnDocument: "after" });
    if (limit.count > 10) return fail("Workspace rate limit reached.", 429);
    const controller = new AbortController();
    const abort = () => controller.abort();
    req.signal.addEventListener("abort", abort, { once: true });
    const iterator = streamWithProvider({ ...ai, prompt: body.prompt, signal: controller.signal });
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async pull(sink) {
        try {
          const next = await iterator.next();
          if (next.done) {
            await db.collection("ai_provider_audit").insertOne({ organizationId: auth.organizationId, actor: auth.userId,
              action: "stream", provider: ai.provider, model: ai.model, promptVersion: "stream-v1", at: new Date() });
            req.signal.removeEventListener("abort", abort);
            sink.close();
          } else sink.enqueue(encoder.encode(next.value));
        } catch { req.signal.removeEventListener("abort", abort); sink.error(new Error("AI stream failed.")); }
      },
      async cancel() { abort(); req.signal.removeEventListener("abort", abort); await iterator.return().catch(() => {}); }
    });
    return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (error) {
    if (/monthly AI request limit/i.test(error.message)) return fail(error.message, 429);
    return fail("AI provider is not configured or unavailable.", 503);
  }
}
