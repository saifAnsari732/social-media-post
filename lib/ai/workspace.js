import { decryptSecret } from "@/lib/security/crypto";
import { PROVIDERS, validSelection } from "./providers.mjs";
import { recordByokUsage, reserveAIRequest } from "./budget.mjs";

export async function getGlobalByokPolicy(db) {
  const policy = await db.collection("ai_credit_policies").findOne({ _id: "default" }).catch(() => null);
  const allProviderIds = Object.keys(PROVIDERS);
  return {
    byokEnabled: policy?.byokEnabled !== false,
    allowedProviders:
      Array.isArray(policy?.allowedProviders) && policy.allowedProviders.length
        ? policy.allowedProviders.filter((p) => Object.hasOwn(PROVIDERS, p))
        : allProviderIds,
    blockedModels: Array.isArray(policy?.blockedModels) ? policy.blockedModels : []
  };
}

export async function resolveWorkspaceAI(db, organizationId, feature = null, { accountUsage = true } = {}) {
  const [row, globalPolicy] = await Promise.all([
    db.collection("workspace_ai_settings").findOne({ organizationId }),
    getGlobalByokPolicy(db)
  ]);

  const selection = feature && row?.features?.[feature] ? row.features[feature] : row;
  if (!selection || selection.mode === "platform") {
    if (!process.env.GEMINI_API_KEY) throw new Error("Platform Gemini is not configured.");
    // Postflyr Managed AI deducts from workspace monthly allocation
    if (accountUsage) await reserveAIRequest(db, organizationId, row?.monthlyRequestLimit);
    return { mode: "platform", provider: "gemini", model: "gemini-2.5-flash", key: process.env.GEMINI_API_KEY,
      ...(accountUsage ? { execution: { db, organizationId, feature } } : {}) };
  }

  if (globalPolicy.byokEnabled === false) {
    throw new Error("Customer BYOK AI keys are currently disabled by the platform administrator.");
  }

  const entry = row.providers?.[selection.provider];
  const baseUrl = selection.provider === "custom" ? (entry?.baseUrl || null) : null;
  if (
    selection.mode !== "workspace" ||
    !entry?.enabled ||
    !entry.key || (selection.provider === "custom" && !baseUrl) ||
    !validSelection(selection.provider, selection.model, baseUrl)
  ) {
    throw new Error("Configure an active workspace AI provider in Settings.");
  }

  if (!globalPolicy.allowedProviders.includes(selection.provider)) {
    throw new Error(`Provider "${selection.provider}" is restricted by platform policy.`);
  }
  if (globalPolicy.blockedModels.includes(selection.model)) {
    throw new Error(`Model "${selection.model}" is restricted by platform policy.`);
  }

  // Customer BYOK: DO NOT deduct Postflyr managed credits — record separately
  if (accountUsage) await recordByokUsage(db, organizationId, {
    provider: selection.provider,
    model: selection.model,
    feature: feature || "default",
    ok: true
  });

  return {
    mode: "workspace",
    provider: selection.provider,
    model: selection.model,
    key: decryptSecret(entry.key),
    ...(accountUsage ? { execution: { db, organizationId, feature } } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(accountUsage && row.fallback?.consent === true && row.fallback.provider !== selection.provider &&
      globalPolicy.allowedProviders.includes(row.fallback.provider) && !globalPolicy.blockedModels.includes(row.fallback.model) &&
      row.providers?.[row.fallback.provider]?.enabled && row.providers[row.fallback.provider].key &&
      (row.fallback.provider !== "custom" || (row.fallback.baseUrl && row.fallback.baseUrl === row.providers.custom.baseUrl)) &&
      validSelection(row.fallback.provider, row.fallback.model, row.fallback.provider === "custom" ? row.providers.custom.baseUrl : null)
      ? { fallback: { provider: row.fallback.provider, model: row.fallback.model,
        key: decryptSecret(row.providers[row.fallback.provider].key),
        ...(row.fallback.provider === "custom" ? { baseUrl: row.providers.custom.baseUrl } : {}) } } : {})
  };
}

export { reserveAIRequest };
