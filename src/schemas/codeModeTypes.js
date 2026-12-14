/**
 * WHAT CODE MODE SENDS TO THE MODEL:
 * A single `exec({ code: string })` tool whose description embeds TypeScript `.d.ts`
 * declarations for all 14 functions.
 *
 * Compare this with `standardSchemas.js`:
 * 1. Upfront Return Types (`Promise<...>`): Because the model knows the exact output
 *    fields of `listProjects()` and `listIssues()` ahead of time, it can chain
 *    `listProjects -> listIssues -> filter -> archiveIssue` inside a single script.
 *    (At 14 small tools, including return shapes + sandbox rules adds ~50-65 tokens on
 *    Turn 1; upfront schema token wins emerge on larger 50+ tool MCP catalogs.)
 * 2. Explicit Context Gate (`text()`): Raw API payloads stay inside the sandbox;
 *    only strings passed to `text()` enter the LLM's conversation history.
 * 3. Out-of-Context State (`store` / `load`): Intermediate data can be cached across
 *    turns in host memory without re-paying prompt token costs.
 */

import { Type } from "@google/genai";

export const CODE_MODE_TYPE_DECLARATIONS = `
declare namespace tools {
  namespace linear {
    interface Project {
      id: string;
      key: string;
      name: string;
      lead: string;
      team: string;
    }

    interface Issue {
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
      createdAt: string;
      cycle: string;
      subscriberEmails: string[];
    }

    function listProjects(): Promise<Project[]>;
    function listIssues(args: { projectId: string }): Promise<Issue[]>;
    function getIssue(args: { identifier: string }): Promise<Issue>;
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
    /** Public channels; \`name\` omits leading '#', e.g. { id: "C02", name: "sec-eng" }. */
    function listChannels(): Promise<Array<{ id: string; name: string }>>;
    /** \`channel\` accepts channel ID ("C02"), bare name ("sec-eng"), or "#sec-eng". */
    function postMessage(args: { channel: string; text: string }): Promise<{ ok: boolean; channel: string; ts: string }>;
  }

  namespace directory {
    function getUserProfile(args: { email: string }): Promise<{
      id: string;
      name: string;
      email: string;
      timezone: string;
      active: boolean;
    } | null>;
  }
  namespace docs {
    function searchDocs(args: { query: string }): Promise<Array<{ title: string; url: string }>>;
  }
  namespace ops {
    function getDeployStatus(args: { env: string }): Promise<{ env: string; version: string; healthy: boolean }>;
  }
  namespace calendar {
    function createReminder(args: { title: string; when: string }): Promise<{ created: boolean; title: string; when: string }>;
  }
}

/** Emit text back into your LLM context window. ONLY what you pass to text() is returned! */
declare function text(output: string): void;

/** Persist arbitrary cloneable data across turns in host memory without paying context token costs. */
declare function store(key: string, value: unknown): void;
declare function load<T = unknown>(key: string): T | undefined;
`.trim();

export const EXEC_TOOL_DECLARATION = {
  name: "exec",
  description: `Execute an async JavaScript body inside a sandboxed runtime.
Rules:
- Write top-level statements directly using \`await\` (do NOT wrap your code in \`(async () => { ... })()\`). No \`import\` or \`require\`.
- Use \`Promise.all(...)\` to fan out independent API calls concurrently instead of sequential \`for ... of\` awaits.
- IMPORTANT: Return values and intermediate variables stay inside the sandbox. ONLY strings passed to \`text(str)\` enter your LLM context window!
- When a task requires semantic comprehension over natural-language text rather than deterministic field rules, inspect the relevant text via \`text()\` first (optionally caching data via \`store(key, value)\` / \`load(key)\`) before mutating state.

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
