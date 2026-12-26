import test from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { reserveAIRequest, getAIUsage, validMonthlyLimit } from "../lib/ai/budget.mjs";

const base = process.env.TEST_BASE_URL;
const mongo = process.env.TEST_MONGO_URL;
test("workspace AI settings encrypt keys, isolate tenants and reject cross-origin writes", { skip: !base || !mongo }, async () => {
  const client = await MongoClient.connect(mongo);
  try {
    async function signup(label) {
      const r = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: label, email: label + "-" + Date.now() + "@example.test", password: "739251" }) });
      assert.equal(r.status, 201);
      return r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    }
    const first = await signup("ai-first"), second = await signup("ai-second");
    const headers = cookie => ({ cookie, origin: base, "Content-Type": "application/json" });
    const payload = { action: "save", mode: "workspace", provider: "openai", model: "gpt-4.1-mini", enabled: true, key: "test-only-secret" };
    const save = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first), body: JSON.stringify(payload) });
    assert.equal(save.status, 200, await save.text());
    const stored = await client.db("postfly").collection("workspace_ai_settings").findOne({ "providers.openai.enabled": true });
    assert.match(stored.providers.openai.key, /^enc:/);
    assert.ok(!stored.providers.openai.key.includes(payload.key));
    const a = await (await fetch(base + "/api/ai-providers", { headers: headers(first) })).json();
    const b = await (await fetch(base + "/api/ai-providers", { headers: headers(second) })).json();
    assert.equal(a.settings.providers.openai.hasKey, true);
    assert.equal(b.settings.providers.openai.hasKey, false);
    assert.ok(!JSON.stringify(a).includes(payload.key));
    const backup = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first),
      body: JSON.stringify({ action: "fallback", consent: true, provider: "openai", model: payload.model }) });
    assert.equal(backup.status, 200);
    const backupSettings = await (await fetch(base + "/api/ai-providers", { headers: headers(first) })).json();
    assert.equal(backupSettings.settings.fallback.provider, "openai");
    assert.equal((await (await fetch(base + "/api/ai-providers", { headers: headers(second) })).json()).settings.fallback, null);
    const disabledBackup = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first),
      body: JSON.stringify({ action: "fallback", consent: false, provider: "openai" }) });
    assert.equal(disabledBackup.status, 200);
    const feature = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first),
      body: JSON.stringify({ action: "feature", feature: "stream", mode: "workspace", provider: "openai", model: payload.model }) });
    assert.equal(feature.status, 200);
    const streamConfig = await (await fetch(base + "/api/ai-stream", { headers: headers(first) })).json();
    assert.equal(streamConfig.provider, "openai");
    assert.ok(!JSON.stringify(streamConfig).includes(payload.key));
    const otherConfig = await (await fetch(base + "/api/ai-stream", { headers: headers(second) })).json();
    assert.equal(otherConfig.provider, "gemini");
    const denied = await fetch(base + "/api/ai-providers", { method: "POST", headers: { ...headers(first), origin: "https://example.invalid" }, body: JSON.stringify(payload) });
    assert.equal(denied.status, 403);
    const removed = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first), body: JSON.stringify({ action: "remove", provider: "openai" }) });
    assert.equal(removed.status, 200);
    const after = await (await fetch(base + "/api/ai-providers", { headers: headers(first) })).json();
    assert.equal(after.settings.mode, "unconfigured");
    assert.equal(after.settings.providers.openai.hasKey, false);
    const budget = await fetch(base + "/api/ai-providers", { method: "POST", headers: headers(first),
      body: JSON.stringify({ action: "budget", provider: "openai", monthlyRequestLimit: 2 }) });
    assert.equal(budget.status, 200);
    assert.equal((await (await fetch(base + "/api/ai-providers", { headers: headers(first) })).json()).settings.monthlyRequestLimit, 2);
    assert.equal((await (await fetch(base + "/api/ai-providers", { headers: headers(second) })).json()).settings.monthlyRequestLimit, null);
    const db = client.db("postfly"), scope = "budget-test-" + Date.now();
    await reserveAIRequest(db, scope, 2);
    await reserveAIRequest(db, scope, 2);
    await assert.rejects(reserveAIRequest(db, scope, 2), /limit reached/);
    assert.equal((await getAIUsage(db, scope)).requests, 2);
    assert.equal(validMonthlyLimit(-1), false);
    const skipped = await fetch(base + "/api/onboarding", { method: "POST", headers: headers(first),
      body: JSON.stringify({ step: "aiProviders", skipped: true }) });
    assert.equal(skipped.status, 200);
    assert.deepEqual((await (await fetch(base + "/api/onboarding", { headers: headers(first) })).json()).skipped, ["aiProviders"]);
    assert.deepEqual((await (await fetch(base + "/api/onboarding", { headers: headers(second) })).json()).skipped, []);
  } finally { await client.close(); }
});
