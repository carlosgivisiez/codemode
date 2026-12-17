/**
 * HARNESS B: Code Mode Single-Tool Agentic Loop (Treatment)
 *
 * Architecture:
 * 1. Sends ONLY ONE tool (`exec`) with TypeScript `.d.ts` input/output declarations.
 * 2. Model writes a short async JavaScript program chaining dependent calls,
 *    `Promise.all` fan-outs, and `.filter()` logic in one shot.
 * 3. Harness executes that script inside `sandbox.js` (`node:vm`).
 * 4. ONLY what the script explicitly passes to `text()` enters `contents`—keeping
 *    intermediate API payloads out of the LLM context window.
 */

import { EXEC_TOOL_DECLARATION } from "../schemas/codeModeTypes.js";
import { createMetricsTracker, recordUsage, callModel } from "./llmClient.js";
import { executeInSandbox } from "./sandbox.js";

const SYSTEM_INSTRUCTION = [
  "You are an engineering automation agent operating in Code Mode.",
  "You have a single `exec` tool that runs async JavaScript against typed `tools.*` APIs in a sandbox.",
  "Chain dependent API calls, loops, `Promise.all`, and deterministic filtering directly inside `exec`, and emit only concise results via `text()`.",
  "If a task requires human-like semantic comprehension over text (rather than deterministic rules), inspect the text via `text()` first before mutating state.",
].join(" ");

export async function runCodeModeHarness({
  client,
  model,
  thinkingLevel = null,
  taskPrompt,
  workspace,
  maxTurns = 15, // same budget as the Standard harness
  sandboxTimeoutMs = 15000,
  verbose = false,
}) {
  let llmMs = 0;
  let toolMs = 0;
  const metrics = createMetricsTracker();
  const kvStore = new Map(); // Cross-turn out-of-context memory (`store` / `load`)
  const scripts = [];
  const trace = [];
  const contents = [{ role: "user", parts: [{ text: taskPrompt }] }];
  let finalText = "";

  for (let turn = 1; turn <= maxTurns; turn++) {
    // Step 1: Call Gemini with ONLY the single `exec` tool
    const { response, llmElapsedMs } = await callModel(
      client,
      {
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
          tools: [{ functionDeclarations: [EXEC_TOOL_DECLARATION] }],
        },
      },
      verbose
    );
    llmMs += llmElapsedMs;
    recordUsage(metrics, response.usageMetadata);

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) contents.push(modelContent);

    // Step 2: If no `exec` call was requested, we have our final answer
    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      finalText = response.text ?? "";
      trace.push({ turn, type: "final_answer", text: finalText });
      break;
    }

    // Step 3: Run the generated script(s) inside the VM sandbox
    const responseParts = [];
    for (const fc of calls) {
      const code = fc.args?.code ?? "";
      const lineCount = code.trim() ? code.trim().split("\n").length : 0;
      scripts.push({ turn, code });

      if (verbose) {
        console.log(`  [Code Mode Turn ${turn}] exec() called (${lineCount} lines of JS)`);
      }

      const sandboxStartedAt = performance.now();
      const result = await executeInSandbox({
        code,
        tools: workspace.tools,
        kvStore,
        timeoutMs: sandboxTimeoutMs,
      });
      toolMs += performance.now() - sandboxStartedAt;

      trace.push({
        turn,
        type: "exec",
        ok: result.ok,
        codeLines: lineCount,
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

    // Step 4: Append ONLY the distilled `text()` summary back into prompt history
    contents.push({ role: "user", parts: responseParts });
  }

  return {
    mode: "codemode",
    finalText,
    durationMs: Math.round(llmMs + toolMs),
    llmDurationMs: Math.round(llmMs),
    toolDurationMs: Math.round(toolMs),
    metrics,
    backendCalls: workspace.stats.totalToolCalls,
    callsByTool: workspace.stats.callsByTool,
    scripts,
    trace,
  };
}
