import { isOpenAICompatible, resolveOpenAICompatEndpoint, validSelection } from "./providers.mjs";
import { assertSafeExternalUrlWithDns } from "../security/crypto.js";
import { acquireAISlot } from "./concurrency.mjs";

// Parse SSE across arbitrary network chunk boundaries.
export async function* readEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replace(/\r/g, "");
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = block
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data && data !== "[DONE]") {
          try {
            yield JSON.parse(data);
          } catch {
            throw new Error("Invalid provider stream.");
          }
        }
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function* streamWithProvider(options) {
  const release = await acquireAISlot(options.execution?.db, options.execution?.organizationId);
  try { yield* streamProviderRequest(options); }
  finally { await release().catch(() => {}); }
}

async function* streamProviderRequest({ provider, model, key, baseUrl = null, prompt, signal, fetcher = fetch, validateEndpoint = assertSafeExternalUrlWithDns }) {
  if (!validSelection(provider, model, provider === "custom" ? baseUrl : null) || !key || typeof prompt !== "string" || prompt.length > 100000) {
    throw new Error("Invalid AI configuration or input.");
  }

  let url, headers, body;
  if (provider === "openai") {
    url = "https://api.openai.com/v1/responses";
    headers = { Authorization: "Bearer " + key };
    body = { model, input: prompt, stream: true, max_output_tokens: 2048 };
  } else if (provider === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
    body = { model, max_tokens: 2048, stream: true, messages: [{ role: "user", content: prompt }] };
  } else if (isOpenAICompatible(provider)) {
    url = resolveOpenAICompatEndpoint(provider, baseUrl);
    headers = {
      Authorization: "Bearer " + key,
      ...(provider === "openrouter" ? { "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "https://postflyr.kisandigital.org", "X-Title": "Postflyr" } : {})
    };
    body = { model, messages: [{ role: "user", content: prompt }], stream: true, max_tokens: 2048 };
  } else {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":streamGenerateContent?alt=sse";
    headers = { "x-goog-api-key": key };
    body = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 2048 } };
  }

  if (provider === "custom") await validateEndpoint(url);
  const timeout = AbortSignal.timeout(45000);
  let res;
  try {
    res = await fetcher(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: "error"
    });
  } catch {
    throw new Error("AI provider unavailable.");
  }
  if (!res.ok || !res.body) throw new Error("AI provider request failed.");

  for await (const event of readEvents(res.body)) {
    if (event.error || event.type === "error" || event.type === "response.failed") {
      throw new Error("AI provider stream failed.");
    }
    const text =
      provider === "openai"
        ? event.type === "response.output_text.delta"
          ? event.delta
          : ""
        : provider === "anthropic"
          ? event.delta?.text
          : isOpenAICompatible(provider)
            ? event.choices?.[0]?.delta?.content || ""
            : event.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("");
    if (text) yield text;
  }
}
