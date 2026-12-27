import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import clientPromise from "@/lib/mongodb";
import { encryptSecret, decryptSecret } from "@/lib/security/crypto";
import {
  AI_TASKS,
  PROVIDERS,
  generateWithProvider,
  maskApiKey,
  validSelection,
  validateCustomBaseUrl
} from "@/lib/ai/providers.mjs";
import { getAIUsage, validMonthlyLimit } from "@/lib/ai/budget.mjs";
import { getGlobalByokPolicy } from "@/lib/ai/workspace";

export const dynamic = "force-dynamic";
const reply = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const initial = () => ({ mode: "platform", provider: "gemini", model: "gemini-2.5-flash", providers: {} });

async function context(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return { error: auth.error };
  if (!auth.organizationId) return { error: reply({ error: "Workspace required." }, 403) };
  const db = (await clientPromise).db("postfly");
  return { db, auth, scope: { organizationId: auth.organizationId }, collection: db.collection("workspace_ai_settings") };
}

function safe(row = initial()) {
  return {
    mode: row.mode,
    provider: row.provider,
    model: row.model,
    monthlyRequestLimit: row.monthlyRequestLimit ?? null,
    features: row.features || {},
    fallback: row.fallback?.consent === true ? { consent: true, provider: row.fallback.provider, model: row.fallback.model } : null,
    providers: Object.fromEntries(
      Object.keys(PROVIDERS).map((p) => [
        p,
        {
          enabled: Boolean(row.providers?.[p]?.enabled),
          hasKey: Boolean(row.providers?.[p]?.key),
          keyHint: row.providers?.[p]?.keyHint || (row.providers?.[p]?.key ? "••••••••" : ""),
          model: row.providers?.[p]?.model || PROVIDERS[p].models[0],
          ...(p === "custom" ? { baseUrl: row.providers?.[p]?.baseUrl || "" } : {}),
          lastTestAt: row.providers?.[p]?.lastTestAt || null,
          lastTestStatus: row.providers?.[p]?.lastTestStatus || null
        }
      ])
    )
  };
}

export async function GET(req) {
  try {
    const c = await context(req);
    if (c.error) return c.error;
    const [row, usage, globalPolicy] = await Promise.all([
      c.collection.findOne(c.scope),
      getAIUsage(c.db, c.auth.organizationId),
      getGlobalByokPolicy(c.db)
    ]);
    return reply({
      settings: safe(row || initial()),
      usage,
      catalog: PROVIDERS,
      tasks: AI_TASKS,
      policy: globalPolicy,
      platformAvailable: Boolean(process.env.GEMINI_API_KEY)
    });
  } catch {
    return reply({ error: "Could not load AI settings." }, 500);
  }
}

export async function POST(req) {
  try {
    const c = await context(req);
    if (c.error) return c.error;
    const origin = req.headers.get("origin");
    if (!origin || origin !== new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin) {
      return reply({ error: "Invalid request origin." }, 403);
    }
    const b = await req.json().catch(() => null);
    if (!b || !Object.hasOwn(PROVIDERS, b.provider)) return reply({ error: "Invalid provider." }, 400);
    const p = b.provider;
    const [saved, globalPolicy] = await Promise.all([
      c.collection.findOne(c.scope),
      getGlobalByokPolicy(c.db)
    ]);
    const row = saved || initial();
    if (!saved && ["budget", "feature"].includes(b.action)) {
      return reply({ error: "Save your default provider settings first." }, 400);
    }

    const customBaseUrl = p === "custom"
      ? (typeof b.baseUrl === "string" && b.baseUrl.trim() ? b.baseUrl.trim() : row.providers?.custom?.baseUrl || "")
      : null;

    if (b.action === "test") {
      if (globalPolicy.byokEnabled === false) return reply({ error: "Customer BYOK is disabled by platform administrator." }, 403);
      if (!globalPolicy.allowedProviders.includes(p)) return reply({ error: `Provider "${p}" is restricted by platform policy.` }, 403);
      if (p === "custom") {
        try { validateCustomBaseUrl(customBaseUrl); } catch (e) { return reply({ error: e.message }, 400); }
      }
      if (!validSelection(p, b.model, customBaseUrl)) return reply({ error: "Invalid model." }, 400);
      if (globalPolicy.blockedModels.includes(b.model)) return reply({ error: "Selected model is restricted by platform policy." }, 403);

      const bucket = Math.floor(Date.now() / 60000);
      const counter = await c.db.collection("ai_request_limits").findOneAndUpdate(
        { _id: c.auth.organizationId + ":test:" + bucket },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 60000) } },
        { upsert: true, returnDocument: "after" }
      );
      if (counter.count > 5) return reply({ error: "Too many tests. Try again in a minute." }, 429);

      const key = typeof b.key === "string" && b.key.trim() ? b.key.trim() : decryptSecret(row.providers?.[p]?.key || "");
      if (!key || key.length > 512) return reply({ error: "API key required." }, 400);

      let status = "passed", error;
      try {
        await generateWithProvider({ provider: p, model: b.model, key, baseUrl: customBaseUrl, prompt: "Reply with OK." });
      } catch (e) {
        status = "failed";
        error = e.message;
        await c.db.collection("ai_provider_errors").insertOne({
          organizationId: c.auth.organizationId,
          period: new Date().toISOString().slice(0, 7),
          mode: "workspace",
          provider: p,
          model: b.model,
          feature: "connection_test",
          error: String(e.message || "Connection test failed").slice(0, 300),
          createdAt: new Date()
        }).catch(() => {});
      }
      if (!b.key && row.providers?.[p]?.model === b.model) {
        await c.collection.updateOne(c.scope, {
          $set: { ["providers." + p + ".lastTestAt"]: new Date(), ["providers." + p + ".lastTestStatus"]: status }
        });
      }
      return reply({ status, ...(error ? { error } : {}) }, error ? 422 : 200);
    }

    if (b.action === "remove") {
      await c.collection.updateOne(c.scope, {
        $unset: { ["providers." + p]: "" },
        ...(row.mode === "workspace" && row.provider === p ? { $set: { mode: "unconfigured" } } : {})
      });
    } else if (b.action === "budget") {
      if (!validMonthlyLimit(b.monthlyRequestLimit)) return reply({ error: "Invalid monthly request limit." }, 400);
      await c.collection.updateOne(
        c.scope,
        { $set: { monthlyRequestLimit: b.monthlyRequestLimit, updatedAt: new Date() }, $setOnInsert: initial() },
        { upsert: true }
      );
    } else if (b.action === "fallback") {
      if (b.consent !== true) {
        await c.collection.updateOne(c.scope, { $unset: { fallback: "" } });
      } else {
        const entry = row.providers?.[p];
        if (!saved || globalPolicy.byokEnabled === false || !globalPolicy.allowedProviders.includes(p) ||
            globalPolicy.blockedModels.includes(b.model) || !entry?.enabled || !entry.key ||
            (p === "custom" && !entry.baseUrl) || !validSelection(p, b.model, p === "custom" ? entry.baseUrl : null)) {
          return reply({ error: "Save an enabled, permitted provider and model first." }, 400);
        }
        await c.collection.updateOne(c.scope, { $set: { fallback: { consent: true, provider: p, model: b.model,
          ...(p === "custom" ? { baseUrl: entry.baseUrl } : {}),
          approvedBy: c.auth.userId, approvedAt: new Date() } } });
      }
    } else if (b.action === "feature") {
      if (!Object.hasOwn(AI_TASKS, b.feature) || !["default", "platform", "workspace"].includes(b.mode)) {
        return reply({ error: "Invalid feature selection." }, 400);
      }
      if (b.mode === "workspace") {
        if (globalPolicy.byokEnabled === false) return reply({ error: "Customer BYOK is disabled by platform administrator." }, 403);
        if (!globalPolicy.allowedProviders.includes(p)) return reply({ error: `Provider "${p}" is restricted by platform policy.` }, 403);
        const entryBaseUrl = p === "custom" ? (row.providers?.custom?.baseUrl || null) : null;
        if (!validSelection(p, b.model, entryBaseUrl) || !row.providers?.[p]?.enabled || !row.providers[p].key) {
          return reply({ error: "Enable and save the selected provider first." }, 400);
        }
        if (globalPolicy.blockedModels.includes(b.model)) return reply({ error: "Selected model is restricted by platform policy." }, 403);
      }
      const update =
        b.mode === "default"
          ? { $unset: { ["features." + b.feature]: "" } }
          : {
              $set: {
                ["features." + b.feature]: {
                  mode: b.mode,
                  provider: b.mode === "platform" ? "gemini" : p,
                  model: b.mode === "platform" ? "gemini-2.5-flash" : b.model
                }
              }
            };
      update.$setOnInsert = initial();
      await c.collection.updateOne(c.scope, update, { upsert: true });
    } else if (b.action === "save") {
      if (b.mode === "workspace" && globalPolicy.byokEnabled === false) {
        return reply({ error: "Customer BYOK is currently disabled by platform administrator." }, 403);
      }
      if (b.mode === "workspace" && !globalPolicy.allowedProviders.includes(p)) {
        return reply({ error: `Provider "${p}" is restricted by platform policy.` }, 403);
      }
      if (p === "custom" && (b.enabled || b.mode === "workspace")) {
        try { validateCustomBaseUrl(customBaseUrl); } catch (e) { return reply({ error: e.message }, 400); }
      }
      if (!validSelection(p, b.model, p === "custom" ? (customBaseUrl || null) : null) || typeof b.enabled !== "boolean" || !["platform", "workspace"].includes(b.mode)) {
        return reply({ error: "Invalid provider settings." }, 400);
      }
      if (b.mode === "workspace" && globalPolicy.blockedModels.includes(b.model)) {
        return reply({ error: "Selected model is restricted by platform policy." }, 403);
      }
      if (b.key != null && (typeof b.key !== "string" || b.key.length > 512 || b.key.trim().startsWith("enc:"))) {
        return reply({ error: "Invalid API key." }, 400);
      }

      const legacy = p === "gemini"
        ? await c.db.collection("settings").findOne({ userId: c.auth.userId, organizationId: c.auth.organizationId })
        : null;
      const incomingRaw = b.key?.trim() || "";
      const key = incomingRaw
        ? encryptSecret(incomingRaw)
        : row.providers?.[p]?.key || (legacy?.geminiApiKey ? encryptSecret(legacy.geminiApiKey) : "");
      const keyHint = incomingRaw ? maskApiKey(incomingRaw) : row.providers?.[p]?.keyHint || (key ? "••••••••" : "");

      if (b.enabled && !key) return reply({ error: "Save an API key first." }, 400);
      if (b.mode === "workspace" && (!b.enabled || !key)) return reply({ error: "Enable this provider with a key first." }, 400);

      const entry = {
        key: key || "",
        keyHint,
        enabled: b.enabled,
        model: b.model,
        ...(p === "custom" ? { baseUrl: customBaseUrl ? validateCustomBaseUrl(customBaseUrl) : "" } : {})
      };
      await c.collection.updateOne(
        c.scope,
        {
          $set: {
            ["providers." + p]: entry,
            mode: b.mode,
            provider: b.mode === "platform" ? "gemini" : p,
            model: b.mode === "platform" ? "gemini-2.5-flash" : b.model,
            updatedAt: new Date()
          }
        },
        { upsert: true }
      );
    } else {
      return reply({ error: "Unknown action." }, 400);
    }

    await c.db.collection("ai_provider_audit").insertOne({
      ...c.scope,
      actor: c.auth.userId,
      provider: p,
      action: b.action,
      at: new Date()
    });
    return reply({ success: true });
  } catch {
    return reply({ error: "AI settings request failed." }, 500);
  }
}
