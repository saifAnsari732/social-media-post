// Rates are optional operator-supplied USD per million tokens. Unknown pricing
// stays null so estimates cannot be mistaken for billed amounts.
export function estimateAIUsage(provider, model, usage, rates = {}) {
  const input = usage?.input_tokens ?? usage?.prompt_tokens ?? usage?.promptTokenCount;
  const output = usage?.output_tokens ?? usage?.completion_tokens ?? usage?.candidatesTokenCount;
  const valid = value => Number.isSafeInteger(value) && value >= 0;
  const inputTokens = valid(input) ? input : null;
  const outputTokens = valid(output) ? output : null;
  const rate = rates?.[`${provider}:${model}`];
  const priced = inputTokens !== null && outputTokens !== null &&
    Number.isFinite(rate?.input) && rate.input >= 0 && Number.isFinite(rate?.output) && rate.output >= 0;
  return { inputTokens, outputTokens, estimatedUsd: priced ? (inputTokens * rate.input + outputTokens * rate.output) / 1000000 : null };
}

export function configuredAIRates() {
  try { return JSON.parse(process.env.AI_TOKEN_RATES_JSON || "{}"); } catch { return {}; }
}
