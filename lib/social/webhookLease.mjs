import { randomUUID } from "node:crypto";

// Persist first, then let just the successful lease holder run automation.
// Historical receipts without a lease are complete and must never be replayed.
export async function persistWebhookEvent(db, id, persist, now = new Date()) {
  const receipts = db.collection("webhook_event_dedup");
  const lease = randomUUID();
  try {
    await receipts.updateOne(
      { _id: id, state: "processing", leaseUntil: { $lte: now } },
      { $set: { state: "processing", lease, leaseUntil: new Date(now.getTime() + 120000), createdAt: now } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
  try {
    await persist();
    const result = await receipts.updateOne({ _id: id, lease }, {
      $set: { state: "complete" }, $unset: { lease: "", leaseUntil: "" }
    });
    return result.modifiedCount === 1;
  } catch (error) {
    await receipts.deleteOne({ _id: id, lease }).catch(() => {});
    throw error;
  }
}
