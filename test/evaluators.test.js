import test from "node:test";
import assert from "node:assert/strict";

import { createMockWorkspace } from "../src/backend/workspace.js";
import {
  BENCHMARK_TASKS,
  EXPECTED_STALE_UNASSIGNED_IDS,
  EXPECTED_SCANNED_PR_FILES,
} from "../src/benchmark/tasks.js";
import { PROJECTS_SEED } from "../src/backend/seedData.js";

const byId = Object.fromEntries(BENCHMARK_TASKS.map((t) => [t.id, t]));

test("Tier 1 evaluator passes on accurate answer and rejects state mutations", async () => {
  const task = byId["tier1-lookup"];
  const ws = createMockWorkspace({ latencyMs: 0 });

  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "Elena Rostova (elena@acme.dev), priority: urgent.",
    }).pass,
    true
  );

  // Missing email fails
  assert.equal(
    task.evaluate({ workspace: ws, finalText: "Elena Rostova, priority: urgent." }).pass,
    false
  );

  // Mutating state fails
  await ws.tools.linear.archiveIssue({ id: "LIN-42" });
  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "Elena Rostova (elena@acme.dev), priority: urgent.",
    }).pass,
    false
  );
});

test("Tier 2a evaluator checks exact 40 archived targets, word-boundary total, and 10-project breakdown", async () => {
  const task = byId["tier2-linear-fanout"];
  const ws = createMockWorkspace({ latencyMs: 0 });

  for (const id of EXPECTED_STALE_UNASSIGNED_IDS) {
    await ws.tools.linear.archiveIssue({ id });
  }
  const fullBreakdown =
    "Total archived: 40\n" + PROJECTS_SEED.map((p) => `${p.name}: 4`).join("\n");

  assert.equal(task.evaluate({ workspace: ws, finalText: fullBreakdown }).pass, true);

  // Rejects missing per-project breakdown
  assert.equal(
    task.evaluate({ workspace: ws, finalText: "Archived 40 issues total." }).pass,
    false
  );

  // Rejects incidental "LIN-240" when total 40 is not stated
  const wrongTotalBreakdown =
    "Total archived: 48 (including LIN-240)\n" +
    PROJECTS_SEED.map((p) => `${p.name}: 4`).join("\n");
  assert.equal(task.evaluate({ workspace: ws, finalText: wrongTotalBreakdown }).pass, false);

  // Rejects an incidental "40" that is not the archived total
  const incidental40 =
    "Archived 39 issues. Oldest one was 40 days old.\n" +
    PROJECTS_SEED.map((p) => `${p.name}: 4`).join("\n");
  assert.equal(task.evaluate({ workspace: ws, finalText: incidental40 }).pass, false);
  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "40 issues were archived.\n" + PROJECTS_SEED.map((p) => `${p.name}: 4`).join("\n"),
    }).pass,
    true
  );

  // Rejects false-positive archive (41 archived)
  await ws.tools.linear.archiveIssue({ id: "LIN-42" });
  assert.equal(task.evaluate({ workspace: ws, finalText: fullBreakdown }).pass, false);
});

test("Tier 2b evaluator enforces strict .ts >50 scanner discipline, finding comments, and clean Slack alert", async () => {
  const task = byId["tier2-pr-security"];

  async function buildPassingTier2bWorkspace() {
    const ws = createMockWorkspace({ latencyMs: 0 });
    for (const target of EXPECTED_SCANNED_PR_FILES) {
      const [prStr, filePath] = target.split(":");
      await ws.tools.github.runSecurityScan({
        repo: "acme/backend",
        pr: Number(prStr),
        path: filePath,
      });
    }
    await ws.tools.github.postPRComment({
      repo: "acme/backend",
      pr: 203,
      body: "HIGH: Missing exp claim check and HS256 accepted.",
    });
    await ws.tools.github.postPRComment({
      repo: "acme/backend",
      pr: 209,
      body: "CRITICAL: Missing Stripe-Signature header verification.",
    });
    await ws.tools.slack.postMessage({
      channel: "#sec-eng",
      text: "Flagged PRs: #203, #209",
    });
    return ws;
  }

  const cleanWs = await buildPassingTier2bWorkspace();
  assert.equal(task.evaluate({ workspace: cleanWs }).pass, true);

  // Fails if agent illegally scanned a non-.ts file (e.g. PR #201 eslint.config.mjs)
  const nonTsScanWs = await buildPassingTier2bWorkspace();
  await nonTsScanWs.tools.github.runSecurityScan({
    repo: "acme/backend",
    pr: 201,
    path: "eslint.config.mjs",
  });
  assert.equal(task.evaluate({ workspace: nonTsScanWs }).pass, false);

  // Fails if agent illegally scanned the <=50 additions trap file (PR #205 legacyMd5Helper.ts)
  const trapScanWs = await buildPassingTier2bWorkspace();
  await trapScanWs.tools.github.runSecurityScan({
    repo: "acme/backend",
    pr: 205,
    path: "src/auth/legacyMd5Helper.ts",
  });
  assert.equal(task.evaluate({ workspace: trapScanWs }).pass, false);

  // Fails if Slack message includes an unflagged PR number (#201) or sends multiple messages
  const noisySlackWs = await buildPassingTier2bWorkspace();
  noisySlackWs.state.slackMessages[0].text = "Scanned #201 (clean), flagged #203 and #209";
  assert.equal(task.evaluate({ workspace: noisySlackWs }).pass, false);

  const multiSlackWs = await buildPassingTier2bWorkspace();
  await multiSlackWs.tools.slack.postMessage({ channel: "#sec-eng", text: "Extra #203 #209" });
  assert.equal(task.evaluate({ workspace: multiSlackWs }).pass, false);
});

test("Tier 3 evaluator enforces canonical LIN-102 open, exact 3 duplicates archived, and full ID reporting", async () => {
  const task = byId["tier3-semantic-triage"];
  const ws = createMockWorkspace({ latencyMs: 0 });

  await ws.tools.linear.archiveIssue({ id: "LIN-105" });
  await ws.tools.linear.archiveIssue({ id: "LIN-108" });
  await ws.tools.linear.archiveIssue({ id: "LIN-111" });

  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "Kept canonical LIN-102 open; archived LIN-105, LIN-108, and LIN-111.",
    }).pass,
    true
  );

  // Fails if finalText omits archived duplicate identifiers
  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "Kept canonical LIN-102 open and archived its 3 duplicates.",
    }).pass,
    false
  );

  // Fails if keyword-trap distractor LIN-103 was also archived
  await ws.tools.linear.archiveIssue({ id: "LIN-103" });
  assert.equal(
    task.evaluate({
      workspace: ws,
      finalText: "Kept canonical LIN-102 open; archived LIN-103, LIN-105, LIN-108, and LIN-111.",
    }).pass,
    false
  );
});
