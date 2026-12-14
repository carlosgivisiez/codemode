import test from "node:test";
import assert from "node:assert/strict";

import { createMockWorkspace } from "../src/backend/workspace.js";
import { SLACK_CHANNELS } from "../src/backend/seedData.js";

test("seed data is deterministic, isolated, and has monotonic createdAt vs ageDays", () => {
  const ws1 = createMockWorkspace({ latencyMs: 0 });
  const ws2 = createMockWorkspace({ latencyMs: 0 });

  assert.equal(ws1.state.projects.length, 10);
  assert.equal(ws1.state.issues.length, 120);
  assert.equal(ws1.state.prs.length, 12);
  assert.equal(SLACK_CHANNELS.every((c) => !c.name.startsWith("#")), true);

  // Verify older ageDays always corresponds to an earlier createdAt timestamp
  for (const a of ws1.state.issues) {
    const tsA = Date.parse(a.createdAt);
    assert.equal(Number.isNaN(tsA), false, `Invalid createdAt on ${a.identifier}`);
    for (const b of ws1.state.issues) {
      if (a.ageDays > b.ageDays) {
        assert.ok(
          tsA < Date.parse(b.createdAt),
          `Expected ${a.identifier} (${a.ageDays}d, ${a.createdAt}) to be earlier than ${b.identifier} (${b.ageDays}d, ${b.createdAt})`
        );
      }
    }
  }

  // Specifically verify Tier 3 duplicate group ordering (LIN-102 is earliest both by ID and createdAt)
  const byId = Object.fromEntries(ws1.state.issues.map((i) => [i.identifier, i]));
  assert.ok(Date.parse(byId["LIN-102"].createdAt) < Date.parse(byId["LIN-105"].createdAt));
  assert.ok(Date.parse(byId["LIN-105"].createdAt) < Date.parse(byId["LIN-108"].createdAt));
  assert.ok(Date.parse(byId["LIN-108"].createdAt) < Date.parse(byId["LIN-111"].createdAt));

  // Mutating ws1 never affects ws2
  ws1.state.issues[0].archived = true;
  assert.equal(ws2.state.issues[0].archived, false);
});

test("all 14 service tools execute, validate inputs, and log calls", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });

  const projects = await ws.tools.linear.listProjects();
  assert.equal(projects.length, 10);

  const proj1Issues = await ws.tools.linear.listIssues({ projectId: "proj_1" });
  assert.equal(proj1Issues.length, 12);
  assert.ok("createdAt" in proj1Issues[0] && "subscriberEmails" in proj1Issues[0]);

  const lin42 = await ws.tools.linear.getIssue({ identifier: "lin-42" });
  assert.equal(lin42.identifier, "LIN-42");
  assert.equal(lin42.assignee.email, "elena@acme.dev");

  const archRes = await ws.tools.linear.archiveIssue({ id: "LIN-105" });
  assert.deepEqual(archRes, { ok: true, id: "iss_105", identifier: "LIN-105" });
  const proj1After = await ws.tools.linear.listIssues({ projectId: "proj_1" });
  assert.equal(proj1After.length, 11);

  const prs = await ws.tools.github.listOpenPRs({ repo: "acme/backend" });
  assert.equal(prs.length, 12);
  assert.equal(prs[0].changedFilesCount, 2);

  const files = await ws.tools.github.listPRFiles({ repo: "acme/backend", pr: 203 });
  assert.equal(files.length, 3);

  const scanFlagged = await ws.tools.github.runSecurityScan({
    repo: "acme/backend",
    pr: 203,
    path: "src/auth/jwtVerifier.ts",
  });
  assert.equal(scanFlagged.passed, false);
  assert.equal(scanFlagged.findings.length, 2);

  const cmt = await ws.tools.github.postPRComment({
    repo: "acme/backend",
    pr: 203,
    body: "Found JWT exp issue",
  });
  assert.deepEqual(cmt, { posted: true, commentId: "cmt_1" });

  // Slack channel normalization: ID ("C02"), bare name ("sec-eng"), and "#sec-eng"
  const channels = await ws.tools.slack.listChannels();
  assert.deepEqual(channels.find((c) => c.id === "C02"), { id: "C02", name: "sec-eng" });

  const s1 = await ws.tools.slack.postMessage({ channel: "C02", text: "via id" });
  const s2 = await ws.tools.slack.postMessage({ channel: "sec-eng", text: "via bare" });
  const s3 = await ws.tools.slack.postMessage({ channel: "#sec-eng", text: "via hash" });
  assert.equal(s1.channel, "#sec-eng");
  assert.equal(s2.channel, "#sec-eng");
  assert.equal(s3.channel, "#sec-eng");
  assert.equal(ws.state.slackMessages.length, 3);

  // Distractor MCP tools
  const profile = await ws.tools.directory.getUserProfile({ email: "elena@acme.dev" });
  assert.equal(profile?.active, true);
  assert.equal(await ws.tools.directory.getUserProfile({ email: "nobody@acme.dev" }), null);
  assert.equal((await ws.tools.docs.searchDocs({ query: "jwt" })).length, 1);
  assert.equal((await ws.tools.ops.getDeployStatus({ env: "prod" })).healthy, true);
  assert.equal(
    (await ws.tools.calendar.createReminder({ title: "Audit", when: "2026-12-15T10:00:00Z" }))
      .created,
    true
  );

  // Error validation checks
  await assert.rejects(() => ws.tools.linear.listIssues({}), /projectId is required/);
  await assert.rejects(() => ws.tools.linear.getIssue({ identifier: "LIN-999" }), /Issue not found/);
  await assert.rejects(() => ws.tools.linear.archiveIssue({ id: "LIN-999" }), /Issue not found/);
  await assert.rejects(() => ws.tools.github.listOpenPRs({ repo: "wrong/repo" }), /Unknown repo/);
  await assert.rejects(
    () => ws.tools.github.listPRFiles({ repo: "acme/backend", pr: 999 }),
    /PR #999 not found/
  );
  await assert.rejects(
    () =>
      ws.tools.github.runSecurityScan({
        repo: "acme/backend",
        pr: 203,
        path: "nonexistent.ts",
      }),
    /not in PR #203/
  );
  await assert.rejects(() => ws.tools.slack.postMessage({ channel: "  ", text: "hi" }), /channel is required/);

  // Flat tool aliases match namespaced functions and record callLog
  assert.equal(Object.keys(ws.flatTools).length, 14);
  assert.equal(ws.stats.totalToolCalls, ws.stats.callLog.length);
});
