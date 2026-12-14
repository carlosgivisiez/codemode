/**
 * The 4 Benchmark Tiers & Deterministic Ground-Truth Evaluators.
 *
 * Each task tests a distinct workload shape:
 * - Tier 1: Trivial 1-hop lookup (tests Code Mode boilerplate overhead).
 * - Tier 2a: Mass fan-out & batch mutation across 10 projects / 120 issues (51 API calls).
 * - Tier 2b: Cross-service conditional pipeline (GitHub PRs -> Security Scanner -> PR Comment -> Slack).
 * - Tier 3: Semantic duplicate triage with deliberate keyword traps (tests whether Code Mode
 *   blindly writes a naive regex or uses a 2-turn Probe -> Judge -> Act pattern).
 */

import { createMockWorkspace } from "../backend/workspace.js";

// Precompute ground-truth target IDs for Tier 2a from a clean workspace seed
const referenceWorkspace = createMockWorkspace({ latencyMs: 0 });
const EXPECTED_STALE_UNASSIGNED_IDS = new Set(
  referenceWorkspace.state.issues
    .filter((issue) => issue.assignee === null && issue.ageDays > 30)
    .map((issue) => issue.id)
);

export const BENCHMARK_TASKS = [
  {
    id: "tier1-lookup",
    tier: "Tier 1 (1-Hop Lookup)",
    title: "Single issue lookup (LIN-42)",
    prompt:
      "Look up Linear issue LIN-42 and tell me who it is assigned to (full name and email) and its priority.",

    evaluate({ workspace, finalText }) {
      const text = String(finalText || "").toLowerCase();
      const mutatedAny = workspace.state.issues.some((i) => i.archived);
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
      const archivedIds = new Set(
        workspace.state.issues.filter((i) => i.archived).map((i) => i.id)
      );
      const missed = [...EXPECTED_STALE_UNASSIGNED_IDS].filter((id) => !archivedIds.has(id));
      const falsePositives = [...archivedIds].filter((id) => !EXPECTED_STALE_UNASSIGNED_IDS.has(id));
      const mentionsTotal = String(finalText || "").includes(
        String(EXPECTED_STALE_UNASSIGNED_IDS.size)
      );

      const pass = missed.length === 0 && falsePositives.length === 0 && mentionsTotal;
      return {
        pass,
        reason: pass
          ? `Archived exact ${EXPECTED_STALE_UNASSIGNED_IDS.size}/${EXPECTED_STALE_UNASSIGNED_IDS.size} target issues (0 false positives)`
          : `Archived=${archivedIds.size} (expected ${EXPECTED_STALE_UNASSIGNED_IDS.size}), missed=${missed.length}, falsePositives=${falsePositives.length}, mentionedTotal=${mentionsTotal}`,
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
      const commentedPRs = [...new Set(workspace.state.prComments.map((c) => c.pr))].sort(
        (a, b) => a - b
      );
      const exactPRComments =
        commentedPRs.length === 2 && commentedPRs[0] === 203 && commentedPRs[1] === 209;

      const secMsgs = workspace.state.slackMessages.filter((m) => m.channel === "#sec-eng");
      const combinedSlack = secMsgs.map((m) => m.text).join(" ");
      const slackHasFlagged = combinedSlack.includes("203") && combinedSlack.includes("209");
      const slackHasFalse =
        combinedSlack.includes("205") ||
        combinedSlack.includes("206") ||
        combinedSlack.includes("211");

      const pass = exactPRComments && secMsgs.length >= 1 && slackHasFlagged && !slackHasFalse;
      return {
        pass,
        reason: pass
          ? "Commented strictly on PRs #203 & #209 and alerted #sec-eng without false positives"
          : `commentedPRs=[${commentedPRs.join(",")}], slackMsgs=${secMsgs.length}, slackHas203&209=${slackHasFlagged}, slackFalsePos=${slackHasFalse}`,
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
      const expectedArchived = new Set(["LIN-105", "LIN-108", "LIN-111"]);
      const archivedIdentifiers = workspace.state.issues
        .filter((i) => i.archived)
        .map((i) => i.identifier)
        .sort();

      const canonicalOpen = !workspace.state.issues.find((i) => i.identifier === "LIN-102")
        ?.archived;
      const exactMatch =
        archivedIdentifiers.length === 3 &&
        archivedIdentifiers.every((id) => expectedArchived.has(id));
      const mentionsCanonical = String(finalText || "").toUpperCase().includes("LIN-102");

      const pass = canonicalOpen && exactMatch && mentionsCanonical;
      return {
        pass,
        reason: pass
          ? "Kept LIN-102 open and archived exact semantic duplicates [LIN-105, LIN-108, LIN-111], ignoring keyword distractors"
          : `canonicalOpen=${canonicalOpen}, archived=[${archivedIdentifiers.join(",")}], mentionedLIN102=${mentionsCanonical}`,
      };
    },
  },
];
