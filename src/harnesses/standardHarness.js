/**
 * HARNESS A: Standard Multi-Tool Agentic Loop (Control)
 *
 * Architecture:
 * 1. Sends all 14 JSON Schema tool declarations to the LLM on every turn.
 * 2. Model emits one or more structured `functionCall` objects (supports parallel calls).
 * 3. Harness executes those calls concurrently and appends the FULL raw JSON payloads
 *    directly into `contents` (conversation history).
 * 4. Repeats until the model emits a plain-text final answer.
 *
 * Key Bottleneck: Every data dependency (`listProjects -> listIssues -> archiveIssue`)
 * requires a full LLM round-trip, and raw API JSON accumulates permanently in context.
 */

import { STANDARD_FUNCTION_DECLARATIONS } from "../schemas/standardSchemas.js";
import { createMetricsTracker, recordUsage, callModel } from "./llmClient.js";

const SYSTEM_INSTRUCTION = [
  "You are an engineering automation agent connected to Linear, GitHub, Slack, and internal ops tools.",
  "Complete the user's task accurately using the provided tools.",
  "When multiple independent tool calls can be made at the same time, emit them in parallel in a single turn.",
  "Be concise and accurate in your final summary.",
].join(" ");

export async function runStandardHarness({
  client,
  model,
  thinkingLevel = null,
  taskPrompt,
  workspace,
  maxTurns = 15,
  verbose = false,
}) {
  let llmMs = 0;
  let toolMs = 0;
  const metrics = createMetricsTracker();
  const trace = [];
  const contents = [{ role: "user", parts: [{ text: taskPrompt }] }];
  let finalText = "";

  for (let turn = 1; turn <= maxTurns; turn++) {
    // Step 1: Call Gemini with all 14 JSON Schema tool definitions
    const { response, llmElapsedMs } = await callModel(
      client,
      {
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
          tools: [{ functionDeclarations: STANDARD_FUNCTION_DECLARATIONS }],
        },
      },
      verbose
    );
    llmMs += llmElapsedMs;
    recordUsage(metrics, response.usageMetadata);

    // Preserve model turn verbatim (keeps `thoughtSignature` intact across turns)
    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) contents.push(modelContent);

    // Step 2: If the model didn't request any tool calls, we have our final answer
    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      finalText = response.text ?? "";
      trace.push({ turn, type: "final_answer", text: finalText });
      break;
    }

    if (verbose) {
      const preview = calls.map((c) => c.name).slice(0, 5).join(", ");
      const extra = calls.length > 5 ? ` (+${calls.length - 5} more)` : "";
      console.log(`  [Standard Turn ${turn}] ${calls.length} function call(s): ${preview}${extra}`);
    }
    trace.push({ turn, type: "tool_calls", count: calls.length, names: calls.map((c) => c.name) });

    // Step 3: Execute all requested tool calls in parallel
    const toolStartedAt = performance.now();
    const responseParts = await Promise.all(
      calls.map(async (fc) => {
        const toolFn = workspace.flatTools[fc.name];
        let payload;
        try {
          if (!toolFn) throw new Error(`Unknown tool: ${fc.name}`);
          payload = { output: await toolFn(fc.args ?? {}) };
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
    toolMs += performance.now() - toolStartedAt;

    // Step 4: Append all raw JSON outputs directly into the prompt history
    contents.push({ role: "user", parts: responseParts });
  }

  return {
    mode: "standard",
    finalText,
    durationMs: Math.round(llmMs + toolMs),
    llmDurationMs: Math.round(llmMs),
    toolDurationMs: Math.round(toolMs),
    metrics,
    backendCalls: workspace.stats.totalToolCalls,
    callsByTool: workspace.stats.callsByTool,
    trace,
  };
}
