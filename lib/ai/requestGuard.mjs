import { createHash } from "node:crypto";

// No prompt, provider key, or generated output is stored in this collection.
// Call before resolving the provider, which can reserve a billable request.
export async function guardAIRequest(db, auth, feature, headers, now = Date.now()) {
  if (!auth.organizationId || !auth.userId) return { status: 403, error: "Workspace required." };
  const key = headers.get("x-idempotency-key");
  const limits = db.collection("ai_request_limits");
  if (key !== null) {
    if (!/^[a-zA-Z0-9_-]{16,128}$/.test(key)) return { status: 400, error: "Invalid request key." };
    const digest = createHash("sha256").update(JSON.stringify([auth.organizationId, auth.userId, feature, key])).digest("hex");
    try {
      await limits.insertOne({ _id: "ai-request:" + digest, expiresAt: new Date(now + 3600000) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return { status: 409, error: "This AI request was already submitted. Check the original response." };
    }
  }
  const bucket = Math.floor(now / 60000);
  const limit = await limits.findOneAndUpdate(
    { _id: auth.organizationId + ":" + feature + ":" + bucket },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 60000) } },
    { upsert: true, returnDocument: "after" });
  return limit.count > 10 ? { status: 429, error: "Workspace rate limit reached." } : null;
}
