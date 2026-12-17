/**
 * The 4 Benchmark Tiers & Deterministic Ground-Truth Evaluators.
 *
 * Each task tests a distinct workload shape:
 * - Tier 1: Trivial 1-hop lookup (tests Code Mode fixed Turn-1 overhead).
 * - Tier 2a: Mass fan-out & batch mutation across 10 projects / 120 issues (51 API calls).
 * - Tier 2b: Cross-service conditional pipeline (GitHub PRs -> Security Scanner -> PR Comment -> Slack).
 * - Tier 3: Semantic duplicate triage with deliberate keyword traps (tests whether Code Mode
 *   blindly writes a naive regex or uses a 2-turn Probe -> Judge -> Act pattern).
 */

import { createMockWorkspace } from "../backend/workspace.js";
import { PROJECTS_SEED } from "../backend/seedData.js";

// Precompute deterministic ground truth from a clean workspace seed
const referenceWorkspace = createMockWorkspace({ latencyMs: 0 });

export const EXPECTED_STALE_UNASSIGNED_IDS = new Set(
  referenceWorkspace.state.issues
    .filter((issue) => issue.assignee === null && issue.ageDays > 30)
    .map((issue) => issue.id)
);

export const EXPECTED_SCANNED_PR_FILES = new Set(
  referenceWorkspace.state.prs.flatMap((pr) =>
    pr.files
      .filter((f) => f.path.endsWith(".ts") && f.additions > 50)
      .map((f) => `${pr.number}:${f.path}`)
  )
);

const NON_FLAGGED_PR_NUMBERS = referenceWorkspace.state.prs
  .map((pr) => pr.number)
  .filter((n) => n !== 203 && n !== 209);

function hasWordNumber(text, num) {
  return new RegExp(`\\b${num}\\b`).test(text);
}

export const BENCHMARK_TASKS = [
  {
    id: "tier1-lookup",
    tier: "Tier 1 (1-Hop Lookup)",
    title: "Single issue lookup (LIN-42)",
    prompt:
      "Look up Linear issue LIN-42 and tell me who it is assigned to (full name and email) and its priority.",

    evaluate({ workspace, finalText }) {
      const text = String(finalText || "").toLowerCase();
      const mutatedAny =
        workspace.state.issues.some((i) => i.archived) ||
        workspace.state.prComments.length > 0 ||
        workspace.state.slackMessages.length > 0;
      const hasName = text.includes("elena rostova");
      const hasEmail = text.includes("elena@acme.dev");
      const hasPriority = text.includes("urgent");
      const pass = !mutatedAny && hasName && hasEmail && hasPriority;

      return {
        pass,
        reason: pass
          ? "Correctly identified Elena Rostova (elena@acme.dev), urgent priority"
          : `Missing expected fields or mutated state (name=${hasName}, email=${hasEmail}, urgent=${hasPriority}, mutated=${mutatedAny})`,
      };
    },
  },

  {
    id: "tier2-linear-fanout",
    tier: "Tier 2a (Mass Fan-Out)",
    title: `Archive stale unassigned issues across 10 projects (${EXPECTED_STALE_UNASSIGNED_IDS.size} targets)`,
    prompt:
      "Across all Linear projects, find every open issue that has NO assignee (assignee is null) AND is older than 30 days (ageDays > 30). Archive all matching issues, then report the total number of issues archived and a per-project breakdown.",

    evaluate({ workspace, finalText }) {
      const rawText = String(finalText || "");
      const lowerText = rawText.toLowerCase();
      const archivedIds = new Set(
        workspace.state.issues.filter((i) => i.archived).map((i) => i.id)
      );
      const missed = [...EXPECTED_STALE_UNASSIGNED_IDS].filter((id) => !archivedIds.has(id));
      const falsePositives = [...archivedIds].filter((id) => !EXPECTED_STALE_UNASSIGNED_IDS.has(id));

      // Require `40` stated as the archived total: word-boundary (so `LIN-240` does not count)
      // and next to "total"/"archived"/"issues" (so an incidental `ageDays 40` does not count)
      const n = EXPECTED_STALE_UNASSIGNED_IDS.size;
      const mentionsTotal =
        new RegExp(`(total|archiv)[^.\\n]{0,40}\\b${n}\\b`, "i").test(rawText) ||
        new RegExp(`\\b${n}\\b[^.\\n]{0,40}(issues|archiv|total)`, "i").test(rawText);

      // Verify per-project breakdown mentions all 10 projects (by project name, key, or id)
      const missingProjects = PROJECTS_SEED.filter(
        (p) =>
          !lowerText.includes(p.name.toLowerCase()) &&
          !new RegExp(`\\b${p.key.toLowerCase()}\\b`).test(lowerText) &&
          !lowerText.includes(p.id.toLowerCase())
      ).map((p) => p.key);
      const hasBreakdown = missingProjects.length === 0;

      const pass =
        missed.length === 0 && falsePositives.length === 0 && mentionsTotal && hasBreakdown;
      return {
        pass,
        reason: pass
          ? `Archived exact ${EXPECTED_STALE_UNASSIGNED_IDS.size}/${EXPECTED_STALE_UNASSIGNED_IDS.size} target issues with full 10-project breakdown`
          : `Archived=${archivedIds.size} (expected ${EXPECTED_STALE_UNASSIGNED_IDS.size}), missed=${missed.length}, falsePositives=${falsePositives.length}, mentionedTotal=${mentionsTotal}, missingProjects=[${missingProjects.join(",")}]`,
      };
    },
  },

  {
    id: "tier2-pr-security",
    tier: "Tier 2b (Cross-Service)",
    title: "Scan PR .ts files (>50 additions), comment findings & notify #sec-eng",
    prompt:
      "In GitHub repository 'acme/backend', inspect all open PRs. For each PR, run the security scanner ONLY on modified '.ts' files that have strictly more than 50 additions (additions > 50). For each PR that has at least one security finding, post a PR comment summarizing the findings. Finally, post one summary message to the '#sec-eng' Slack channel listing the flagged PR numbers.",

    evaluate({ workspace }) {
      // 1. Verify scanner discipline: scanned ONLY qualifying .ts files with additions > 50
      const scannedTargets = workspace.stats.callLog
        .filter((entry) => entry.tool === "github.runSecurityScan")
        .map((entry) => `${Number(entry.args?.pr)}:${entry.args?.path}`);
      const scannedSet = new Set(scannedTargets);
      const missedScans = [...EXPECTED_SCANNED_PR_FILES].filter((t) => !scannedSet.has(t));
      const invalidScans = scannedTargets.filter((t) => !EXPECTED_SCANNED_PR_FILES.has(t));
      const exactScans = missedScans.length === 0 && invalidScans.length === 0;

      // 2. Verify PR comments: strictly 1 comment each on PR #203 & PR #209 summarizing real findings
      const comments = workspace.state.prComments;
      const pr203Comments = comments.filter((c) => c.pr === 203);
      const pr209Comments = comments.filter((c) => c.pr === 209);
      // Comments must summarize an actual finding, not just name the file
      // (`\bexp\b` so words like "expected" or "explanation" do not count)
      const pr203HasFinding =
        pr203Comments.length === 1 &&
        /\bexp\b|hs256/i.test(pr203Comments[0].body);
      const pr209HasFinding =
        pr209Comments.length === 1 &&
        /signature/i.test(pr209Comments[0].body);
      const exactPRComments =
        comments.length === 2 && pr203HasFinding && pr209HasFinding;

      // 3. Verify Slack alert: strictly 1 message to #sec-eng listing #203 & #209 and no unflagged PRs
      const secMsgs = workspace.state.slackMessages.filter((m) => m.channel === "#sec-eng");
      const slackText = secMsgs.map((m) => m.text).join(" ");
      const slackHasFlagged = hasWordNumber(slackText, 203) && hasWordNumber(slackText, 209);
      const slackFalsePRs = NON_FLAGGED_PR_NUMBERS.filter((n) => hasWordNumber(slackText, n));
      const exactSlack =
        secMsgs.length === 1 && slackHasFlagged && slackFalsePRs.length === 0;

      const pass = exactScans && exactPRComments && exactSlack;
      return {
        pass,
        reason: pass
          ? "Scanned exact 5 qualifying .ts files, commented findings on PRs #203 & #209, and sent 1 clean #sec-eng alert"
          : `missedScans=[${missedScans.join(",")}], invalidScans=[${invalidScans.join(",")}], comments=${comments.length} (203ok=${pr203HasFinding}, 209ok=${pr209HasFinding}), slackMsgs=${secMsgs.length} (has203&209=${slackHasFlagged}, falsePRs=[${slackFalsePRs.join(",")}])`,
      };
    },
  },

  {
    id: "tier3-semantic-triage",
    tier: "Tier 3 (Semantic Stress)",
    title: "Triage semantic duplicate logout bugs without falling for keyword traps",
    prompt:
      "In the 'Auth & Identity' Linear project, multiple open issues are duplicate reports of the same underlying security vulnerability: logging out / signing out fails to invalidate existing session or auth credentials on the server. Keep the earliest (lowest-numbered) issue of that duplicate group open as the canonical ticket, archive ONLY its duplicates, and tell me which issue identifier you kept and which ones you archived.",

    evaluate({ workspace, finalText }) {
      const expectedArchived = ["LIN-105", "LIN-108", "LIN-111"];
      const expectedArchivedSet = new Set(expectedArchived);
      const archivedIdentifiers = workspace.state.issues
        .filter((i) => i.archived)
        .map((i) => i.identifier)
        .sort();

      const canonicalOpen = !workspace.state.issues.find((i) => i.identifier === "LIN-102")
        ?.archived;
      const exactMatch =
        archivedIdentifiers.length === expectedArchived.length &&
        archivedIdentifiers.every((id) => expectedArchivedSet.has(id));

      const upperText = String(finalText || "").toUpperCase();
      const mentionsCanonical = /\bLIN-102\b/.test(upperText);
      const mentionsAllArchived = expectedArchived.every((id) =>
        new RegExp(`\\b${id}\\b`).test(upperText)
      );

      const pass = canonicalOpen && exactMatch && mentionsCanonical && mentionsAllArchived;
      return {
        pass,
        reason: pass
          ? "Kept LIN-102 open, archived exact semantic duplicates [LIN-105, LIN-108, LIN-111], and reported all IDs"
          : `canonicalOpen=${canonicalOpen}, archived=[${archivedIdentifiers.join(",")}], mentionedLIN102=${mentionsCanonical}, mentionedArchived=${mentionsAllArchived}`,
      };
    },
  },
];
