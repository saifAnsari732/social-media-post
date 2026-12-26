import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { AGENTS } from "@/lib/marketingIntelligence.mjs";
import { PROVIDERS } from "@/lib/ai/providers.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function context(req) {
  const auth = await requireAuth(req, { requireSuperAdmin: true });
  if (auth.error) return { error: auth.error };
  if (!auth.mfaEnabled || !auth.mfaVerified) return { error: json({ error: "Administrator MFA is required." }, 403) };
  return { auth, db: (await clientPromise).db("postfly") };
}

export async function GET(req) {
  const ctx = await context(req);
  if (ctx.error) return ctx.error;
  const period = new Date().toISOString().slice(0, 7);
  const allProviderIds = Object.keys(PROVIDERS);

  const [policy, usage, tokens, modeUsage, recentErrors] = await Promise.all([
    ctx.db.collection("ai_credit_policies").findOne({ _id: "default" }),
    ctx.db.collection("marketing_credit_usage").aggregate([{ $match: { period } }, { $group: { _id: null, used: { $sum: "$used" } } }]).toArray(),
    ctx.db.collection("marketing_runs").aggregate([
      { $match: { status: "completed", createdAt: { $gte: new Date(period + "-01T00:00:00Z") } } },
      { $group: { _id: "$result.model", input: { $sum: "$result.usage.inputTokens" }, output: { $sum: "$result.usage.outputTokens" }, runs: { $sum: 1 } } }
    ]).toArray(),
    ctx.db.collection("workspace_ai_usage").aggregate([
      { $match: { period } },
      { $group: { _id: null, platformRequests: { $sum: { $ifNull: ["$platformRequests", "$requests"] } }, byokRequests: { $sum: { $ifNull: ["$byokRequests", 0] } }, errors: { $sum: { $ifNull: ["$errors", 0] } } } }
    ]).toArray(),
    ctx.db.collection("ai_provider_errors").find({ period }).sort({ createdAt: -1 }).limit(30).toArray()
  ]);

  return json({
    policy: {
      monthlyLimit: policy?.monthlyLimit ?? 100,
      costs: policy?.costs || {},
      byokEnabled: policy?.byokEnabled !== false,
      allowedProviders: Array.isArray(policy?.allowedProviders) && policy.allowedProviders.length ? policy.allowedProviders : allProviderIds,
      blockedModels: Array.isArray(policy?.blockedModels) ? policy.blockedModels : []
    },
    catalog: PROVIDERS,
    period,
    used: usage[0]?.used || 0,
    tokens,
    modeSummary: modeUsage[0] || { platformRequests: 0, byokRequests: 0, errors: 0 },
    recentErrors: recentErrors.map(({ _id, organizationId, provider, model, feature, error, createdAt }) => ({
      organizationId,
      provider,
      model,
      feature,
      error,
      createdAt
    }))
  });
}

export async function POST(req) {
  const ctx = await context(req);
  if (ctx.error) return ctx.error;
  if (!isTrustedAppOrigin(req)) return json({ error: "Invalid origin." }, 403);
  const input = await req.json().catch(() => null);
  if (
    !Number.isSafeInteger(input?.monthlyLimit) ||
    input.monthlyLimit < 0 ||
    input.monthlyLimit > 1000000 ||
    !input.costs ||
    Object.keys(AGENTS).some((k) => !Number.isSafeInteger(input.costs[k]) || input.costs[k] < 1 || input.costs[k] > 1000)
  ) {
    return json({ error: "Enter valid monthly limits and agent costs." }, 400);
  }

  const allProviderIds = Object.keys(PROVIDERS);
  const byokEnabled = input.byokEnabled !== false;
  const allowedProviders = Array.isArray(input.allowedProviders)
    ? input.allowedProviders.filter((p) => Object.hasOwn(PROVIDERS, p))
    : allProviderIds;
  const blockedModels = Array.isArray(input.blockedModels)
    ? input.blockedModels.map((m) => String(m || "").trim()).filter(Boolean).slice(0, 50)
    : [];

  const costs = Object.fromEntries(Object.keys(AGENTS).map((k) => [k, input.costs[k]]));
  const policy = {
    monthlyLimit: input.monthlyLimit,
    costs,
    byokEnabled,
    allowedProviders,
    blockedModels,
    updatedAt: new Date(),
    updatedBy: ctx.auth.userId
  };
  await ctx.db.collection("ai_credit_policies").updateOne({ _id: "default" }, { $set: policy }, { upsert: true });
  await ctx.db.collection("admin_ai_policy_audit").insertOne({ ...policy });
  return json({ success: true });
}
