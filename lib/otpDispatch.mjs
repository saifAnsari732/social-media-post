import { randomUUID } from "node:crypto";

// A failed resend must leave the last delivered code (or verified proof) usable.
// The email index serializes initial upserts, including across serverless instances.
export async function deliverOtp(collection, record, send) {
  await collection.createIndex({ email: 1 }, { unique: true });
  await collection.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
  const { email } = record;
  const now = Date.now();
  const dispatchId = randomUUID();
  const locked = { dispatched: false, busy: true };
  try {
    await collection.updateOne({
      email,
      $or: [{ sendingUntil: { $exists: false } }, { sendingUntil: { $lte: now } }]
    }, {
      $set: { dispatchId, sendingUntil: now + 60000, purgeAt: new Date(now + 3600000) }
    }, { upsert: true });
  } catch (error) {
    if (error?.code === 11000) return locked;
    throw error;
  }

  let committed = false;
  try {
    const receipt = await send();
    if (!receipt?.dispatched) return { ...receipt, dispatched: false };
    const result = await collection.updateOne({ email, dispatchId }, {
      $set: record, $unset: { dispatchId: "", sendingUntil: "" }
    });
    committed = result.matchedCount === 1;
    return committed ? receipt : { dispatched: false };
  } finally {
    if (!committed) {
      await collection.updateOne({ email, dispatchId }, { $unset: { dispatchId: "", sendingUntil: "" } });
    }
  }
}
