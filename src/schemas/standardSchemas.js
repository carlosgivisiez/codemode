/**
 * WHAT STANDARD MODE SENDS TO THE MODEL:
 * 14 individual JSON Schema `functionDeclarations`.
 *
 * Notice two structural limitations of traditional JSON tool schemas:
 * 1. Turn-by-turn bottleneck: Standard `functionDeclarations` describe INPUT parameters,
 *    not OUTPUT shapes, forcing the LLM to call Tool A and wait a full turn to inspect
 *    its JSON response before knowing how to call Tool B.
 * 2. Unfiltered context growth: Every tool response is appended verbatim into conversation
 *    history, flooding context on multi-step fan-out workflows (and scaling poorly as tool
 *    catalogs grow to dozens or hundreds of schemas).
 */

import { Type } from "@google/genai";

export const STANDARD_FUNCTION_DECLARATIONS = [
  // --- Linear ---
  {
    name: "linear_listProjects",
    description: "List all Linear engineering projects in the workspace.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "linear_listIssues",
    description: "List all open (non-archived) Linear issues belonging to a specific projectId.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        projectId: { type: Type.STRING, description: "The project ID, e.g. 'proj_1'" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "linear_getIssue",
    description: "Fetch a single Linear issue directly by its human-readable identifier (e.g. 'LIN-42').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        identifier: { type: Type.STRING, description: "Issue identifier such as 'LIN-42'" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "linear_archiveIssue",
    description: "Archive a Linear issue by its issue id (e.g. 'iss_204') or identifier (e.g. 'LIN-204').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: "The issue id or identifier to archive" },
      },
      required: ["id"],
    },
  },

  // --- GitHub ---
  {
    name: "github_listOpenPRs",
    description: "List all open pull requests in a GitHub repository.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        repo: { type: Type.STRING, description: "Repository slug in 'owner/name' format" },
      },
      required: ["repo"],
    },
  },
  {
    name: "github_listPRFiles",
    description: "List modified files and line addition/deletion counts for a pull request.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        repo: { type: Type.STRING, description: "Repository slug, e.g. 'acme/backend'" },
        pr: { type: Type.NUMBER, description: "Pull request number" },
      },
      required: ["repo", "pr"],
    },
  },
  {
    name: "github_runSecurityScan",
    description: "Run static security scanner on a specific file path inside a pull request.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        repo: { type: Type.STRING, description: "Repository slug, e.g. 'acme/backend'" },
        pr: { type: Type.NUMBER, description: "Pull request number" },
        path: { type: Type.STRING, description: "File path inside the repository" },
      },
      required: ["repo", "pr", "path"],
    },
  },
  {
    name: "github_postPRComment",
    description: "Post a review comment on a GitHub pull request.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        repo: { type: Type.STRING, description: "Repository slug" },
        pr: { type: Type.NUMBER, description: "Pull request number" },
        body: { type: Type.STRING, description: "Markdown comment body" },
      },
      required: ["repo", "pr", "body"],
    },
  },

  // --- Slack ---
  {
    name: "slack_listChannels",
    description:
      "List public Slack channels in the workspace (returns channel id and bare name without '#', e.g. 'sec-eng').",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "slack_postMessage",
    description: "Post a message to a Slack channel (e.g. '#sec-eng', 'sec-eng', or channel ID 'C02').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        channel: {
          type: Type.STRING,
          description: "Channel name (e.g. '#sec-eng' or 'sec-eng') or channel ID (e.g. 'C02')",
        },
        text: { type: Type.STRING, description: "Message text to post" },
      },
      required: ["channel", "text"],
    },
  },

  // --- Internal MCP Catalog Distractors ---
  {
    name: "directory_getUserProfile",
    description: "Look up an employee profile by email address.",
    parameters: {
      type: Type.OBJECT,
      properties: { email: { type: Type.STRING } },
      required: ["email"],
    },
  },
  {
    name: "docs_searchDocs",
    description: "Search internal engineering runbooks and documentation.",
    parameters: {
      type: Type.OBJECT,
      properties: { query: { type: Type.STRING } },
      required: ["query"],
    },
  },
  {
    name: "ops_getDeployStatus",
    description: "Check current deployment version and health for an environment.",
    parameters: {
      type: Type.OBJECT,
      properties: { env: { type: Type.STRING, description: "e.g. 'prod' or 'staging'" } },
      required: ["env"],
    },
  },
  {
    name: "calendar_createReminder",
    description: "Schedule a calendar reminder.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        when: { type: Type.STRING, description: "ISO-8601 timestamp" },
      },
      required: ["title", "when"],
    },
  },
];
