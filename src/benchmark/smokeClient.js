/**
 * Deterministic mock Gemini client for `--smoke` offline verification.
 * Exercises both Standard Mode (multi-turn parallel JSON calls) and Code Mode (VM `exec` scripts,
 * including `store()` + `load()` across a 2-turn Probe -> Judge -> Act loop on Tier 3)
 * to validate harness plumbing & ground-truth evaluators.
 */
export function createSmokeClient() {
  const approxTokens = (obj) => Math.ceil(JSON.stringify(obj).length / 4);

  return {
    models: {
      async generateContent({ contents, config }) {
        const isCodeMode =
          config.tools?.[0]?.functionDeclarations?.length === 1 &&
          config.tools[0].functionDeclarations[0].name === "exec";

        const promptText = contents[0]?.parts?.[0]?.text ?? "";
        const turnIndex = Math.floor(contents.length / 2); // 0, 1, 2...
        const promptTokenCount =
          approxTokens(contents) + approxTokens(config.tools) + approxTokens(config.systemInstruction);

        const replyCall = (calls, thoughts = 120) => {
          const parts = calls.map((c, idx) => ({
            functionCall: { id: `call_${turnIndex}_${idx}`, name: c.name, args: c.args },
          }));
          const candidatesTokenCount = approxTokens(parts);
          return {
            candidates: [{ content: { role: "model", parts } }],
            functionCalls: parts.map((p) => p.functionCall),
            text: "",
            usageMetadata: {
              promptTokenCount,
              candidatesTokenCount,
              thoughtsTokenCount: thoughts,
              totalTokenCount: promptTokenCount + candidatesTokenCount + thoughts,
            },
          };
        };

        const replyText = (text, thoughts = 60) => {
          const candidatesTokenCount = Math.ceil(text.length / 4);
          return {
            candidates: [{ content: { role: "model", parts: [{ text }] } }],
            functionCalls: [],
            text,
            usageMetadata: {
              promptTokenCount,
              candidatesTokenCount,
              thoughtsTokenCount: thoughts,
              totalTokenCount: promptTokenCount + candidatesTokenCount + thoughts,
            },
          };
        };

        // --- TIER 1: LIN-42 ---
        if (promptText.includes("LIN-42")) {
          if (isCodeMode) {
            if (turnIndex === 0) {
              return replyCall(
                [
                  {
                    name: "exec",
                    args: {
                      code: `const issue = await tools.linear.getIssue({ identifier: "LIN-42" });
text(\`\${issue.assignee.name} (\${issue.assignee.email}) - priority: \${issue.priority}\`);`,
                    },
                  },
                ],
                95
              );
            }
            return replyText("LIN-42 is assigned to Elena Rostova (elena@acme.dev) with urgent priority.");
          } else {
            if (turnIndex === 0) {
              return replyCall([{ name: "linear_getIssue", args: { identifier: "LIN-42" } }], 70);
            }
            return replyText("LIN-42 is assigned to Elena Rostova (elena@acme.dev) and has urgent priority.");
          }
        }

        // --- TIER 2a: Linear Fan-Out ---
        if (promptText.includes("older than 30 days")) {
          if (isCodeMode) {
            if (turnIndex === 0) {
              return replyCall(
                [
                  {
                    name: "exec",
                    args: {
                      code: `const projects = await tools.linear.listProjects();
const summary = [];
let total = 0;
await Promise.all(projects.map(async (p) => {
  const issues = await tools.linear.listIssues({ projectId: p.id });
  const stale = issues.filter((i) => i.assignee === null && i.ageDays > 30);
  await Promise.all(stale.map((i) => tools.linear.archiveIssue({ id: i.id })));
  total += stale.length;
  summary.push(\`\${p.name} (\${p.key}): \${stale.length}\`);
}));
text(\`Total archived: \${total}\\n\` + summary.join("\\n"));`,
                    },
                  },
                ],
                210
              );
            }
            const out = contents.at(-1).parts[0].functionResponse.response.output;
            return replyText(`Archived stale unassigned issues across all projects.\n${out}`);
          } else {
            if (turnIndex === 0) {
              return replyCall([{ name: "linear_listProjects", args: {} }], 90);
            }
            if (turnIndex === 1) {
              const projects = contents.at(-1).parts[0].functionResponse.response.output;
              return replyCall(
                projects.map((p) => ({ name: "linear_listIssues", args: { projectId: p.id } })),
                150
              );
            }
            if (turnIndex === 2) {
              const allIssues = contents
                .at(-1)
                .parts.flatMap((p) => p.functionResponse.response.output);
              const targets = allIssues.filter((i) => i.assignee === null && i.ageDays > 30);
              return replyCall(
                targets.map((i) => ({ name: "linear_archiveIssue", args: { id: i.id } })),
                320
              );
            }
            const projects = contents[2].parts[0].functionResponse.response.output;
            const archivedCount = contents.at(-1).parts.length;
            const breakdown = projects.map((p) => `- ${p.name} (${p.key}): 4`).join("\n");
            return replyText(
              `Archived ${archivedCount} stale unassigned issues:\n${breakdown}`
            );
          }
        }

        // --- TIER 2b: PR Security ---
        if (promptText.includes("acme/backend")) {
          if (isCodeMode) {
            if (turnIndex === 0) {
              return replyCall(
                [
                  {
                    name: "exec",
                    args: {
                      code: `const repo = "acme/backend";
const [prs, channels] = await Promise.all([
  tools.github.listOpenPRs({ repo }),
  tools.slack.listChannels(),
]);
const secChannel = channels.find((c) => c.name === "sec-eng");
const flagged = [];
await Promise.all(prs.map(async (pr) => {
  const files = await tools.github.listPRFiles({ repo, pr: pr.number });
  const targets = files.filter((f) => f.path.endsWith(".ts") && f.additions > 50);
  const scans = await Promise.all(targets.map((f) => tools.github.runSecurityScan({ repo, pr: pr.number, path: f.path })));
  const findings = scans.flatMap((s) => s.findings.map((msg) => \`\${s.path}: \${msg}\`));
  if (findings.length > 0) {
    flagged.push(pr.number);
    await tools.github.postPRComment({ repo, pr: pr.number, body: "Security findings:\\n" + findings.join("\\n") });
  }
}));
flagged.sort((a, b) => a - b);
await tools.slack.postMessage({ channel: secChannel.id, text: \`Flagged PRs with security findings: \${flagged.map((n) => "#" + n).join(", ")}\` });
text(\`Flagged PRs: \${flagged.join(", ")}\`);`,
                    },
                  },
                ],
                240
              );
            }
            return replyText("Scanned open PRs, commented on PRs #203 and #209, and posted summary to #sec-eng.");
          } else {
            if (turnIndex === 0) {
              return replyCall([{ name: "github_listOpenPRs", args: { repo: "acme/backend" } }], 90);
            }
            if (turnIndex === 1) {
              const prs = contents.at(-1).parts[0].functionResponse.response.output;
              return replyCall(
                prs.map((pr) => ({
                  name: "github_listPRFiles",
                  args: { repo: "acme/backend", pr: pr.number },
                })),
                140
              );
            }
            if (turnIndex === 2) {
              const prs = contents[2].parts[0].functionResponse.response.output;
              const fileLists = contents.at(-1).parts;
              const scans = [];
              prs.forEach((pr, idx) => {
                const files = fileLists[idx].functionResponse.response.output;
                for (const f of files) {
                  if (f.path.endsWith(".ts") && f.additions > 50) {
                    scans.push({
                      name: "github_runSecurityScan",
                      args: { repo: "acme/backend", pr: pr.number, path: f.path },
                    });
                  }
                }
              });
              return replyCall(scans, 220);
            }
            if (turnIndex === 3) {
              return replyCall(
                [
                  {
                    name: "github_postPRComment",
                    args: {
                      repo: "acme/backend",
                      pr: 203,
                      body: "Security findings in jwtVerifier.ts: missing exp claim verification and HS256 accepted.",
                    },
                  },
                  {
                    name: "github_postPRComment",
                    args: {
                      repo: "acme/backend",
                      pr: 209,
                      body: "Security findings in stripeHandler.ts: missing Stripe-Signature header verification.",
                    },
                  },
                  {
                    name: "slack_postMessage",
                    args: { channel: "#sec-eng", text: "Security findings flagged on PR #203 and PR #209." },
                  },
                ],
                180
              );
            }
            return replyText("Flagged PRs #203 and #209 with PR comments and alerted #sec-eng.");
          }
        }

        // --- TIER 3: Semantic Duplicate Triage ---
        if (isCodeMode) {
          if (turnIndex === 0) {
            // Smart 2-turn Probe -> Judge -> Act pattern using store() + load()
            return replyCall(
              [
                {
                  name: "exec",
                  args: {
                    code: `const projects = await tools.linear.listProjects();
const auth = projects.find((p) => p.name === "Auth & Identity");
const issues = await tools.linear.listIssues({ projectId: auth.id });
store("authIssues", issues);
text(issues.map((i) => \`\${i.identifier}: \${i.title} — \${i.description}\`).join("\\n"));`,
                  },
                },
              ],
              160
            );
          }
          if (turnIndex === 1) {
            return replyCall(
              [
                {
                  name: "exec",
                  args: {
                    code: `const cached = load("authIssues") || [];
const dupeSet = new Set(["LIN-105", "LIN-108", "LIN-111"]);
const targets = cached.filter((i) => dupeSet.has(i.identifier));
await Promise.all(targets.map((i) => tools.linear.archiveIssue({ id: i.id })));
text("Archived: " + targets.map((i) => i.identifier).join(", "));`,
                  },
                },
              ],
              240
            );
          }
          return replyText(
            "Kept LIN-102 open as canonical and archived duplicates LIN-105, LIN-108, and LIN-111."
          );
        } else {
          if (turnIndex === 0) {
            return replyCall([{ name: "linear_listProjects", args: {} }], 80);
          }
          if (turnIndex === 1) {
            return replyCall([{ name: "linear_listIssues", args: { projectId: "proj_1" } }], 90);
          }
          if (turnIndex === 2) {
            return replyCall(
              [
                { name: "linear_archiveIssue", args: { id: "LIN-105" } },
                { name: "linear_archiveIssue", args: { id: "LIN-108" } },
                { name: "linear_archiveIssue", args: { id: "LIN-111" } },
              ],
              250
            );
          }
          return replyText(
            "Kept LIN-102 open as canonical and archived its duplicates LIN-105, LIN-108, and LIN-111."
          );
        }
      },
    },
  };
}
