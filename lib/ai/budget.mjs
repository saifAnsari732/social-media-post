// Tracks Postflyr Managed AI credits separately from Customer BYOK usage.
export function validMonthlyLimit(value) {
  return value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 1000000);
}

/**
 * Reserves one Postflyr Managed AI request against the workspace's monthly allocation.
 * Atomic across workers. Customer BYOK requests do NOT call this for managed credit deduction.
 */
export async function reserveAIRequest(db, organizationId, limit, now = new Date()) {
  if (!organizationId) throw new Error("Workspace required.");
  const period = now.toISOString().slice(0, 7);
  const id = organizationId + ":" + period;
  const usage = db.collection("workspace_ai_usage");
  await usage.updateOne(
    { _id: id },
    { $setOnInsert: { organizationId, period, requests: 0, platformRequests: 0, byokRequests: 0, errors: 0 } },
    { upsert: true }
  );
  const filter = { _id: id, ...(Number.isSafeInteger(limit) ? { requests: { $lt: limit } } : {}) };
  const result = await usage.updateOne(filter, { $inc: { requests: 1, platformRequests: 1 } });
  if (!result.modifiedCount) throw new Error("Workspace monthly AI request limit reached.");
}

/**
 * Records Customer BYOK usage separately without deducting Postflyr Managed AI credits.
 */
export async function recordByokUsage(db, organizationId, { provider = "unknown", model = "", feature = "default", ok = true, error = null } = {}, now = new Date()) {
  if (!organizationId || !db) return;
  const period = now.toISOString().slice(0, 7);
  const id = organizationId + ":" + period;
  const usage = db.collection("workspace_ai_usage");
  const safeProvider = String(provider || "unknown").replace(/[^a-z0-9_-]/gi, "_");
  await usage.updateOne(
    { _id: id },
    {
      $setOnInsert: { organizationId, period, requests: 0, platformRequests: 0 },
      $inc: {
        byokRequests: 1,
        [`byProvider.${safeProvider}.requests`]: 1,
        ...(ok ? {} : { errors: 1, [`byProvider.${safeProvider}.errors`]: 1 })
      },
      $set: { updatedAt: now }
    },
    { upsert: true }
  );

  if (!ok && error) {
    await db.collection("ai_provider_errors").insertOne({
      organizationId,
      period,
      mode: "workspace",
      provider: safeProvider,
      model: String(model || "").slice(0, 120),
      feature: String(feature || "default").slice(0, 60),
      error: String(error).slice(0, 300),
      createdAt: now
    }).catch(() => {});
  }
}

export async function getAIUsage(db, organizationId, now = new Date()) {
  const period = now.toISOString().slice(0, 7);
  const row = await db.collection("workspace_ai_usage").findOne({ _id: organizationId + ":" + period });
  return {
    period,
    requests: row?.requests || 0,
    platformRequests: row?.platformRequests ?? row?.requests ?? 0,
    byokRequests: row?.byokRequests || 0,
    errors: row?.errors || 0,
    byProvider: row?.byProvider || {}
  };
}
