/**
 * Terminal scoreboard table formatter & JSON report writer.
 */

import fs from "node:fs";
import path from "node:path";

export const fmtInt = (n) => Math.round(Number(n ?? 0)).toLocaleString("en-US");

export function pctDelta(base, next) {
  if (!base) return next ? "new" : "0%";
  const diff = ((next - base) / base) * 100;
  return `${diff > 0 ? "+" : ""}${diff.toFixed(0)}%`;
}

function pad(str, width, align = "left") {
  const s = String(str);
  const plain = s.replace(/\x1b\[[0-9;]*m/g, "");
  const gap = Math.max(0, width - plain.length);
  return align === "right" ? " ".repeat(gap) + s : s + " ".repeat(gap);
}

function formatPassBadge(evaluation, C) {
  const totalRuns = evaluation.totalRuns ?? 1;
  const passCount = evaluation.passCount ?? (evaluation.pass ? 1 : 0);
  if (totalRuns > 1) {
    const color = passCount === totalRuns ? C.green : passCount > 0 ? C.yellow : C.red;
    return `${color}${passCount}/${totalRuns}${C.reset}`;
  }
  return evaluation.pass ? `${C.green}PASS${C.reset}` : `${C.red}FAIL${C.reset}`;
}

export function printRunSummary(label, run) {
  const status = run.evaluation.pass ? "PASS" : "FAIL";
  const secs = (run.durationMs / 1000).toFixed(2);
  const cachedNote =
    run.metrics.cachedTokens > 0
      ? ` [${fmtInt(run.metrics.cachedTokens)} cached]`
      : "";
  console.log(
    `  ${pad(label, 9)} -> ${status} (${run.metrics.turns} turns, ${fmtInt(
      run.metrics.inputTokens
    )} in tok${cachedNote}, ${secs}s) — ${run.evaluation.reason}`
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

  const runsTag = (opts.runs ?? 1) > 1 ? `, runs=${opts.runs}` : "";
  const latencyTag = opts.latencyMs !== undefined ? `, latency=${opts.latencyMs}ms` : "";
  const subtitle = opts.smoke
    ? `OFFLINE SMOKE SIMULATION${latencyTag}${runsTag}`
    : `LIVE MODEL: ${opts.model}${opts.thinkingLevel ? ` [thinking=${opts.thinkingLevel}]` : ""}${latencyTag}${runsTag}`;

  console.log(`\n${C.bold}${"=".repeat(120)}${C.reset}`);
  console.log(`${C.bold}  CODE MODE vs. STANDARD TOOL CALLING BENCHMARK${C.reset}  ${C.dim}(${subtitle})${C.reset}`);
  console.log(`${C.bold}${"=".repeat(120)}${C.reset}\n`);

  const headers = [
    ["Task / Mode", 28, "left"],
    ["Pass", 6, "left"],
    ["Turns", 6, "right"],
    ["API Calls", 9, "right"],
    ["Input Tok", 10, "right"],
    ["Cached", 8, "right"],
    ["Eff. In*", 9, "right"],
    ["Think Tok", 9, "right"],
    ["Out Tok", 8, "right"],
    ["Peak Ctx", 9, "right"],
    ["Time", 8, "right"],
  ];

  console.log(headers.map(([h, w, a]) => `${C.bold}${pad(h, w, a)}${C.reset}`).join("  "));
  console.log("-".repeat(130));

  const totals = {
    standard: {
      passed: 0,
      total: 0,
      turns: 0,
      calls: 0,
      input: 0,
      cached: 0,
      effectiveIn: 0,
      think: 0,
      output: 0,
      durationMs: 0,
    },
    codemode: {
      passed: 0,
      total: 0,
      turns: 0,
      calls: 0,
      input: 0,
      cached: 0,
      effectiveIn: 0,
      think: 0,
      output: 0,
      durationMs: 0,
    },
  };

  for (const { task, standard, codemode } of results) {
    console.log(`${C.cyan}${C.bold}${task.tier}: ${task.title}${C.reset}`);

    for (const run of [standard, codemode]) {
      const bucket = totals[run.mode];
      const runTotal = run.evaluation.totalRuns ?? 1;
      const runPassed = run.evaluation.passCount ?? (run.evaluation.pass ? 1 : 0);
      bucket.passed += runPassed;
      bucket.total += runTotal;
      bucket.turns += run.metrics.turns;
      bucket.calls += run.backendCalls;
      bucket.input += run.metrics.inputTokens;
      bucket.cached += run.metrics.cachedTokens ?? 0;
      bucket.effectiveIn += run.metrics.effectiveInputTokens ?? run.metrics.inputTokens;
      bucket.think += run.metrics.thinkingTokens;
      bucket.output += run.metrics.outputTokens;
      bucket.durationMs += run.durationMs;

      const label = run.mode === "standard" ? "  Standard (14 JSON tools)" : "  Code Mode (1 exec tool)";
      const badge = formatPassBadge(run.evaluation, C);
      const effIn = run.metrics.effectiveInputTokens ?? run.metrics.inputTokens;
      const row = [
        [label, 28, "left"],
        [badge, 6, "left"],
        [fmtInt(run.metrics.turns), 6, "right"],
        [fmtInt(run.backendCalls), 9, "right"],
        [fmtInt(run.metrics.inputTokens), 10, "right"],
        [fmtInt(run.metrics.cachedTokens ?? 0), 8, "right"],
        [fmtInt(effIn), 9, "right"],
        [fmtInt(run.metrics.thinkingTokens), 9, "right"],
        [fmtInt(run.metrics.outputTokens), 8, "right"],
        [fmtInt(run.metrics.peakContextTokens), 9, "right"],
        [`${(run.durationMs / 1000).toFixed(2)}s`, 8, "right"],
      ];
      console.log(row.map(([v, w, a]) => pad(v, w, a)).join("  "));
    }

    const stdEff = standard.metrics.effectiveInputTokens ?? standard.metrics.inputTokens;
    const cmEff = codemode.metrics.effectiveInputTokens ?? codemode.metrics.inputTokens;
    const deltaRow = [
      [`  ${C.yellow}-> Code Mode Delta${C.reset}`, 28, "left"],
      ["", 6, "left"],
      [pctDelta(standard.metrics.turns, codemode.metrics.turns), 6, "right"],
      [pctDelta(standard.backendCalls, codemode.backendCalls), 9, "right"],
      [pctDelta(standard.metrics.inputTokens, codemode.metrics.inputTokens), 10, "right"],
      ["—", 8, "right"],
      [pctDelta(stdEff, cmEff), 9, "right"],
      [pctDelta(standard.metrics.thinkingTokens, codemode.metrics.thinkingTokens), 9, "right"],
      [pctDelta(standard.metrics.outputTokens, codemode.metrics.outputTokens), 8, "right"],
      [pctDelta(standard.metrics.peakContextTokens, codemode.metrics.peakContextTokens), 9, "right"],
      [pctDelta(standard.durationMs, codemode.durationMs), 8, "right"],
    ];
    console.log(`${C.dim}${deltaRow.map(([v, w, a]) => pad(v, w, a)).join("  ")}${C.reset}\n`);
  }

  if (results.length > 1) {
    console.log("-".repeat(130));
    console.log(`${C.bold}TOTAL ACROSS ${results.length} TASKS${C.reset}`);
    for (const [mode, label] of [
      ["standard", "  Standard (14 JSON tools)"],
      ["codemode", "  Code Mode (1 exec tool)"],
    ]) {
      const b = totals[mode];
      const passColor = b.passed === b.total ? C.green : C.yellow;
      const row = [
        [label, 28, "left"],
        [`${passColor}${b.passed}/${b.total}${C.reset}`, 6, "left"],
        [fmtInt(b.turns), 6, "right"],
        [fmtInt(b.calls), 9, "right"],
        [fmtInt(b.input), 10, "right"],
        [fmtInt(b.cached), 8, "right"],
        [fmtInt(b.effectiveIn), 9, "right"],
        [fmtInt(b.think), 9, "right"],
        [fmtInt(b.output), 8, "right"],
        ["—", 9, "right"],
        [`${(b.durationMs / 1000).toFixed(2)}s`, 8, "right"],
      ];
      console.log(row.map(([v, w, a]) => pad(v, w, a)).join("  "));
    }
    const totalDelta = [
      [`  ${C.yellow}-> Overall Delta${C.reset}`, 28, "left"],
      ["", 6, "left"],
      [pctDelta(totals.standard.turns, totals.codemode.turns), 6, "right"],
      [pctDelta(totals.standard.calls, totals.codemode.calls), 9, "right"],
      [pctDelta(totals.standard.input, totals.codemode.input), 10, "right"],
      ["—", 8, "right"],
      [pctDelta(totals.standard.effectiveIn, totals.codemode.effectiveIn), 9, "right"],
      [pctDelta(totals.standard.think, totals.codemode.think), 9, "right"],
      [pctDelta(totals.standard.output, totals.codemode.output), 8, "right"],
      ["—", 9, "right"],
      [pctDelta(totals.standard.durationMs, totals.codemode.durationMs), 8, "right"],
    ];
    console.log(`${C.dim}${totalDelta.map(([v, w, a]) => pad(v, w, a)).join("  ")}${C.reset}`);
  }
  console.log(
    `${C.dim}  *Eff. In = uncached input tokens + 0.25 * cached input tokens (75% Gemini cache discount).${C.reset}\n`
  );
}

export function saveBenchmarkResults(resultsDir, results, opts, totalTasksCount = 4) {
  fs.mkdirSync(resultsDir, { recursive: true });
  const suffix = opts.thinkingLevel ? `-${opts.thinkingLevel.toLowerCase()}` : "";
  const taskSuffix = opts.taskFilter ? `-task-${opts.taskFilter}` : "";
  const latencySuffix =
    opts.latencyMs && opts.latencyMs !== 10 ? `-lat${opts.latencyMs}ms` : "";
  const safeBase = String(`${opts.model}${suffix}${latencySuffix}${taskSuffix}`).replace(
    /[^a-zA-Z0-9._-]/g,
    "_"
  );
  // Timestamped so a re-run never overwrites an earlier (possibly committed) trace
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");
  const outPath = path.join(
    resultsDir,
    opts.smoke ? "smoke-latest.json" : `${safeBase}-${stamp}.json`
  );

  const payload = JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      mode: opts.smoke ? "smoke" : "live",
      model: opts.model,
      thinkingLevel: opts.thinkingLevel,
      latencyMs: opts.latencyMs ?? 10,
      runs: opts.runs ?? 1,
      order: opts.order ?? "alternate",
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
  if (!opts.smoke && results.length === totalTasksCount && !opts.taskFilter) {
    fs.writeFileSync(path.join(resultsDir, "latest.json"), payload);
  }
  console.log(`Saved full trace & token breakdown to: ${outPath}\n`);
}
