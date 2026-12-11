import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { createMockEnvironment } from "./mockBackend.js";
import { runStandardHarness, runCodeModeHarness } from "./harnesses.js";
import { BENCHMARK_TASKS } from "./tasks.js";
import { createSmokeClient } from "./smokeClient.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    smoke: false,
    verbose: false,
    showCode: false,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash",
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

const fmtInt = (n) => Number(n ?? 0).toLocaleString("en-US");
const pctDelta = (base, next) => {
  if (!base) return "0%";
  const diff = ((next - base) / base) * 100;
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff.toFixed(0)}%`;
};

function pad(str, width, align = "left") {
  const s = String(str);
  const plain = s.replace(/\x1b\[[0-9;]*m/g, "");
  const gap = Math.max(0, width - plain.length);
  return align === "right" ? " ".repeat(gap) + s : s + " ".repeat(gap);
}

function printScoreboard(results, opts) {
  const { model, smoke } = opts;
  const C = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    green: "\x1b[32m",
    red: "\x1b[31m",
    cyan: "\x1b[36m",
    yellow: "\x1b[33m",
  };

  console.log(`\n${C.bold}=========================================================================================================${C.reset}`);
  console.log(
    `${C.bold}  CODE MODE vs. STANDARD TOOL CALLING BENCHMARK${C.reset}  ${C.dim}(${
      smoke
        ? "OFFLINE SMOKE SIMULATION"
        : `LIVE MODEL: ${model}${opts.thinkingLevel ? ` [thinking=${opts.thinkingLevel}]` : ""}`
    })${C.reset}`
  );
  console.log(`${C.bold}=========================================================================================================${C.reset}\n`);

  const headers = [
    ["Task / Mode", 28, "left"],
    ["Pass", 6, "left"],
    ["Turns", 7, "right"],
    ["API Calls", 10, "right"],
    ["Input Tok", 11, "right"],
    ["Think Tok", 10, "right"],
    ["Out Tok", 9, "right"],
    ["Peak Ctx", 10, "right"],
    ["Time", 8, "right"],
  ];

  console.log(
    headers.map(([h, w, a]) => `${C.bold}${pad(h, w, a)}${C.reset}`).join("  ")
  );
  console.log("-".repeat(113));

  for (const item of results) {
    const { task, standard, codemode } = item;
    console.log(`${C.cyan}${C.bold}${task.tier}: ${task.title}${C.reset}`);

    for (const run of [standard, codemode]) {
      const label = run.mode === "standard" ? "  Standard (14 JSON tools)" : "  Code Mode (1 exec tool)";
      const badge = run.evaluation.pass
        ? `${C.green}PASS${C.reset}`
        : `${C.red}FAIL${C.reset}`;
      const row = [
        [label, 28, "left"],
        [badge, 6, "left"],
        [fmtInt(run.metrics.turns), 7, "right"],
        [fmtInt(run.backendCalls), 10, "right"],
        [fmtInt(run.metrics.inputTokens), 11, "right"],
        [fmtInt(run.metrics.thinkingTokens), 10, "right"],
        [fmtInt(run.metrics.outputTokens), 9, "right"],
        [fmtInt(run.metrics.peakContextTokens), 10, "right"],
        [`${(run.durationMs / 1000).toFixed(2)}s`, 8, "right"],
      ];
      console.log(row.map(([v, w, a]) => pad(v, w, a)).join("  "));
    }

    const deltaRow = [
      [`  ${C.yellow}-> Code Mode Delta${C.reset}`, 28, "left"],
      ["", 6, "left"],
      [pctDelta(standard.metrics.turns, codemode.metrics.turns), 7, "right"],
      [pctDelta(standard.backendCalls, codemode.backendCalls), 10, "right"],
      [pctDelta(standard.metrics.inputTokens, codemode.metrics.inputTokens), 11, "right"],
      [pctDelta(standard.metrics.thinkingTokens, codemode.metrics.thinkingTokens), 10, "right"],
      [pctDelta(standard.metrics.outputTokens, codemode.metrics.outputTokens), 9, "right"],
      [pctDelta(standard.metrics.peakContextTokens, codemode.metrics.peakContextTokens), 10, "right"],
      [pctDelta(standard.durationMs, codemode.durationMs), 8, "right"],
    ];
    console.log(`${C.dim}${deltaRow.map(([v, w, a]) => pad(v, w, a)).join("  ")}${C.reset}`);
    console.log("");
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (!opts.smoke && !apiKey) {
    console.error(
      "\x1b[31mMissing GEMINI_API_KEY.\x1b[0m\n\n" +
        "Run live with Gemini:\n" +
        "  GEMINI_API_KEY=\"your_key_here\" npm run bench\n" +
        "  (or save GEMINI_API_KEY=... inside .env and run `npm run bench`)\n\n" +
        "Or run the offline harness smoke test:\n" +
        "  npm run bench:smoke\n"
    );
    process.exit(1);
  }

  const client = opts.smoke ? createSmokeClient() : new GoogleGenAI({ apiKey });

  const selectedTasks = opts.taskFilter
    ? BENCHMARK_TASKS.filter(
        (t, idx) =>
          t.id.includes(opts.taskFilter) || String(idx + 1) === opts.taskFilter
      )
    : BENCHMARK_TASKS;

  if (selectedTasks.length === 0) {
    console.error(`No tasks matched --task=${opts.taskFilter}`);
    process.exit(1);
  }

  const results = [];

  for (const task of selectedTasks) {
    console.log(`\nRunning ${task.tier} — ${task.title}...`);

    // 1. Standard Tool Calling against fresh deterministic mock DB
    const stdEnv = createMockEnvironment({ latencyMs: opts.latencyMs });
    const standard = await runStandardHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      env: stdEnv,
      verbose: opts.verbose,
    });
    standard.evaluation = task.evaluate({ env: stdEnv, finalText: standard.finalText });
    console.log(
      `  Standard  -> ${standard.evaluation.pass ? "PASS" : "FAIL"} (${standard.metrics.turns} turns, ${fmtInt(
        standard.metrics.inputTokens
      )} input tok, ${(standard.durationMs / 1000).toFixed(2)}s) — ${standard.evaluation.reason}`
    );

    // 2. Code Mode (`exec`) against identical fresh deterministic mock DB
    const codeEnv = createMockEnvironment({ latencyMs: opts.latencyMs });
    const codemode = await runCodeModeHarness({
      client,
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      taskPrompt: task.prompt,
      env: codeEnv,
      verbose: opts.verbose,
    });
    codemode.evaluation = task.evaluate({ env: codeEnv, finalText: codemode.finalText });
    console.log(
      `  Code Mode -> ${codemode.evaluation.pass ? "PASS" : "FAIL"} (${codemode.metrics.turns} turns, ${fmtInt(
        codemode.metrics.inputTokens
      )} input tok, ${(codemode.durationMs / 1000).toFixed(2)}s) — ${codemode.evaluation.reason}`
    );

    if (opts.showCode && codemode.scripts.length > 0) {
      for (const s of codemode.scripts) {
        console.log(`\n  --- Code Mode Script (Turn ${s.turn}) ---\n${s.code}\n  ------------------------------------`);
      }
    }

    results.push({ task, standard, codemode });
  }

  printScoreboard(results, opts);

  const resultsDir = path.join(__dirname, "..", "results");
  fs.mkdirSync(resultsDir, { recursive: true });
  const suffix = opts.thinkingLevel ? `-${opts.thinkingLevel.toLowerCase()}` : "";
  const safeModel = String(`${opts.model}${suffix}`).replace(/[^a-zA-Z0-9._-]/g, "_");
  const outPath = path.join(resultsDir, opts.smoke ? "smoke-latest.json" : `${safeModel}.json`);
  const payload = JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      mode: opts.smoke ? "smoke" : "live",
      model: opts.model,
      results: results.map(({ task, standard, codemode }) => ({
        taskId: task.id,
        tier: task.tier,
        title: task.title,
        standard,
        codemode,
      })),
    },
    null,
    2
  );
  fs.writeFileSync(outPath, payload);
  if (!opts.smoke) {
    fs.writeFileSync(path.join(resultsDir, "latest.json"), payload);
  }
  console.log(`Saved full trace & token breakdown to: ${outPath}\n`);
}

main().catch((err) => {
  console.error("\nBenchmark error:", err);
  process.exit(1);
});
