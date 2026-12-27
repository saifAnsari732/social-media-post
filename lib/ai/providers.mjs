import { parseAIImage } from "./image.mjs";
import { assertSafeExternalUrlWithDns } from "../security/crypto.js";
import { acquireAISlot } from "./concurrency.mjs";
import { configuredAIRates, estimateAIUsage } from "./usage.mjs";
import { recordByokUsage } from "./budget.mjs";

const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|\[::1\]$|fc|fd|fe80)/i;

// Built-in provider endpoints are fixed. Custom OpenAI-compatible providers require strict public HTTPS validation.
export const PROVIDERS = {
  openai: {
    label: "OpenAI",
    models: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"],
    structured: true,
    streaming: true,
    vision: true
  },
  gemini: {
    label: "Google Gemini",
    models: ["gemini-2.5-flash", "gemini-2.5-pro"],
    structured: true,
    streaming: true,
    vision: true
  },
  anthropic: {
    label: "Anthropic Claude",
    models: ["claude-sonnet-4-6", "claude-haiku-4-5-20251001"],
    structured: true,
    streaming: true,
    vision: true
  },
  groq: {
    label: "Groq",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "meta-llama/llama-4-scout-17b-16e-instruct"],
    structured: true,
    streaming: true,
    vision: true,
    openaiCompatEndpoint: "https://api.groq.com/openai/v1/chat/completions"
  },
  openrouter: {
    label: "OpenRouter",
    models: ["openai/gpt-4.1-mini", "anthropic/claude-sonnet-4", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct"],
    structured: true,
    streaming: true,
    vision: true,
    openaiCompatEndpoint: "https://openrouter.ai/api/v1/chat/completions"
  },
  mistral: {
    label: "Mistral AI",
    models: ["mistral-large-latest", "mistral-small-latest", "pixtral-large-latest"],
    structured: true,
    streaming: true,
    vision: true,
    openaiCompatEndpoint: "https://api.mistral.ai/v1/chat/completions"
  },
  custom: {
    label: "Custom OpenAI-Compatible",
    models: ["custom-model"],
    structured: true,
    streaming: true,
    vision: true,
    requiresBaseUrl: true
  }
};

export const AI_TASKS = {
  composer: "AI Content Generation",
  captions: "AI Caption Generator",
  hashtags: "AI Hashtag Generator",
  creative_studio: "AI Creative Studio",
  marketing: "AI Marketing Research",
  competitor_research: "AI Competitor Research",
  stream: "AI Chat Assistant",
  automation: "Inbox automated replies",
  campaign_builder: "AI Campaign Builder",
  media_analysis: "AI Media Analysis",
  gmb: "Google Business Assistant"
};

export function maskApiKey(rawKey) {
  const s = String(rawKey || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function validateCustomBaseUrl(baseUrl) {
  const raw = String(baseUrl || "").trim();
  if (!raw) throw new Error("Custom provider base URL is required.");
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Custom provider base URL is invalid.");
  }
  if (parsed.protocol !== "https:") throw new Error("Custom provider base URL must use HTTPS.");
  if (parsed.username || parsed.password) throw new Error("Custom provider base URL must not contain credentials.");
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".") || PRIVATE_HOST_RE.test(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Custom provider host is blocked for SSRF protection.");
  }
  if (parsed.search || parsed.hash) throw new Error("Custom provider base URL must not contain a query or fragment.");
  const normalized = parsed.href.replace(/\/+$/, "");
  const approved = (process.env.AI_CUSTOM_ALLOWED_BASE_URLS || "").split(",").map(value => {
    try { return new URL(value.trim()).href.replace(/\/+$/, ""); } catch { return ""; }
  }).filter(Boolean);
  if (!approved.includes(normalized)) throw new Error("Custom provider endpoint is not approved by the platform.");
  return normalized;
}

export function validSelection(provider, model, baseUrl = null) {
  if (!Object.hasOwn(PROVIDERS, provider)) return false;
  if (provider === "custom") {
    if (typeof model !== "string" || !/^[a-zA-Z0-9._:/-]{2,120}$/.test(model.trim())) return false;
    if (baseUrl !== null) {
      try {
        validateCustomBaseUrl(baseUrl);
      } catch {
        return false;
      }
    }
    return true;
  }
  return PROVIDERS[provider].models.includes(model);
}

export function isOpenAICompatible(provider) {
  return Boolean(PROVIDERS[provider]?.openaiCompatEndpoint || provider === "custom");
}

export function resolveOpenAICompatEndpoint(provider, baseUrl = null) {
  if (provider === "custom") {
    const clean = validateCustomBaseUrl(baseUrl);
    return clean.endsWith("/chat/completions") ? clean : `${clean}/chat/completions`;
  }
  return PROVIDERS[provider]?.openaiCompatEndpoint || null;
}

export async function generateWithProvider(options) {
  const release = await acquireAISlot(options.execution?.db, options.execution?.organizationId);
  let active = options;
  try {
    let result;
    try { result = await generateProviderRequest(active); }
    catch (error) {
      if (!error.transientGateway || !options.fallback || options.signal?.aborted ||
          options.fallback.provider === options.provider || !options.execution?.db) throw error;
      active = { ...options, ...options.fallback, fallback: null };
      await recordByokUsage(options.execution.db, options.execution.organizationId, {
        provider: active.provider, model: active.model, feature: options.execution.feature || "fallback" });
      result = await generateProviderRequest(active);
    }
    const estimate = estimateAIUsage(active.provider, active.model, result.usage, configuredAIRates());
    if (options.execution?.db) await options.execution.db.collection("ai_execution_audit").insertOne({
      organizationId: options.execution.organizationId, feature: options.execution.feature || "default",
      provider: active.provider, model: active.model, fallbackUsed: active !== options, usage: estimate, status: "completed", at: new Date()
    }).catch(() => {});
    return { ...result, usageEstimate: estimate, executedProvider: active.provider, executedModel: active.model };
  }
  catch (error) {
    if (options.execution?.db) await options.execution.db.collection("ai_execution_audit").insertOne({
      organizationId: options.execution.organizationId, feature: options.execution.feature || "default",
      provider: active.provider, model: active.model, fallbackUsed: active !== options, status: "failed", at: new Date()
    }).catch(() => {});
    throw error;
  }
  finally { await release().catch(() => {}); }
}

async function generateProviderRequest({
  provider,
  model,
  key,
  baseUrl = null,
  prompt,
  image = null,
  signal,
  json = false,
  retries = 2,
  validateEndpoint = assertSafeExternalUrlWithDns,
  fetcher = fetch
}) {
  if (!validSelection(provider, model, provider === "custom" ? baseUrl : null) || !key || typeof prompt !== "string" || prompt.length > 100000) {
    throw new Error("Invalid AI configuration or input.");
  }

  const visual = parseAIImage(image);
  let url, headers, body;

  if (provider === "openai") {
    url = "https://api.openai.com/v1/responses";
    headers = { Authorization: "Bearer " + key };
    body = {
      model,
      input: visual
        ? [{ role: "user", content: [{ type: "input_text", text: prompt }, { type: "input_image", image_url: visual.url }] }]
        : prompt,
      max_output_tokens: 2048,
      ...(json ? { text: { format: { type: "json_object" } } } : {})
    };
  } else if (provider === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
    const text = prompt + (json ? "\nReturn a JSON object only." : "");
    body = {
      model,
      max_tokens: 2048,
      messages: [
        {
          role: "user",
          content: visual
            ? [{ type: "image", source: { type: "base64", media_type: visual.mime, data: visual.data } }, { type: "text", text }]
            : text
        }
      ]
    };
  } else if (isOpenAICompatible(provider)) {
    url = resolveOpenAICompatEndpoint(provider, baseUrl);
    headers = {
      Authorization: "Bearer " + key,
      ...(provider === "openrouter" ? { "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "https://postflyr.kisandigital.org", "X-Title": "Postflyr" } : {})
    };
    const userContent = visual
      ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: visual.url } }]
      : prompt;
    body = {
      model,
      messages: [{ role: "user", content: userContent }],
      max_tokens: 2048,
      ...(json ? { response_format: { type: "json_object" } } : {})
    };
  } else {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
    headers = { "x-goog-api-key": key };
    body = {
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }, ...(visual ? [{ inlineData: { mimeType: visual.mime, data: visual.data } }] : [])]
        }
      ],
      generationConfig: {
        maxOutputTokens: 2048,
        ...(json ? { responseMimeType: "application/json" } : {})
      }
    };
  }

  if (provider === "custom") await validateEndpoint(url);
  let response;
  const maxAttempts = Math.min(Math.max(Math.floor(Number(retries) || 0), 0), 2) + 1;
  const deadline = AbortSignal.timeout(45000);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetcher(url, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: combined,
        redirect: "error"
      });
    } catch {
      if (combined.aborted) throw new Error("AI request canceled or timed out.");
      throw new Error("AI provider unavailable or request timed out.");
    }
    if (response.ok) break;
    if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
      await response.body?.cancel().catch(() => {});
      await new Promise((resolve, reject) => {
        if (combined.aborted) return reject(new Error("AI request canceled."));
        const onAbort = () => { clearTimeout(timer); reject(new Error("AI request canceled.")); };
        const timer = setTimeout(() => { combined.removeEventListener("abort", onAbort); resolve(); }, 300 * 2 ** (attempt - 1));
        combined.addEventListener("abort", onAbort, { once: true });
      });
      continue;
    }
    if ([401, 403].includes(response.status)) throw new Error("Provider rejected the key or model access.");
    if (response.status === 429) throw new Error("Provider quota or rate limit reached.");
    const error = new Error("AI provider request failed (" + response.status + ").");
    error.transientGateway = [502, 503, 504].includes(response.status);
    throw error;
  }

  const data = await response.json().catch(() => {
    throw new Error("Invalid provider response.");
  });

  const text =
    provider === "openai"
      ? (data.output || []).flatMap((o) => o.content || []).filter((c) => c.type === "output_text").map((c) => c.text).join("")
      : provider === "anthropic"
        ? (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("")
        : isOpenAICompatible(provider)
          ? String(data.choices?.[0]?.message?.content || "")
          : (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");

  if (!text) throw new Error("Provider returned no text.");
  let structured;
  if (json) {
    const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
    try {
      structured = JSON.parse(cleaned);
    } catch {
      throw new Error("Provider returned invalid JSON.");
    }
    if (!structured || Array.isArray(structured) || typeof structured !== "object") {
      throw new Error("Expected a JSON object.");
    }
  }
  return { text, ...(json ? { structured } : {}), usage: data.usage || data.usageMetadata || null };
}
