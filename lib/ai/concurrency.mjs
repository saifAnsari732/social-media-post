import { randomUUID } from "node:crypto";

// Fixed workspace slots work across application instances. Expired slots recover
// after a worker crash without waiting for the TTL index monitor.
export async function acquireAISlot(db, organizationId, now = new Date(), slots = 3) {
  if (!db || !organizationId) return async () => {};
  const collection = db.collection("workspace_ai_slots");
  const token = randomUUID();
  for (let slot = 0; slot < slots; slot++) {
    const _id = `${organizationId}:${slot}`;
    await collection.deleteOne({ _id, expiresAt: { $lte: now } });
    try {
      await collection.insertOne({ _id, organizationId, token, expiresAt: new Date(now.getTime() + 180000) });
      return async () => { await collection.deleteOne({ _id, token }); };
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  throw new Error("Workspace AI concurrency limit reached. Try again shortly.");
}
