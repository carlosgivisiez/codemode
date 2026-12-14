/**
 * CLI Entrypoint: Head-to-Head Benchmark Runner (Standard Tool Calling vs. Code Mode).
 *
 * Usage:
 *   npm run bench                                      # Live run across all 4 tiers
 *   npm run bench -- --thinking=HIGH --show-code       # Enable HIGH thinking & print generated scripts
 *   npm run bench -- --model=gemini-3.1-flash-lite     # Override Gemini model
 *   npm run bench -- --latency=250                     # Simulate realistic 250ms SaaS API latency
 *   npm run bench -- --runs=3                          # Run 3 alternating trials per task
 *   npm run bench -- --task=tier2-linear-fanout        # Run a single task
 *   npm run bench:smoke                                # Offline smoke test (exits 1 on any failure)
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

import { createMockWorkspace } from "./backend/workspace.js";
import { runStandardHarness } from "./harnesses/standardHarness.js";
import { runCodeModeHarness } from "./harnesses/codeModeHarness.js";
import { BENCHMARK_TASKS } from "./benchmark/tasks.js";
import { createSmokeClient } from "./benchmark/smokeClient.js";
import {
  printRunSummary,
  printGeneratedScripts,
  printScoreboard,
  saveBenchmarkResults,
} from "./benchmark/reporter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function parseCliArgs(argv) {
  const opts = {
    smoke: false,
    strict: false,
    verbose: false,
    showCode: false,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    thinkingLevel: process.env.GEMINI_THINKING
      ? process.env.GEMINI_THINKING.toUpperCase()
      : null,
    taskFilter: null,
    latencyMs: 10,
    runs: 1,
    order: "alternate", // "alternate" | "standard-first" | "codemode-first"
  };

  for (const arg of argv) {
    if (arg === "--smoke") opts.smoke = true;
    else if (arg === "--strict") opts.strict = true;
    else if (arg === "--verbose" || arg === "-v") opts.verbose = true;
    else if (arg === "--show-code") opts.showCode = true;
    else if (arg.startsWith("--model=")) opts.model = arg.slice("--model=".length);
    else if (arg.startsWith("--thinking="))
      opts.thinkingLevel = arg.slice("--thinking=".length).toUpperCase();
    else if (arg.startsWith("--task=")) opts.taskFilter = arg.slice("--task=".length);
    else if (arg.startsWith("--latency="))
      opts.latencyMs = Math.max(0, Number(arg.slice("--latency=".length)) || 0);
    else if (arg.startsWith("--runs="))
      opts.runs = Math.max(1, Math.floor(Number(arg.slice("--runs=".length)) || 1));
    else if (arg.startsWith("--order=")) opts.order = arg.slice("--order=".length);
  }
  return opts;
}

function aggregateTrials(trials) {
  if (trials.length === 1) {
    const single = trials[0];
    return {
      ...single,
      evaluation: {
        ...single.evaluation,
        passCount: single.evaluation.pass ? 1 : 0,
        totalRuns: 1,
      },
    };
  }

  const n = trials.length;
  const avg = (fn) => Math.round(trials.reduce((acc, t) => acc + fn(t), 0) / n);
  const passCount = trials.filter((t) => t.evaluation.pass).length;
  const last = trials.at(-1);

  return {
    mode: last.mode,
    finalText: last.finalText,
    durationMs: avg((t) => t.durationMs),
    llmDurationMs: avg((t) => t.llmDurationMs ?? 0),
    toolDurationMs: avg((t) => t.toolDurationMs ?? 0),
    backendCalls: avg((t) => t.backendCalls),
    callsByTool: last.callsByTool,
    ...(last.scripts ? { scripts: last.scripts } : {}),
    metrics: {
      turns: avg((t) => t.metrics.turns),
      inputTokens: avg((t) => t.metrics.inputTokens),
      cachedTokens: avg((t) => t.metrics.cachedTokens ?? 0),
      uncachedInputTokens: avg((t) => t.metrics.uncachedInputTokens ?? t.metrics.inputTokens),
      effectiveInputTokens: avg((t) => t.metrics.effectiveInputTokens ?? t.metrics.inputTokens),
      outputTokens: avg((t) => t.metrics.outputTokens),
      thinkingTokens: avg((t) => t.metrics.thinkingTokens),
      totalTokens: avg((t) => t.metrics.totalTokens),
      peakContextTokens: avg((t) => t.metrics.peakContextTokens),
      perTurnTokens: last.metrics.perTurnTokens,
    },
    evaluation: {
      pass: passCount === n,
      passCount,
      totalRuns: n,
      reason:
        passCount === n
          ? `Passed all ${n}/${n} trials (${last.evaluation.reason})`
          : `Passed ${passCount}/${n} trials (latest: ${last.evaluation.reason})`,
    },
    trials,
  };
}

function shouldRunCodeModeFirst(order, taskIdx, trialIdx) {
  if (order === "codemode-first") return true;
  if (order === "standard-first") return false;
  return (taskIdx + trialIdx) % 2 === 1;
}

async function runSinglePair({ task, client, opts, codeModeFirst }) {
  const execStandard = async () => {
    const ws = createMockWorkspace({ latencyMs: opts.latencyMs });
    const res = await runStandardHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      workspace: ws,
      verbose: opts.verbose,
    });
    res.executedFirst = !codeModeFirst;
    res.evaluation = task.evaluate({ workspace: ws, finalText: res.finalText });
    return res;
  };

  const execCodeMode = async () => {
    const ws = createMockWorkspace({ latencyMs: opts.latencyMs });
    const res = await runCodeModeHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      workspace: ws,
      verbose: opts.verbose,
    });
    res.executedFirst = codeModeFirst;
    res.evaluation = task.evaluate({ workspace: ws, finalText: res.finalText });
    return res;
  };

  if (codeModeFirst) {
    const codemode = await execCodeMode();
    const standard = await execStandard();
    return { standard, codemode };
  } else {
    const standard = await execStandard();
    const codemode = await execCodeMode();
    return { standard, codemode };
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (!opts.smoke && !apiKey) {
    console.error(
      "\x1b[31mMissing GEMINI_API_KEY.\x1b[0m\n\n" +
        "Run live with Gemini:\n" +
        '  GEMINI_API_KEY="your_key_here" npm run bench\n' +
        "  (or set GEMINI_API_KEY in .env and run `npm run bench`)\n\n" +
        "Or run the offline harness smoke test:\n" +
        "  npm run bench:smoke\n"
    );
    process.exit(1);
  }

  const client = opts.smoke ? createSmokeClient() : new GoogleGenAI({ apiKey });

  const selectedTasks = opts.taskFilter
    ? BENCHMARK_TASKS.filter(
        (task, idx) =>
          task.id.includes(opts.taskFilter) || String(idx + 1) === opts.taskFilter
      )
    : BENCHMARK_TASKS;

  if (selectedTasks.length === 0) {
    console.error(`No tasks matched --task=${opts.taskFilter}`);
    process.exit(1);
  }

  const results = [];

  for (let taskIdx = 0; taskIdx < selectedTasks.length; taskIdx++) {
    const task = selectedTasks[taskIdx];
    const trialLabel = opts.runs > 1 ? ` (${opts.runs} trials)` : "";
    console.log(`\nRunning ${task.tier} — ${task.title}${trialLabel}...`);

    const standardTrials = [];
    const codeModeTrials = [];

    for (let trialIdx = 0; trialIdx < opts.runs; trialIdx++) {
      const codeModeFirst = shouldRunCodeModeFirst(opts.order, taskIdx, trialIdx);
      const pair = await runSinglePair({ task, client, opts, codeModeFirst });
      standardTrials.push(pair.standard);
      codeModeTrials.push(pair.codemode);
    }

    const standard = aggregateTrials(standardTrials);
    const codemode = aggregateTrials(codeModeTrials);

    printRunSummary("Standard", standard);
    printRunSummary("Code Mode", codemode);

    if (opts.showCode && codemode.scripts?.length > 0) {
      printGeneratedScripts(codemode.scripts);
    }

    results.push({ task, standard, codemode });
  }

  printScoreboard(results, opts);
  saveBenchmarkResults(
    path.join(__dirname, "..", "results"),
    results,
    opts,
    BENCHMARK_TASKS.length
  );

  // Fail non-zero in smoke or strict mode if any evaluation failed
  if (opts.smoke || opts.strict) {
    const anyFailed = results.some(
      ({ standard, codemode }) => !standard.evaluation.pass || !codemode.evaluation.pass
    );
    if (anyFailed) {
      process.exitCode = 1;
    }
  }
}

// Only auto-execute CLI when invoked directly (allows importing `parseCliArgs` in unit tests)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("\nBenchmark error:", err);
    process.exit(1);
  });
}
