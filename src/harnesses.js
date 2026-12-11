import vm from "node:vm";
import { Type } from "@google/genai";
import {
  STANDARD_FUNCTION_DECLARATIONS,
  CODE_MODE_TYPE_DECLARATIONS,
} from "./mockBackend.js";

function createMetricsTracker() {
  return {
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    cachedTokens: 0,
    totalTokens: 0,
    peakContextTokens: 0,
    perTurnTokens: [],
  };
}

function recordUsage(metrics, usageMetadata) {
  metrics.turns += 1;
  if (!usageMetadata) return;
  const prompt = usageMetadata.promptTokenCount ?? 0;
  const candidates = usageMetadata.candidatesTokenCount ?? 0;
  const thoughts = usageMetadata.thoughtsTokenCount ?? 0;
  const cached = usageMetadata.cachedContentTokenCount ?? 0;
  const total = usageMetadata.totalTokenCount ?? prompt + candidates + thoughts;

  metrics.inputTokens += prompt;
  metrics.outputTokens += candidates;
  metrics.thinkingTokens += thoughts;
  metrics.cachedTokens += cached;
  metrics.totalTokens += total;
  if (prompt > metrics.peakContextTokens) {
    metrics.peakContextTokens = prompt;
  }
  metrics.perTurnTokens.push({
    turn: metrics.turns,
    prompt,
    candidates,
    thoughts,
    total,
  });
}

/**
 * HARNESS A: Current Standard Agentic Loop (Parallel JSON Function Calling)
 * Exposes all 14 MCP-style tools as individual JSON Schema declarations.
 */
async function callGenerateContent(client, params, verbose = false) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const t0 = performance.now();
    try {
      const response = await client.models.generateContent(params);
      return { response, llmElapsedMs: performance.now() - t0 };
    } catch (err) {
      const msg = String(err?.message || err);
      const isDailyQuota =
        msg.includes("PerDay") || msg.includes("requests per day limit exceeded");
      if (isDailyQuota) {
        throw new Error(`Daily Free-Tier quota (RPD) exhausted for model: ${params.model}`);
      }
      const isRetryable =
        err?.status === 429 ||
        err?.status === 503 ||
        msg.includes('"code":429') ||
        msg.includes('"code":503') ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("UNAVAILABLE");
      if (!isRetryable || attempt === 8) throw err;

      // Parse suggested retryDelay (e.g. "retryDelay":"12s" or "retry in 6.1s"), capped at 25s for RPM windows
      const match = msg.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"|retry in (\d+(?:\.\d+)?)s/i);
      const parsed = match ? Math.ceil(Number(match[1] || match[2])) + 2 : 15;
      const waitSec = Math.min(Math.max(parsed, 5), 25);
      if (verbose) {
        console.log(`    [Free-tier RPM limit hit — pausing ${waitSec}s, excluded from benchmark timer]`);
      }
      await new Promise((r) => setTimeout(r, waitSec * 1000));
    }
  }
}

export async function runStandardHarness({
  client,
  model,
  taskPrompt,
  env,
  thinkingLevel = null,
  maxTurns = 15,
  verbose = false,
}) {
  let activeMs = 0;
  const metrics = createMetricsTracker();
  const trace = [];

  const systemInstruction = [
    "You are an engineering automation agent connected to Linear, GitHub, Slack, and internal ops tools.",
    "Complete the user's task accurately using the provided tools.",
    "When multiple independent tool calls can be made at the same time, emit them in parallel in a single turn.",
    "Be concise and accurate in your final summary.",
  ].join(" ");

  const contents = [{ role: "user", parts: [{ text: taskPrompt }] }];
  let finalText = "";

  for (let turn = 1; turn <= maxTurns; turn++) {
    const { response, llmElapsedMs } = await callGenerateContent(
      client,
      {
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
          tools: [{ functionDeclarations: STANDARD_FUNCTION_DECLARATIONS }],
        },
      },
      verbose
    );
    activeMs += llmElapsedMs;

    recordUsage(metrics, response.usageMetadata);

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      // Preserve candidate content verbatim (retains thoughtSignature for Gemini 2.5 / 3 / 4 models)
      contents.push(candidateContent);
    }

    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      finalText = response.text ?? "";
      trace.push({ turn, type: "final_answer", text: finalText });
      break;
    }

    if (verbose) {
      console.log(
        `  [Standard Turn ${turn}] ${calls.length} function call(s): ${calls
          .map((c) => c.name)
          .slice(0, 5)
          .join(", ")}${calls.length > 5 ? ` (+${calls.length - 5} more)` : ""}`
      );
    }

    trace.push({
      turn,
      type: "tool_calls",
      count: calls.length,
      names: calls.map((c) => c.name),
    });

    // Execute all tool calls requested in this turn concurrently
    const toolT0 = performance.now();
    const responseParts = await Promise.all(
      calls.map(async (fc) => {
        const fn = env.flatTools[fc.name];
        let payload;
        try {
          if (!fn) throw new Error(`Unknown tool: ${fc.name}`);
          const output = await fn(fc.args ?? {});
          payload = { output };
        } catch (err) {
          payload = { error: String(err?.message || err) };
        }
        return {
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: payload,
          },
        };
      })
    );
    activeMs += performance.now() - toolT0;

    contents.push({ role: "user", parts: responseParts });
  }

  return {
    mode: "standard",
    finalText,
    durationMs: Math.round(activeMs),
    metrics,
    backendCalls: env.stats.totalToolCalls,
    callsByTool: env.stats.callsByTool,
    trace,
  };
}

/**
 * HARNESS B: Code Mode (`exec` Single-Tool Sandbox)
 * Collapses the entire 14-tool catalog into 1 `exec({ code })` tool with compact .d.ts types.
 */
export function buildExecToolDeclaration() {
  return {
    name: "exec",
    description: `Execute an async JavaScript body inside an isolated sandbox.
Rules:
- Write top-level statements directly using \`await\` (do NOT wrap your code in \`(async () => { ... })()\`). No \`import\` or \`require\`.
- Use \`Promise.all(...)\` to fan out independent calls concurrently.
- IMPORTANT: Return values and intermediate variables stay inside the sandbox. ONLY strings passed to \`text(str)\` enter your LLM context window!
- When a task requires semantic reading/judgment (e.g. comparing bug descriptions to detect true semantic duplicates), fetch and print the relevant items via \`text()\` in Turn 1 (optionally caching via \`store(key, data)\`), then execute mutations in Turn 2.

Available globals & TypeScript declarations:
${CODE_MODE_TYPE_DECLARATIONS}`,
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: {
          type: Type.STRING,
          description: "Async JavaScript code body to run in the sandbox.",
        },
      },
      required: ["code"],
    },
  };
}

async function executeInSandbox({ code, tools, kvStore, timeoutMs = 15000 }) {
  const emittedText = [];
  const textFn = (val) => {
    emittedText.push(typeof val === "string" ? val : JSON.stringify(val, null, 2));
  };

  const sandboxGlobals = {
    tools,
    text: textFn,
    store: (key, value) => {
      kvStore.set(String(key), structuredClone(value));
    },
    load: (key) => {
      const val = kvStore.get(String(key));
      return val === undefined ? undefined : structuredClone(val);
    },
    console: {
      log: (...args) => textFn(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
      warn: (...args) => textFn(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
      error: (...args) => textFn(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
    },
    Promise,
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Error,
  };

  const context = vm.createContext(sandboxGlobals);

  // Strip accidental markdown fences and unwrap unawaited top-level async IIFEs if present
  let cleanedCode = String(code || "")
    .trim()
    .replace(/^```(?:javascript|typescript|js|ts)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (/^\(\s*async\s*(?:function\s*\(\s*\)|\(\s*\)\s*=>)\s*\{[\s\S]*\}\s*\)\s*\(\s*\)\s*;?$/.test(cleanedCode)) {
    cleanedCode = `await ${cleanedCode}`;
  }

  const wrappedSource = `(async () => {\n${cleanedCode}\n})()`;

  let timer;
  try {
    const script = new vm.Script(wrappedSource, { filename: "codemode-exec.js" });
    const executionPromise = script.runInContext(context);
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Sandbox timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    await Promise.race([executionPromise, timeoutPromise]);
    return {
      ok: true,
      output:
        emittedText.join("\n") ||
        "(Script executed successfully with no text() output.)",
    };
  } catch (err) {
    return {
      ok: false,
      error: `${err?.name || "Error"}: ${err?.message || String(err)}`,
      partialOutput: emittedText.join("\n"),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runCodeModeHarness({
  client,
  model,
  taskPrompt,
  env,
  thinkingLevel = null,
  maxTurns = 10,
  verbose = false,
}) {
  let activeMs = 0;
  const metrics = createMetricsTracker();
  const kvStore = new Map();
  const execDeclaration = buildExecToolDeclaration();
  const scripts = [];
  const trace = [];

  const systemInstruction = [
    "You are an engineering automation agent operating in Code Mode.",
    "You have a single `exec` tool that runs async JavaScript against typed `tools.*` APIs in an isolated sandbox.",
    "Chain dependent API calls, loops, `Promise.all`, and deterministic filtering directly inside `exec`, and emit only concise results via `text()`.",
    "If a task requires human-like semantic comprehension over text (rather than deterministic rules), inspect the text via `text()` first before mutating state.",
  ].join(" ");

  const contents = [{ role: "user", parts: [{ text: taskPrompt }] }];
  let finalText = "";

  for (let turn = 1; turn <= maxTurns; turn++) {
    const { response, llmElapsedMs } = await callGenerateContent(
      client,
      {
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
          tools: [{ functionDeclarations: [execDeclaration] }],
        },
      },
      verbose
    );
    activeMs += llmElapsedMs;

    recordUsage(metrics, response.usageMetadata);

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      finalText = response.text ?? "";
      trace.push({ turn, type: "final_answer", text: finalText });
      break;
    }

    const responseParts = [];
    for (const fc of calls) {
      const code = fc.args?.code ?? "";
      scripts.push({ turn, code });

      if (verbose) {
        const lineCount = code.trim().split("\n").length;
        console.log(`  [Code Mode Turn ${turn}] exec() called (${lineCount} lines of JS)`);
      }

      const execT0 = performance.now();
      const result = await executeInSandbox({
        code,
        tools: env.tools,
        kvStore,
      });
      activeMs += performance.now() - execT0;

      trace.push({
        turn,
        type: "exec",
        ok: result.ok,
        codeLines: code.trim().split("\n").length,
        emittedChars: (result.output ?? result.partialOutput ?? "").length,
      });

      responseParts.push({
        functionResponse: {
          ...(fc.id ? { id: fc.id } : {}),
          name: fc.name,
          response: result.ok
            ? { output: result.output }
            : { error: result.error, partialOutput: result.partialOutput },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return {
    mode: "codemode",
    finalText,
    durationMs: Math.round(activeMs),
    metrics,
    backendCalls: env.stats.totalToolCalls,
    callsByTool: env.stats.callsByTool,
    scripts,
    trace,
  };
}
