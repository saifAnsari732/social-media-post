import { randomUUID } from "node:crypto";
import { metaLeadEvents, ingestMetaLeadEvent } from "./metaLeadWebhook.mjs";

export async function enqueueMetaLeadBatch(db, payload) {
  const jobs = db.collection("meta_lead_jobs");
  const events = metaLeadEvents(payload);
  for (const event of events) {
    const links = await db.collection("meta_lead_page_links").find({ pageId: event.pageId, state: "subscribed" }).toArray();
    for (const link of links) {
    if (!link.organizationId) continue;
    const now = new Date();
    try {
      await jobs.updateOne({ _id: `${link.organizationId}:${event.pageId}:${event.leadId}` }, {
        $setOnInsert: { ...event, organizationId: link.organizationId, linkUpdatedAt: link.updatedAt,
          status: "pending", attempts: 0, availableAt: now, createdAt: now }
      }, { upsert: true });
    } catch (error) { if (error.code !== 11000) throw error; }
    }
  }
  return events.length;
}

export async function runMetaLeadJob(db, deliver = ingestMetaLeadEvent) {
  const jobs = db.collection("meta_lead_jobs"), now = new Date(), lease = randomUUID();
  const job = await jobs.findOneAndUpdate({ $or: [
    { status: "pending", availableAt: { $lte: now } },
    { status: "running", leaseUntil: { $lte: now } }
  ] }, { $set: { status: "running", lease, leaseUntil: new Date(Date.now() + 300000), updatedAt: now },
    $inc: { attempts: 1 } }, { sort: { availableAt: 1 }, returnDocument: "after" });
  if (!job) return false;
  const filter = { _id: job._id, lease };
  if (job.attempts > 8) {
    await jobs.updateOne(filter, { $set: { status: "dead", error: "Retry limit exceeded", updatedAt: new Date() },
      $unset: { lease: "", leaseUntil: "" } });
    return true;
  }
  const heartbeat = setInterval(() => {
    jobs.updateOne(filter, { $set: { leaseUntil: new Date(Date.now() + 300000) } }).catch(() => {});
  }, 60000);
  heartbeat.unref?.();
  try {
    // Legacy jobs have no workspace binding and must not fan out at delivery time.
    if (!job.organizationId) throw new Error("Legacy job requires authorized resync.");
    const processed = await deliver(db, { pageId: job.pageId, leadId: job.leadId,
      organizationId: job.organizationId, linkUpdatedAt: job.linkUpdatedAt });
    await jobs.updateOne(filter, { $set: { status: "completed", processed, completedAt: new Date() },
      $unset: { lease: "", leaseUntil: "", error: "" } });
  } catch {
    await jobs.updateOne(filter, { $set: { status: job.attempts >= 8 ? "dead" : "pending",
      error: "Lead retrieval or CRM import failed; check Page access and reconnect if needed.",
      availableAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** (job.attempts - 1))), updatedAt: new Date() },
      $unset: { lease: "", leaseUntil: "" } });
  } finally { clearInterval(heartbeat); }
  return true;
}
