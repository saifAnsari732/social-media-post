import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_TASKS,
  PROVIDERS,
  generateWithProvider,
  maskApiKey,
  validSelection,
  validateCustomBaseUrl
} from "../lib/ai/providers.mjs";
import { streamWithProvider } from "../lib/ai/stream.mjs";
import { parseAIImage } from "../lib/ai/image.mjs";
import { assertSafeExternalUrlWithDns } from "../lib/security/crypto.js";
import { estimateAIUsage } from "../lib/ai/usage.mjs";

process.env.AI_CUSTOM_ALLOWED_BASE_URLS = "https://api.example.com/v1,https://llm.example.com/v1";

test("token estimates use configured rates only and preserve unknown usage", () => {
  assert.deepEqual(estimateAIUsage("openai", "model", { input_tokens: 100, output_tokens: 50 },
    { "openai:model": { input: 2, output: 4 } }), { inputTokens: 100, outputTokens: 50, estimatedUsd: 0.0004 });
  assert.deepEqual(estimateAIUsage("gemini", "model", null), { inputTokens: null, outputTokens: null, estimatedUsd: null });
});

test("fallback uses the explicitly supplied backup only for gateway failures", async () => {
  const audit = [];
  const db = { collection: name => ({ deleteOne: async () => {}, insertOne: async row => { if (name === "ai_execution_audit") audit.push(row); },
    updateOne: async () => ({ modifiedCount: 1 }) }) };
  const options = { provider: "gemini", model: PROVIDERS.gemini.models[0], key: "primary", prompt: "hello", retries: 0,
    fallback: { provider: "openai", model: PROVIDERS.openai.models[0], key: "backup" }, execution: { db, organizationId: "a" } };
  const hosts = [];
  const result = await generateWithProvider({ ...options, fetcher: async url => {
    hosts.push(new URL(url).hostname);
    return hosts.length === 1 ? new Response("", {status: 503}) : Response.json({output: [{content: [{type: "output_text", text: "ok"}]}]});
  } });
  assert.equal(result.executedProvider, "openai");
  assert.equal(audit[0].fallbackUsed, true);
  assert.equal(hosts.length, 2);
  let calls = 0;
  await assert.rejects(generateWithProvider({ ...options, fetcher: async () => { calls++; return new Response("", {status: 401}); } }));
  assert.equal(calls, 1);
});

test("custom provider rejects a hostname resolving to private addresses before sending keys", async () => {
  let sent = false;
  await assert.rejects(generateWithProvider({ provider: "custom", model: "test-model", key: "secret",
    baseUrl: "https://llm.example.com/v1", prompt: "test",
    validateEndpoint: url => assertSafeExternalUrlWithDns(url, async () => [{ address: "127.0.0.1" }]),
    fetcher: async () => { sent = true; } }), /SSRF/);
  assert.equal(sent, false);
});

test("transient gateway failures retry within a bound and cancellation stops retries", async () => {
  const config = { provider: "gemini", model: PROVIDERS.gemini.models[0], key: "test", prompt: "hello" };
  let calls = 0;
  const result = await generateWithProvider({ ...config, fetcher: async () => ++calls === 1
    ? new Response("unavailable", { status: 503 })
    : Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }) });
  assert.equal(result.text, "ok");
  assert.equal(calls, 2);
  const controller = new AbortController();
  calls = 0;
  await assert.rejects(generateWithProvider({ ...config, signal: controller.signal, fetcher: async () => {
    calls++; controller.abort(); return new Response("unavailable", { status: 503 });
  } }), /canceled/);
  assert.equal(calls, 1);
});

test("image context is bounded and mapped to each provider", async () => {
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVZkAAAAASUVORK5CYII=";
  assert.equal(parseAIImage(image).mime, "image/png");
  assert.throws(() => parseAIImage("https://example.com/image.png"));
  assert.throws(() => parseAIImage("data:image/png;base64,AAAA"));
  for (const provider of Object.keys(PROVIDERS)) {
    const baseUrl = provider === "custom" ? "https://llm.example.com/v1" : null;
    await generateWithProvider({
      provider,
      model: PROVIDERS[provider].models[0],
      key: "test",
      baseUrl,
      validateEndpoint: async () => {},
      prompt: "Describe",
      image,
      fetcher: async (_url, options) => {
        const body = JSON.parse(options.body);
        if (provider === "openai") {
          assert.equal(body.input[0].content[1].image_url, image);
          return Response.json({ output: [{ content: [{ type: "output_text", text: "ok" }] }] });
        }
        if (provider === "anthropic") {
          assert.equal(body.messages[0].content[0].source.media_type, "image/png");
          return Response.json({ content: [{ type: "text", text: "ok" }] });
        }
        if (["groq", "openrouter", "mistral", "custom"].includes(provider)) {
          assert.equal(body.messages[0].content[1].image_url.url, image);
          return Response.json({ choices: [{ message: { content: "ok" } }] });
        }
        assert.equal(body.contents[0].parts[1].inlineData.mimeType, "image/png");
        return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] });
      }
    });
  }
});

test("provider model selection rejects arbitrary endpoints and models, and custom provider blocks SSRF hosts", () => {
  assert.equal(validSelection("https://example.com", "x"), false);
  assert.equal(validSelection("openai", "unknown"), false);
  for (const [p, v] of Object.entries(PROVIDERS)) {
    assert.equal(validSelection(p, v.models[0], p === "custom" ? "https://api.example.com/v1" : null), true);
  }
  assert.throws(() => validateCustomBaseUrl("http://api.example.com/v1"), /HTTPS/);
  assert.throws(() => validateCustomBaseUrl("https://127.0.0.1/v1"), /SSRF/);
  assert.throws(() => validateCustomBaseUrl("https://169.254.169.254/latest"), /SSRF/);
  assert.throws(() => validateCustomBaseUrl("https://10.0.0.5/v1"), /SSRF/);
  assert.throws(() => validateCustomBaseUrl("https://unapproved.example.com/v1"), /not approved/);
  assert.throws(() => validateCustomBaseUrl("https://api.example.com/v2"), /not approved/);
  assert.equal(maskApiKey("sk-live-1234567890abcd"), "sk-l••••abcd");
  assert.ok(Object.keys(AI_TASKS).length >= 9);
});

test("all adapters use fixed endpoints (or validated custom HTTPS) and parse structured responses", async () => {
  const fixtures = {
    openai: { output: [{ content: [{ type: "output_text", text: '{"title":"A"}' }] }] },
    anthropic: { content: [{ type: "text", text: '{"title":"A"}' }] },
    gemini: { candidates: [{ content: { parts: [{ text: '{"title":"A"}' }] } }] },
    groq: { choices: [{ message: { content: '{"title":"A"}' } }] },
    openrouter: { choices: [{ message: { content: '{"title":"A"}' } }] },
    mistral: { choices: [{ message: { content: '{"title":"A"}' } }] },
    custom: { choices: [{ message: { content: '{"title":"A"}' } }] }
  };
  const hosts = {
    openai: "api.openai.com",
    anthropic: "api.anthropic.com",
    gemini: "generativelanguage.googleapis.com",
    groq: "api.groq.com",
    openrouter: "openrouter.ai",
    mistral: "api.mistral.ai",
    custom: "llm.example.com"
  };
  for (const provider of Object.keys(fixtures)) {
    const result = await generateWithProvider({
      provider,
      model: PROVIDERS[provider].models[0],
      key: "test-key",
      baseUrl: provider === "custom" ? "https://llm.example.com/v1" : null,
      validateEndpoint: async () => {},
      prompt: "test",
      json: true,
      fetcher: async (url, options) => {
        assert.equal(new URL(url).hostname, hosts[provider]);
        assert.equal(options.redirect, "error");
        assert.ok(!url.includes("test-key"));
        return Response.json(fixtures[provider]);
      }
    });
    assert.equal(result.structured.title, "A");
  }
});

test("provider failures do not leak credentials or silently fall back", async () => {
  for (const status of [401, 403, 429, 503]) {
    let calls = 0;
    await assert.rejects(
      generateWithProvider({
        provider: "openai",
        model: PROVIDERS.openai.models[0],
        key: "secret",
        prompt: "test",
        fetcher: async () => {
          calls++;
          return new Response("secret", { status });
        }
      }),
      (e) => !e.message.includes("secret")
    );
    assert.equal(calls, status === 503 ? 3 : 1);
  }
  await assert.rejects(
    generateWithProvider({
      provider: "gemini",
      model: PROVIDERS.gemini.models[0],
      key: "secret",
      prompt: "test",
      fetcher: async () => {
        throw Error("secret");
      }
    }),
    /unavailable/
  );
});

test("streaming adapters parse split SSE events across all 7 providers", async () => {
  const events = {
    openai: { type: "response.output_text.delta", delta: "Hello" },
    anthropic: { type: "content_block_delta", delta: { text: "Hello" } },
    gemini: { candidates: [{ content: { parts: [{ text: "Hello" }] } }] },
    groq: { choices: [{ delta: { content: "Hello" } }] },
    openrouter: { choices: [{ delta: { content: "Hello" } }] },
    mistral: { choices: [{ delta: { content: "Hello" } }] },
    custom: { choices: [{ delta: { content: "Hello" } }] }
  };
  for (const [provider, event] of Object.entries(events)) {
    const bytes = new TextEncoder().encode("data: " + JSON.stringify(event) + "\r\n\r\n");
    const body = new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, 9));
        c.enqueue(bytes.slice(9));
        c.close();
      }
    });
    let text = "";
    for await (const chunk of streamWithProvider({
      provider,
      model: PROVIDERS[provider].models[0],
      key: "test",
      baseUrl: provider === "custom" ? "https://llm.example.com/v1" : null,
      validateEndpoint: async () => {},
      prompt: "hello",
      fetcher: async () => new Response(body)
    })) {
      text += chunk;
    }
    assert.equal(text, "Hello");
  }
});
