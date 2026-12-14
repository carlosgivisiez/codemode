/**
 * Shared Gemini API helper & token telemetry tracker.
 *
 * Isolates rate-limit retry logic and token accounting so `standardHarness.js`
 * and `codeModeHarness.js` remain focused purely on their agent control loops.
 */

// Gemini implicit/explicit context caching bills cached prompt tokens at 25% of base input price (75% discount)
export const CACHED_TOKEN_COST_WEIGHT = 0.25;

export function createMetricsTracker() {
  return {
    turns: 0,
    inputTokens: 0,
    cachedTokens: 0,
    uncachedInputTokens: 0,
    effectiveInputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    totalTokens: 0,
    peakContextTokens: 0,
    perTurnTokens: [],
  };
}

export function recordUsage(metrics, usageMetadata) {
  metrics.turns += 1;
  if (!usageMetadata) return;

  const prompt = usageMetadata.promptTokenCount ?? 0;
  const candidates = usageMetadata.candidatesTokenCount ?? 0;
  const thoughts = usageMetadata.thoughtsTokenCount ?? 0;
  const cached = Math.min(prompt, usageMetadata.cachedContentTokenCount ?? 0);
  const uncached = Math.max(0, prompt - cached);
  const effectiveInput = uncached + Math.round(cached * CACHED_TOKEN_COST_WEIGHT);
  const total = usageMetadata.totalTokenCount ?? prompt + candidates + thoughts;

  metrics.inputTokens += prompt;
  metrics.cachedTokens += cached;
  metrics.uncachedInputTokens += uncached;
  metrics.effectiveInputTokens += effectiveInput;
  metrics.outputTokens += candidates;
  metrics.thinkingTokens += thoughts;
  metrics.totalTokens += total;

  if (prompt > metrics.peakContextTokens) {
    metrics.peakContextTokens = prompt;
  }

  metrics.perTurnTokens.push({
    turn: metrics.turns,
    prompt,
    cached,
    uncached,
    effectiveInput,
    candidates,
    thoughts,
    total,
  });
}

/**
 * Calls `client.models.generateContent` while measuring pure active LLM time.
 * If Google AI Studio's Free Tier hits a per-minute (RPM) rate limit, it pauses
 * and retries WITHOUT adding that cooldown sleep to the benchmark timer.
 */
export async function callModel(
  client,
  params,
  verbose = false,
  { sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), maxAttempts = 8 } = {}
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startedAt = performance.now();
    try {
      const response = await client.models.generateContent(params);
      return { response, llmElapsedMs: performance.now() - startedAt };
    } catch (err) {
      const msg = String(err?.message || err);

      // Fail fast if the daily Free-Tier request cap (RPD) is exhausted
      if (msg.includes("PerDay") || msg.includes("requests per day limit exceeded")) {
        throw new Error(`Daily Free-Tier quota (RPD) exhausted for model: ${params.model}`);
      }

      const isRetryable =
        err?.status === 429 ||
        err?.status === 503 ||
        msg.includes('"code":429') ||
        msg.includes('"code":503') ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("UNAVAILABLE");

      if (!isRetryable || attempt === maxAttempts) throw err;

      const match = msg.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"|retry in (\d+(?:\.\d+)?)s/i);
      const parsed = match ? Math.ceil(Number(match[1] || match[2])) + 2 : 15;
      const waitSec = Math.min(Math.max(parsed, 5), 25);

      if (verbose) {
        console.log(`    [Free-tier RPM limit hit — pausing ${waitSec}s, excluded from benchmark timer]`);
      }
      await sleepFn(waitSec * 1000);
    }
  }
}
