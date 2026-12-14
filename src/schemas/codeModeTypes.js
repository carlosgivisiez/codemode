/**
 * WHAT CODE MODE SENDS TO THE MODEL:
 * A single `exec({ code: string })` tool whose description embeds compact
 * TypeScript `.d.ts` declarations for all 14 functions.
 *
 * Compare this with `standardSchemas.js`:
 * 1. Compactness: TypeScript syntax is far denser than JSON Schema objects.
 * 2. Upfront Return Types (`Promise<...>`): Because the model knows the exact output
 *    fields of `listProjects()` and `listIssues()` ahead of time, it can chain
 *    `listProjects -> listIssues -> filter -> archiveIssue` inside a single script!
 * 3. Explicit Context Gate (`text()`): Raw API payloads stay inside the sandbox;
 *    only strings passed to `text()` enter the LLM's conversation history.
 */

import { Type } from "@google/genai";

export const CODE_MODE_TYPE_DECLARATIONS = `
declare namespace tools {
  namespace linear {
    function listProjects(): Promise<Array<{ id: string; key: string; name: string; lead: string; team: string }>>;
    function listIssues(args: { projectId: string }): Promise<Array<{
      id: string;
      identifier: string;
      projectId: string;
      title: string;
      description: string;
      priority: "low" | "medium" | "high" | "urgent";
      ageDays: number;
      assignee: { id: string; name: string; email: string } | null;
      labels: string[];
      archived: boolean;
    }>>;
    function getIssue(args: { identifier: string }): Promise<{
      id: string;
      identifier: string;
      projectId: string;
      title: string;
      description: string;
      priority: "low" | "medium" | "high" | "urgent";
      ageDays: number;
      assignee: { id: string; name: string; email: string } | null;
      labels: string[];
    }>;
    function archiveIssue(args: { id: string }): Promise<{ ok: boolean; id: string; identifier: string }>;
  }

  namespace github {
    function listOpenPRs(args: { repo: string }): Promise<Array<{
      number: number;
      title: string;
      author: string;
      branch: string;
      body: string;
      repo: string;
      changedFilesCount: number;
    }>>;
    function listPRFiles(args: { repo: string; pr: number }): Promise<Array<{
      path: string;
      additions: number;
      deletions: number;
    }>>;
    function runSecurityScan(args: { repo: string; pr: number; path: string }): Promise<{
      repo: string;
      pr: number;
      path: string;
      findings: string[];
      passed: boolean;
    }>;
    function postPRComment(args: { repo: string; pr: number; body: string }): Promise<{ posted: boolean; commentId: string }>;
  }

  namespace slack {
    function listChannels(): Promise<Array<{ id: string; name: string }>>;
    function postMessage(args: { channel: string; text: string }): Promise<{ ok: boolean; channel: string }>;
  }

  namespace directory {
    function getUserProfile(args: { email: string }): Promise<{ id: string; name: string; email: string; timezone: string } | null>;
  }
  namespace docs {
    function searchDocs(args: { query: string }): Promise<Array<{ title: string; url: string }>>;
  }
  namespace ops {
    function getDeployStatus(args: { env: string }): Promise<{ env: string; version: string; healthy: boolean }>;
  }
  namespace calendar {
    function createReminder(args: { title: string; when: string }): Promise<{ created: boolean }>;
  }
}

/** Emit text back into your LLM context window. ONLY what you pass to text() is returned! */
declare function text(output: string): void;

/** Persist arbitrary data across turns in host memory without paying context token costs. */
declare function store(key: string, value: unknown): void;
declare function load<T = unknown>(key: string): T | undefined;
`.trim();

export const EXEC_TOOL_DECLARATION = {
  name: "exec",
  description: `Execute an async JavaScript body inside an isolated sandbox.
Rules:
- Write top-level statements directly using \`await\` (do NOT wrap your code in \`(async () => { ... })()\`). No \`import\` or \`require\`.
- Use \`Promise.all(...)\` to fan out independent calls concurrently.
- IMPORTANT: Return values and intermediate variables stay inside the sandbox. ONLY strings passed to \`text(str)\` enter your LLM context window!
- When a task requires semantic reading/judgment (e.g. comparing bug descriptions to detect true semantic duplicates), fetch and print the relevant items via \`text()\` in Turn 1 (optionally caching via \`store(key, data)\`), then execute mutations in Turn 2.

Available globals & TypeScript declarations:
${CODE_MODE_TYPE_DECLARATIONS}`,
  parameters: {
    type: Type.OBJECT,
    properties: {
      code: {
        type: Type.STRING,
        description: "Async JavaScript code body to run in the sandbox.",
      },
    },
    required: ["code"],
  },
};
