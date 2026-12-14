import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import {
  createMetricsTracker,
  recordUsage,
  callModel,
} from "../src/harnesses/llmClient.js";
import { runStandardHarness } from "../src/harnesses/standardHarness.js";
import { runCodeModeHarness } from "../src/harnesses/codeModeHarness.js";
import { createMockWorkspace } from "../src/backend/workspace.js";
import { createSmokeClient } from "../src/benchmark/smokeClient.js";
import { BENCHMARK_TASKS } from "../src/benchmark/tasks.js";
import { parseCliArgs } from "../src/index.js";

test("recordUsage tracks cachedTokens, uncachedInputTokens, and 75%-discounted effectiveInputTokens", () => {
  const m = createMetricsTracker();
  recordUsage(m, {
    promptTokenCount: 1000,
    cachedContentTokenCount: 400,
    candidatesTokenCount: 50,
    thoughtsTokenCount: 100,
    totalTokenCount: 1150,
  });

  assert.equal(m.turns, 1);
  assert.equal(m.inputTokens, 1000);
  assert.equal(m.cachedTokens, 400);
  assert.equal(m.uncachedInputTokens, 600);
  assert.equal(m.effectiveInputTokens, 700); // 600 + 0.25 * 400
  assert.equal(m.peakContextTokens, 1000);
});

test("callModel retries 429 RPM errors without adding cooldown to timer and fast-fails on RPD quota", async () => {
  let attempts = 0;
  const sleptMs = [];
  const mockClient = {
    models: {
      async generateContent() {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('{"code":429,"status":"RESOURCE_EXHAUSTED","retryDelay":"6s"}');
          err.status = 429;
          throw err;
        }
        return { text: "ok" };
      },
    },
  };

  const { response, llmElapsedMs } = await callModel(
    mockClient,
    { model: "gemini-test" },
    false,
    {
      sleepFn: async (ms) => {
        sleptMs.push(ms);
      },
    }
  );

  assert.equal(response.text, "ok");
  assert.equal(attempts, 2);
  assert.deepEqual(sleptMs, [8000]); // ceil(6) + 2 = 8s
  assert.ok(llmElapsedMs < 100);

  // Daily RPD exhaustion fails immediately on attempt 1
  let rpdAttempts = 0;
  const rpdClient = {
    models: {
      async generateContent() {
        rpdAttempts += 1;
        throw new Error("GenerateRequestsPerDayPerProjectPerModel: requests per day limit exceeded");
      },
    },
  };
  await assert.rejects(() => callModel(rpdClient, { model: "gemini-test" }), /Daily Free-Tier quota/);
  assert.equal(rpdAttempts, 1);
});

test("parseCliArgs parses benchmark flags cleanly", () => {
  const opts = parseCliArgs([
    "--smoke",
    "--strict",
    "--show-code",
    "--model=gemini-3.5-flash",
    "--thinking=high",
    "--latency=250",
    "--runs=3",
    "--order=codemode-first",
    "--task=2",
  ]);
  assert.equal(opts.smoke, true);
  assert.equal(opts.strict, true);
  assert.equal(opts.showCode, true);
  assert.equal(opts.model, "gemini-3.5-flash");
  assert.equal(opts.thinkingLevel, "HIGH");
  assert.equal(opts.latencyMs, 250);
  assert.equal(opts.runs, 3);
  assert.equal(opts.order, "codemode-first");
  assert.equal(opts.taskFilter, "2");
});

test("Code Mode harness recovers cleanly when Turn 1 script throws an error", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });
  let callCount = 0;
  const selfHealingClient = {
    models: {
      async generateContent({ contents }) {
        callCount += 1;
        if (callCount === 1) {
          const fc = { id: "c1", name: "exec", args: { code: `await tools.linear.getIssue({ identifier: "BAD-ID" });` } };
          return {
            candidates: [{ content: { role: "model", parts: [{ functionCall: fc }] } }],
            functionCalls: [fc],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
          };
        }
        if (callCount === 2) {
          // Verify error feedback reached the model on Turn 2
          const lastResp = contents.at(-1).parts[0].functionResponse.response;
          assert.match(lastResp.error, /Issue not found/);
          const fc = {
            id: "c2",
            name: "exec",
            args: {
              code: `const i = await tools.linear.getIssue({ identifier: "LIN-42" }); text(\`\${i.assignee.name} \${i.assignee.email} \${i.priority}\`);`,
            },
          };
          return {
            candidates: [{ content: { role: "model", parts: [{ functionCall: fc }] } }],
            functionCalls: [fc],
            usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 30 },
          };
        }
        const out = contents.at(-1).parts[0].functionResponse.response.output;
        return {
          candidates: [{ content: { role: "model", parts: [{ text: out }] } }],
          functionCalls: [],
          text: out,
          usageMetadata: { promptTokenCount: 180, candidatesTokenCount: 15 },
        };
      },
    },
  };

  const run = await runCodeModeHarness({
    client: selfHealingClient,
    model: "mock",
    taskPrompt: BENCHMARK_TASKS[0].prompt,
    workspace: ws,
  });
  const evalRes = BENCHMARK_TASKS[0].evaluate({ workspace: ws, finalText: run.finalText });
  assert.equal(evalRes.pass, true);
  assert.equal(run.metrics.turns, 3);
  assert.equal(run.trace[0].ok, false);
  assert.equal(run.trace[1].ok, true);
});

test("both harnesses pass all 4 benchmark tasks end-to-end against smokeClient", async () => {
  const client = createSmokeClient();

  for (const task of BENCHMARK_TASKS) {
    const stdWs = createMockWorkspace({ latencyMs: 0 });
    const stdRun = await runStandardHarness({
      client,
      model: "smoke",
      taskPrompt: task.prompt,
      workspace: stdWs,
    });
    assert.equal(
      task.evaluate({ workspace: stdWs, finalText: stdRun.finalText }).pass,
      true,
      `Standard failed ${task.id}`
    );

    const cmWs = createMockWorkspace({ latencyMs: 0 });
    const cmRun = await runCodeModeHarness({
      client,
      model: "smoke",
      taskPrompt: task.prompt,
      workspace: cmWs,
    });
    assert.equal(
      task.evaluate({ workspace: cmWs, finalText: cmRun.finalText }).pass,
      true,
      `Code Mode failed ${task.id}`
    );
  }
});

test("CLI --smoke --runs=2 executes alternating multi-trial aggregation and exits 0", () => {
  const res = spawnSync(process.execPath, ["src/index.js", "--smoke", "--runs=2", "--latency=0"], {
    encoding: "utf8",
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /2\/2/);
  assert.match(res.stdout, /TOTAL ACROSS 4 TASKS/);
});
