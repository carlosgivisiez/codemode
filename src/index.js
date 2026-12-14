/**
 * CLI Entrypoint: Head-to-Head Benchmark Runner (Standard Tool Calling vs. Code Mode).
 *
 * Usage:
 *   npm run bench                                      # Live run across all 4 tiers
 *   npm run bench -- --thinking=HIGH --show-code       # Enable HIGH thinking & print generated scripts
 *   npm run bench -- --model=gemini-3.1-flash-lite     # Override Gemini model
 *   npm run bench -- --task=tier2-linear-fanout        # Run a single task
 *   npm run bench:smoke                                # Offline smoke test (no API key required)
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

function parseCliArgs(argv) {
  const opts = {
    smoke: false,
    verbose: false,
    showCode: false,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    thinkingLevel: process.env.GEMINI_THINKING || null,
    taskFilter: null,
    latencyMs: 10,
  };

  for (const arg of argv) {
    if (arg === "--smoke") opts.smoke = true;
    else if (arg === "--verbose" || arg === "-v") opts.verbose = true;
    else if (arg === "--show-code") opts.showCode = true;
    else if (arg.startsWith("--model=")) opts.model = arg.slice("--model=".length);
    else if (arg.startsWith("--thinking=")) opts.thinkingLevel = arg.slice("--thinking=".length).toUpperCase();
    else if (arg.startsWith("--task=")) opts.taskFilter = arg.slice("--task=".length);
    else if (arg.startsWith("--latency=")) opts.latencyMs = Number(arg.slice("--latency=".length));
  }
  return opts;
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

  for (const task of selectedTasks) {
    console.log(`\nRunning ${task.tier} — ${task.title}...`);

    // 1. Run Standard Tool Calling against a fresh deterministic workspace snapshot
    const standardWorkspace = createMockWorkspace({ latencyMs: opts.latencyMs });
    const standard = await runStandardHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      workspace: standardWorkspace,
      verbose: opts.verbose,
    });
    standard.evaluation = task.evaluate({
      workspace: standardWorkspace,
      finalText: standard.finalText,
    });
    printRunSummary("Standard", standard);

    // 2. Run Code Mode (`exec`) against an identical fresh workspace snapshot
    const codeModeWorkspace = createMockWorkspace({ latencyMs: opts.latencyMs });
    const codemode = await runCodeModeHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      workspace: codeModeWorkspace,
      verbose: opts.verbose,
    });
    codemode.evaluation = task.evaluate({
      workspace: codeModeWorkspace,
      finalText: codemode.finalText,
    });
    printRunSummary("Code Mode", codemode);

    if (opts.showCode && codemode.scripts.length > 0) {
      printGeneratedScripts(codemode.scripts);
    }

    results.push({ task, standard, codemode });
  }

  printScoreboard(results, opts);
  saveBenchmarkResults(path.join(__dirname, "..", "results"), results, opts);
}

main().catch((err) => {
  console.error("\nBenchmark error:", err);
  process.exit(1);
});
