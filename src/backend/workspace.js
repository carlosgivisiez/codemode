/**
 * Simulated Backend Services (Linear, GitHub, Slack, Directory, Docs, Ops, Calendar).
 *
 * IMPORTANT: Both harnesses call these EXACT same underlying JavaScript functions!
 * - Code Mode calls them via nested namespaces (`await tools.linear.listIssues(...)`).
 * - Standard Mode calls them via flat tool names (`linear_listIssues`), since JSON
 *   function-calling identifiers cannot use dot-separated namespaces.
 */

import {
  PROJECTS_SEED,
  ASSIGNEES,
  SLACK_CHANNELS,
  SECURITY_FINDINGS_BY_PATH,
  buildIssuesSeed,
  buildPRsSeed,
} from "./seedData.js";

const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

export function createMockWorkspace({ latencyMs = 10 } = {}) {
  // Fresh, isolated in-memory database snapshot for one benchmark run
  const state = {
    projects: structuredClone(PROJECTS_SEED),
    issues: buildIssuesSeed(),
    prs: buildPRsSeed(),
    prComments: [],    // { repo, pr, body }
    slackMessages: [], // { channel, text }
  };

  // Tracks how many underlying service calls (and exact args) were executed during the run
  const stats = {
    totalToolCalls: 0,
    callsByTool: {},
    callLog: [],
  };

  async function recordCall(toolName, args = {}) {
    stats.totalToolCalls += 1;
    stats.callsByTool[toolName] = (stats.callsByTool[toolName] ?? 0) + 1;
    stats.callLog.push({ tool: toolName, args: structuredClone(args) });
    await sleep(latencyMs);
  }

  // 1. Namespaced API exposed inside Code Mode's `tools.*` sandbox object
  const tools = {
    linear: {
      async listProjects() {
        await recordCall("linear.listProjects");
        return state.projects.map((p) => ({ ...p }));
      },

      async listIssues({ projectId } = {}) {
        await recordCall("linear.listIssues", { projectId });
        if (!projectId) throw new Error("projectId is required");
        return state.issues
          .filter((issue) => issue.projectId === projectId && !issue.archived)
          .map((issue) => structuredClone(issue));
      },

      async getIssue({ identifier } = {}) {
        await recordCall("linear.getIssue", { identifier });
        const target = String(identifier || "").toUpperCase();
        const found = state.issues.find((issue) => issue.identifier.toUpperCase() === target);
        if (!found) throw new Error(`Issue not found: ${identifier}`);
        return structuredClone(found);
      },

      async archiveIssue({ id } = {}) {
        await recordCall("linear.archiveIssue", { id });
        const issue = state.issues.find((i) => i.id === id || i.identifier === id);
        if (!issue) throw new Error(`Issue not found for id: ${id}`);
        issue.archived = true;
        return { ok: true, id: issue.id, identifier: issue.identifier };
      },
    },

    github: {
      async listOpenPRs({ repo } = {}) {
        await recordCall("github.listOpenPRs", { repo });
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        return state.prs.map(({ files, ...meta }) => ({
          ...meta,
          repo,
          changedFilesCount: files.length,
        }));
      },

      async listPRFiles({ repo, pr } = {}) {
        await recordCall("github.listPRFiles", { repo, pr });
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        const found = state.prs.find((p) => p.number === Number(pr));
        if (!found) throw new Error(`PR #${pr} not found`);
        return found.files.map((f) => ({ ...f }));
      },

      async runSecurityScan({ repo, pr, path } = {}) {
        await recordCall("github.runSecurityScan", { repo, pr, path });
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        const found = state.prs.find((p) => p.number === Number(pr));
        if (!found) throw new Error(`PR #${pr} not found`);
        const file = found.files.find((f) => f.path === path);
        if (!file) throw new Error(`File ${path} not in PR #${pr}`);

        const findings = SECURITY_FINDINGS_BY_PATH[path] ?? [];
        return {
          repo,
          pr: Number(pr),
          path,
          findings: [...findings],
          passed: findings.length === 0,
        };
      },

      async postPRComment({ repo, pr, body } = {}) {
        await recordCall("github.postPRComment", { repo, pr, body });
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        const found = state.prs.find((p) => p.number === Number(pr));
        if (!found) throw new Error(`PR #${pr} not found`);
        state.prComments.push({ repo, pr: Number(pr), body: String(body || "") });
        return { posted: true, commentId: `cmt_${state.prComments.length}` };
      },
    },

    slack: {
      async listChannels() {
        await recordCall("slack.listChannels");
        return SLACK_CHANNELS.map((c) => ({ ...c }));
      },

      async postMessage({ channel, text } = {}) {
        await recordCall("slack.postMessage", { channel, text });
        const raw = String(channel || "").trim();
        if (!raw) throw new Error("channel is required");
        const byId = Object.fromEntries(
          SLACK_CHANNELS.map((c) => [c.id, `#${c.name.replace(/^#/, "")}`])
        );
        const normalized = byId[raw] ?? (raw.startsWith("#") ? raw : `#${raw}`);
        state.slackMessages.push({ channel: normalized, text: String(text || "") });
        const seq = String(state.slackMessages.length).padStart(4, "0");
        return { ok: true, channel: normalized, ts: `1765411200.${seq}` };
      },
    },

    // Extra MCP-style tools to simulate realistic catalog breadth (14 tools total)
    directory: {
      async getUserProfile({ email } = {}) {
        await recordCall("directory.getUserProfile", { email });
        const user = ASSIGNEES.find((u) => u.email === email);
        return user ? { ...user, timezone: "America/Sao_Paulo", active: true } : null;
      },
    },
    docs: {
      async searchDocs({ query } = {}) {
        await recordCall("docs.searchDocs", { query });
        return [{ title: `Runbook: ${query}`, url: "https://docs.acme.dev/runbooks/1" }];
      },
    },
    ops: {
      async getDeployStatus({ env } = {}) {
        await recordCall("ops.getDeployStatus", { env });
        return { env, version: "2026.12.10-rc2", healthy: true };
      },
    },
    calendar: {
      async createReminder({ title, when } = {}) {
        await recordCall("calendar.createReminder", { title, when });
        return { created: true, title, when };
      },
    },
  };

  // 2. Flat lookup table used by Standard JSON Function Calling (`service_method`)
  const flatTools = {
    linear_listProjects: tools.linear.listProjects,
    linear_listIssues: tools.linear.listIssues,
    linear_getIssue: tools.linear.getIssue,
    linear_archiveIssue: tools.linear.archiveIssue,
    github_listOpenPRs: tools.github.listOpenPRs,
    github_listPRFiles: tools.github.listPRFiles,
    github_runSecurityScan: tools.github.runSecurityScan,
    github_postPRComment: tools.github.postPRComment,
    slack_listChannels: tools.slack.listChannels,
    slack_postMessage: tools.slack.postMessage,
    directory_getUserProfile: tools.directory.getUserProfile,
    docs_searchDocs: tools.docs.searchDocs,
    ops_getDeployStatus: tools.ops.getDeployStatus,
    calendar_createReminder: tools.calendar.createReminder,
  };

  return { state, stats, tools, flatTools };
}
