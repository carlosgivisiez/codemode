/**
 * Terminal scoreboard table formatter & JSON report writer.
 */

import fs from "node:fs";
import path from "node:path";

export const fmtInt = (n) => Number(n ?? 0).toLocaleString("en-US");

function pctDelta(base, next) {
  if (!base) return "0%";
  const diff = ((next - base) / base) * 100;
  return `${diff > 0 ? "+" : ""}${diff.toFixed(0)}%`;
}

function pad(str, width, align = "left") {
  const s = String(str);
  const plain = s.replace(/\x1b\[[0-9;]*m/g, "");
  const gap = Math.max(0, width - plain.length);
  return align === "right" ? " ".repeat(gap) + s : s + " ".repeat(gap);
}

export function printRunSummary(label, run) {
  const status = run.evaluation.pass ? "PASS" : "FAIL";
  const secs = (run.durationMs / 1000).toFixed(2);
  console.log(
    `  ${pad(label, 9)} -> ${status} (${run.metrics.turns} turns, ${fmtInt(
      run.metrics.inputTokens
    )} input tok, ${secs}s) — ${run.evaluation.reason}`
  );
}

export function printGeneratedScripts(scripts) {
  for (const s of scripts) {
    console.log(
      `\n  --- Code Mode Script (Turn ${s.turn}) ---\n${s.code}\n  ------------------------------------`
    );
  }
}

export function printScoreboard(results, opts) {
  const C = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    green: "\x1b[32m",
    red: "\x1b[31m",
    cyan: "\x1b[36m",
    yellow: "\x1b[33m",
  };

  const subtitle = opts.smoke
    ? "OFFLINE SMOKE SIMULATION"
    : `LIVE MODEL: ${opts.model}${opts.thinkingLevel ? ` [thinking=${opts.thinkingLevel}]` : ""}`;

  console.log(`\n${C.bold}${"=".repeat(105)}${C.reset}`);
  console.log(`${C.bold}  CODE MODE vs. STANDARD TOOL CALLING BENCHMARK${C.reset}  ${C.dim}(${subtitle})${C.reset}`);
  console.log(`${C.bold}${"=".repeat(105)}${C.reset}\n`);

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

  console.log(headers.map(([h, w, a]) => `${C.bold}${pad(h, w, a)}${C.reset}`).join("  "));
  console.log("-".repeat(113));

  for (const { task, standard, codemode } of results) {
    console.log(`${C.cyan}${C.bold}${task.tier}: ${task.title}${C.reset}`);

    for (const run of [standard, codemode]) {
      const label = run.mode === "standard" ? "  Standard (14 JSON tools)" : "  Code Mode (1 exec tool)";
      const badge = run.evaluation.pass ? `${C.green}PASS${C.reset}` : `${C.red}FAIL${C.reset}`;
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
    console.log(`${C.dim}${deltaRow.map(([v, w, a]) => pad(v, w, a)).join("  ")}${C.reset}\n`);
  }
}

export function saveBenchmarkResults(resultsDir, results, opts) {
  fs.mkdirSync(resultsDir, { recursive: true });
  const suffix = opts.thinkingLevel ? `-${opts.thinkingLevel.toLowerCase()}` : "";
  const safeModel = String(`${opts.model}${suffix}`).replace(/[^a-zA-Z0-9._-]/g, "_");
  const outPath = path.join(resultsDir, opts.smoke ? "smoke-latest.json" : `${safeModel}.json`);

  const payload = JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      mode: opts.smoke ? "smoke" : "live",
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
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
