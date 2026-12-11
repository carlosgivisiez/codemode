import { Type } from "@google/genai";

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const PROJECTS_SEED = [
  { id: "proj_1", key: "AUTH", name: "Auth & Identity", lead: "Marcus Vance", team: "Security" },
  { id: "proj_2", key: "BILL", name: "Billing Engine", lead: "Elena Rostova", team: "Monetization" },
  { id: "proj_3", key: "CORE", name: "Core API Gateway", lead: "Devon Brooks", team: "Platform" },
  { id: "proj_4", key: "DATA", name: "Analytics Pipeline", lead: "Priya Nair", team: "Data" },
  { id: "proj_5", key: "WEB", name: "Web Dashboard", lead: "Lucas Meyer", team: "Frontend" },
  { id: "proj_6", key: "MOB", name: "Mobile App", lead: "Sofia Chen", team: "Mobile" },
  { id: "proj_7", key: "NOTIF", name: "Notification Service", lead: "Noah Kim", team: "Growth" },
  { id: "proj_8", key: "SRCH", name: "Search & Indexing", lead: "Amira Patel", team: "Platform" },
  { id: "proj_9", key: "INFRA", name: "Cloud Infrastructure", lead: "Mateo Silva", team: "SRE" },
  { id: "proj_10", key: "AI", name: "Agent Runtime", lead: "Hannah Park", team: "AI" },
];

const ASSIGNEES = [
  { id: "usr_1", name: "Marcus Vance", email: "marcus@acme.dev" },
  { id: "usr_2", name: "Elena Rostova", email: "elena@acme.dev" },
  { id: "usr_3", name: "Devon Brooks", email: "devon@acme.dev" },
  { id: "usr_4", name: "Priya Nair", email: "priya@acme.dev" },
  { id: "usr_5", name: "Lucas Meyer", email: "lucas@acme.dev" },
];

function buildIssuesSeed() {
  const issues = [];

  // Project 1 (Auth & Identity): 12 carefully crafted issues for Tier 3 semantic duplicate triage
  // Canonical issue: LIN-102; Duplicates: LIN-105, LIN-108, LIN-111 (all describe server failing to invalidate credentials on logout)
  const proj1Issues = [
    {
      id: "iss_101",
      identifier: "LIN-101",
      projectId: "proj_1",
      title: "Add 'Remember this device for 30 days' checkbox on login screen",
      description:
        "Product request from enterprise customers: allow users signing in via email+OTP to trust their browser for 30 days before re-prompting MFA.",
      priority: "medium",
      ageDays: 14,
      assignee: ASSIGNEES[0],
      labels: ["feature", "ux", "login"],
    },
    {
      id: "iss_102",
      identifier: "LIN-102",
      projectId: "proj_1",
      title: "Session cookie remains valid on backend after user clicks Sign Out",
      description:
        "When a user signs out from the web dashboard, the browser clears local storage, but replaying the previous session cookie against /api/v1/me still returns 200 OK instead of 401 Unauthorized.",
      priority: "urgent",
      ageDays: 19,
      assignee: ASSIGNEES[0],
      labels: ["security", "bug"],
    },
    {
      id: "iss_103",
      identifier: "LIN-103",
      projectId: "proj_1",
      title: "Redirect user to marketing homepage instead of /404 after Sign Out",
      description:
        "After completing sign-out on staging, the frontend router navigates to /goodbye which does not exist anymore. Should redirect cleanly to /login.",
      priority: "low",
      ageDays: 45,
      assignee: null,
      labels: ["frontend", "routing"],
    },
    {
      id: "iss_104",
      identifier: "LIN-104",
      projectId: "proj_1",
      title: "Export OAuth token refresh latency histograms to Prometheus",
      description:
        "SRE needs p95 and p99 latency buckets on the /oauth/token endpoint so we can alert on upstream IdP degradation.",
      priority: "medium",
      ageDays: 52,
      assignee: null,
      labels: ["observability", "metrics"],
    },
    {
      id: "iss_105",
      identifier: "LIN-105",
      projectId: "proj_1",
      title: "Revoked web login still permits API requests using old bearer credential",
      description:
        "Captured an Authorization bearer header prior to logging out of the app. After finishing the logout flow, curl calls using that exact credential continue to succeed against protected endpoints.",
      priority: "urgent",
      ageDays: 12,
      assignee: ASSIGNEES[2],
      labels: ["security", "api"],
    },
    {
      id: "iss_106",
      identifier: "LIN-106",
      projectId: "proj_1",
      title: "Session timeout warning modal is clipped on iOS Safari",
      description:
        "When the idle timer hits 29 minutes on iPhone screens, the 'Extend Session' button sits below the mobile viewport fold.",
      priority: "low",
      ageDays: 38,
      assignee: null,
      labels: ["mobile-web", "css"],
    },
    {
      id: "iss_107",
      identifier: "LIN-107",
      projectId: "proj_1",
      title: "Cookie consent banner overlaps SSO login button on 13-inch laptops",
      description:
        "EU visitors cannot click 'Continue with Google' without dismissing or scrolling past the GDPR cookie footer.",
      priority: "medium",
      ageDays: 9,
      assignee: null,
      labels: ["ui", "compliance"],
    },
    {
      id: "iss_108",
      identifier: "LIN-108",
      projectId: "proj_1",
      title: "Ending browser session fails to purge server-side active auth state",
      description:
        "Signing out only deletes client-side cookies; the Redis session store never marks the credential revoked, leaving logged-out tokens usable until natural TTL expiry.",
      priority: "high",
      ageDays: 8,
      assignee: ASSIGNEES[0],
      labels: ["backend", "redis", "security"],
    },
    {
      id: "iss_109",
      identifier: "LIN-109",
      projectId: "proj_1",
      title: "Support hardware WebAuthn passkeys for organization admins",
      description:
        "Allow enterprise workspace owners to enforce FIDO2/WebAuthn hardware keys for administrative actions.",
      priority: "medium",
      ageDays: 61,
      assignee: ASSIGNEES[3],
      labels: ["feature", "enterprise"],
    },
    {
      id: "iss_110",
      identifier: "LIN-110",
      projectId: "proj_1",
      title: "Rate-limit failed password reset token verification attempts per IP",
      description:
        "Add a sliding-window limiter (5 attempts / 15m) on /auth/reset-password to block brute-force token guessing.",
      priority: "high",
      ageDays: 22,
      assignee: null,
      labels: ["security", "rate-limit"],
    },
    {
      id: "iss_111",
      identifier: "LIN-111",
      projectId: "proj_1",
      title: "Post-signout credential replay: tokens continue working for 24h",
      description:
        "External penetration test report #19: user credentials are not invalidated on the server upon sign-out, allowing session replay for up to 24 hours after logout.",
      priority: "urgent",
      ageDays: 5,
      assignee: ASSIGNEES[0],
      labels: ["pentest", "security"],
    },
    {
      id: "iss_112",
      identifier: "LIN-112",
      projectId: "proj_1",
      title: "Audit log missing event_timestamp field on SAML SSO login callbacks",
      description:
        "SIEM ingestion pipeline drops SAML login events because event_timestamp serializes as undefined instead of ISO-8601.",
      priority: "medium",
      ageDays: 41,
      assignee: null,
      labels: ["audit", "saml"],
    },
  ];

  for (const item of proj1Issues) {
    issues.push({
      ...item,
      archived: false,
      createdAt: `2026-10-${String((item.ageDays % 28) + 1).padStart(2, "0")}T10:15:00Z`,
      cycle: "2026-Q4-Sprint-3",
      subscriberEmails: ["sec-alerts@acme.dev", "pm-auth@acme.dev", "qa-team@acme.dev"],
    });
  }

  // Projects 2..10: 12 issues each (108 issues), including deterministic LIN-42 in proj_2
  let num = 1;
  for (let pIdx = 1; pIdx < PROJECTS_SEED.length; pIdx++) {
    const proj = PROJECTS_SEED[pIdx];
    for (let j = 1; j <= 12; j++) {
      // Reserve LIN-42 specifically inside proj_2 for Tier 1 single-hop test
      const identifier = pIdx === 1 && j === 6 ? "LIN-42" : `LIN-${200 + num}`;
      const id = pIdx === 1 && j === 6 ? "iss_42" : `iss_${200 + num}`;
      num++;

      if (identifier === "LIN-42") {
        issues.push({
          id,
          identifier: "LIN-42",
          projectId: proj.id,
          title: "Idempotency key collision during multi-currency Stripe webhook retries",
          description:
            "When Stripe retries invoice.payment_succeeded concurrently with currency conversion updates, duplicate ledger rows can be inserted if lock acquisition times out.",
          priority: "urgent",
          ageDays: 11,
          assignee: ASSIGNEES[1], // Elena Rostova (elena@acme.dev)
          labels: ["billing", "payments", "reliability"],
          archived: false,
          createdAt: "2026-11-29T14:22:00Z",
          cycle: "2026-Q4-Sprint-4",
          subscriberEmails: ["finance-eng@acme.dev", "elena@acme.dev"],
        });
        continue;
      }

      // Deterministic mix of:
      // 1) unassigned & ageDays > 30 (SHOULD archive in Tier 2a)
      // 2) unassigned & ageDays <= 30 (must NOT archive)
      // 3) assigned & ageDays > 30 (must NOT archive)
      // 4) assigned & ageDays <= 30 (must NOT archive)
      const isUnassigned = j % 3 !== 0; // 8 unassigned per project
      const isOld = j % 2 === 0; // 6 old per project -> overlap (j in {2,4,8,10}) = 4 per project (3 in proj_2 since j=6 is LIN-42)
      const ageDays = isOld ? 31 + ((pIdx * 7 + j * 3) % 60) : 4 + ((pIdx * 5 + j * 2) % 24);
      const assignee = isUnassigned ? null : ASSIGNEES[(pIdx + j) % ASSIGNEES.length];
      const priorities = ["low", "medium", "high", "urgent"];

      issues.push({
        id,
        identifier,
        projectId: proj.id,
        title: `[${proj.key}] Optimize ${proj.name.toLowerCase()} worker batching step #${j}`,
        description:
          `Detailed engineering ticket for ${proj.name}: investigate memory allocation spikes during peak traffic window, capture flamegraphs from staging pods, and verify backwards compatibility with v2 clients before rollout.`,
        priority: priorities[(pIdx + j) % priorities.length],
        ageDays,
        assignee,
        labels: [proj.key.toLowerCase(), isOld ? "backlog" : "active", "engineering"],
        archived: false,
        createdAt: "2026-09-18T09:00:00Z",
        cycle: "2026-Q4-Sprint-2",
        subscriberEmails: [`team-${proj.key.toLowerCase()}@acme.dev`, "eng-leads@acme.dev"],
      });
    }
  }

  return issues;
}

function buildPRsSeed() {
  return [
    {
      number: 201,
      title: "Bump eslint and prettier configs across monorepo",
      author: "lucas",
      branch: "chore/lint-bump",
      body: "Routine devDependency maintenance; no runtime code modified.",
      files: [
        { path: "package.json", additions: 28, deletions: 24 },
        { path: "eslint.config.mjs", additions: 65, deletions: 40 }, // .mjs, NOT .ts
      ],
    },
    {
      number: 202,
      title: "Add healthcheck readiness probe endpoint",
      author: "mateo",
      branch: "feat/k8s-readiness",
      body: "Exposes /healthz/ready with database ping check.",
      files: [
        { path: "src/server/health.ts", additions: 42, deletions: 5 }, // <= 50 additions
        { path: "k8s/deployment.yaml", additions: 19, deletions: 2 },
      ],
    },
    {
      number: 203,
      title: "Refactor JWT refresh token verification middleware",
      author: "marcus",
      branch: "feat/jwt-refresh",
      body: "Rewrites bearer verification and adds fallback signing key support for legacy mobile clients.",
      files: [
        { path: "src/auth/jwtVerifier.ts", additions: 118, deletions: 44 }, // >50 .ts -> HAS FINDINGS
        { path: "src/auth/types.ts", additions: 19, deletions: 4 },
        { path: "docs/auth-migration.md", additions: 92, deletions: 10 }, // .md, NOT .ts
      ],
    },
    {
      number: 204,
      title: "Update customer onboarding email templates",
      author: "noah",
      branch: "feat/welcome-emails",
      body: "Refreshes HTML email copy and localization strings.",
      files: [
        { path: "src/notifications/templates/welcome.html", additions: 140, deletions: 88 },
        { path: "src/notifications/sendWelcome.ts", additions: 31, deletions: 12 },
      ],
    },
    {
      number: 205,
      title: "Minor cleanup in legacy auth helper comments",
      author: "devon",
      branch: "chore/legacy-auth-cleanup",
      body: "Small typing cleanup in legacy auth file.",
      files: [
        // Trap: <= 50 additions! Would return a finding if scanned, testing strict > 50 filter.
        { path: "src/auth/legacyMd5Helper.ts", additions: 35, deletions: 10 },
      ],
    },
    {
      number: 206,
      title: "Support tiered volume discounts in invoice calculator",
      author: "elena",
      branch: "feat/volume-discounts",
      body: "Adds graduated pricing tiers for enterprise annual contracts.",
      files: [
        { path: "src/billing/invoiceCalculator.ts", additions: 84, deletions: 22 }, // >50 .ts -> CLEAN (0 findings)
        { path: "src/billing/invoiceCalculator.test.ts", additions: 110, deletions: 0 }, // >50 .ts -> CLEAN
      ],
    },
    {
      number: 207,
      title: "Add Redis connection pool metrics",
      author: "priya",
      branch: "feat/redis-metrics",
      body: "Tracks idle and active connections per shard.",
      files: [{ path: "src/infra/redisPool.ts", additions: 48, deletions: 9 }],
    },
    {
      number: 208,
      title: "Fix pagination cursor encoding on search endpoint",
      author: "amira",
      branch: "fix/search-cursor",
      body: "Handles UTF-8 characters safely in base64url cursors.",
      files: [{ path: "src/search/cursor.ts", additions: 27, deletions: 19 }],
    },
    {
      number: 209,
      title: "Handle inbound Stripe & partner billing webhooks",
      author: "devon",
      branch: "feat/partner-webhooks",
      body: "Processes external billing webhook payloads and dispatches fulfillment jobs.",
      files: [
        { path: "src/webhooks/stripeHandler.ts", additions: 95, deletions: 14 }, // >50 .ts -> HAS FINDINGS
        { path: "src/webhooks/types.ts", additions: 22, deletions: 0 },
      ],
    },
    {
      number: 210,
      title: "Migrate analytics export SQL queries",
      author: "priya",
      branch: "chore/analytics-sql",
      body: "Updates ClickHouse materialized view definitions.",
      files: [{ path: "sql/views/daily_active_orgs.sql", additions: 130, deletions: 65 }],
    },
    {
      number: 211,
      title: "Timezone-aware date range utilities for reporting",
      author: "lucas",
      branch: "feat/tz-date-utils",
      body: "Adds IANA timezone boundary helpers for monthly billing cutoffs.",
      files: [{ path: "src/utils/dateFormatter.ts", additions: 64, deletions: 18 }], // >50 .ts -> CLEAN
    },
    {
      number: 212,
      title: "Document local Docker Compose development setup",
      author: "mateo",
      branch: "docs/local-docker",
      body: "Adds troubleshooting steps for Apple Silicon.",
      files: [{ path: "README.md", additions: 88, deletions: 12 }],
    },
  ];
}

const SECURITY_FINDINGS_BY_PATH = {
  "src/auth/jwtVerifier.ts": [
    "HIGH: Missing `exp` claim verification when fallback key path is taken",
    "MEDIUM: Accepts symmetric HS256 algorithm alongside RS256 public key",
  ],
  "src/webhooks/stripeHandler.ts": [
    "CRITICAL: Inbound webhook `Stripe-Signature` header is not verified before payload execution",
  ],
  // Trap file (only 35 additions in PR #205 - must NOT be scanned when filtering additions > 50)
  "src/auth/legacyMd5Helper.ts": [
    "LOW: Deprecated MD5 digest helper still exported",
  ],
};

export function createMockEnvironment({ latencyMs = 10 } = {}) {
  const state = {
    projects: structuredClone(PROJECTS_SEED),
    issues: buildIssuesSeed(),
    prs: buildPRsSeed(),
    prComments: [], // { repo, pr, body }
    slackMessages: [], // { channel, text }
  };

  const stats = {
    totalToolCalls: 0,
    callsByTool: {},
  };

  const record = async (name) => {
    stats.totalToolCalls += 1;
    stats.callsByTool[name] = (stats.callsByTool[name] ?? 0) + 1;
    await sleep(latencyMs);
  };

  const tools = {
    linear: {
      listProjects: async () => {
        await record("linear.listProjects");
        return state.projects.map((p) => ({ ...p }));
      },
      listIssues: async ({ projectId } = {}) => {
        await record("linear.listIssues");
        if (!projectId) throw new Error("projectId is required");
        return state.issues
          .filter((i) => i.projectId === projectId && !i.archived)
          .map((i) => structuredClone(i));
      },
      getIssue: async ({ identifier } = {}) => {
        await record("linear.getIssue");
        const found = state.issues.find(
          (i) => i.identifier.toUpperCase() === String(identifier || "").toUpperCase()
        );
        if (!found) throw new Error(`Issue not found: ${identifier}`);
        return structuredClone(found);
      },
      archiveIssue: async ({ id } = {}) => {
        await record("linear.archiveIssue");
        const issue = state.issues.find((i) => i.id === id || i.identifier === id);
        if (!issue) throw new Error(`Issue not found for id: ${id}`);
        issue.archived = true;
        return { ok: true, id: issue.id, identifier: issue.identifier };
      },
    },
    github: {
      listOpenPRs: async ({ repo } = {}) => {
        await record("github.listOpenPRs");
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        return state.prs.map(({ files, ...meta }) => ({
          ...meta,
          repo,
          changedFilesCount: files.length,
        }));
      },
      listPRFiles: async ({ repo, pr } = {}) => {
        await record("github.listPRFiles");
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        const found = state.prs.find((p) => p.number === Number(pr));
        if (!found) throw new Error(`PR #${pr} not found`);
        return found.files.map((f) => ({ ...f }));
      },
      runSecurityScan: async ({ repo, pr, path } = {}) => {
        await record("github.runSecurityScan");
        if (repo !== "acme/backend") throw new Error(`Unknown repo: ${repo}`);
        const found = state.prs.find((p) => p.number === Number(pr));
        if (!found) throw new Error(`PR #${pr} not found`);
        const file = found.files.find((f) => f.path === path);
        if (!file) throw new Error(`File ${path} not in PR #${pr}`);
        const findings = SECURITY_FINDINGS_BY_PATH[path] ?? [];
        return { repo, pr: Number(pr), path, findings: [...findings], passed: findings.length === 0 };
      },
      postPRComment: async ({ repo, pr, body } = {}) => {
        await record("github.postPRComment");
        const entry = { repo, pr: Number(pr), body: String(body || "") };
        state.prComments.push(entry);
        return { posted: true, commentId: `cmt_${state.prComments.length}` };
      },
    },
    slack: {
      listChannels: async () => {
        await record("slack.listChannels");
        return [
          { id: "C01", name: "#general" },
          { id: "C02", name: "#sec-eng" },
          { id: "C03", name: "#billing-alerts" },
          { id: "C04", name: "#releases" },
        ];
      },
      postMessage: async ({ channel, text } = {}) => {
        await record("slack.postMessage");
        const channelMap = {
          C01: "#general",
          C02: "#sec-eng",
          C03: "#billing-alerts",
          C04: "#releases",
        };
        const raw = String(channel || "").trim();
        const normalized = channelMap[raw] ?? (raw.startsWith("#") ? raw : `#${raw}`);
        state.slackMessages.push({ channel: normalized, text: String(text || "") });
        return { ok: true, channel: normalized, ts: `${Date.now()}.0001` };
      },
    },
    // Realistic extra MCP catalog tools (directory, docs, ops, calendar)
    directory: {
      getUserProfile: async ({ email } = {}) => {
        await record("directory.getUserProfile");
        const user = ASSIGNEES.find((u) => u.email === email);
        return user ? { ...user, timezone: "America/Sao_Paulo", active: true } : null;
      },
    },
    docs: {
      searchDocs: async ({ query } = {}) => {
        await record("docs.searchDocs");
        return [{ title: `Runbook: ${query}`, url: "https://docs.acme.dev/runbooks/1" }];
      },
    },
    ops: {
      getDeployStatus: async ({ env } = {}) => {
        await record("ops.getDeployStatus");
        return { env, version: "2026.12.10-rc2", healthy: true };
      },
    },
    calendar: {
      createReminder: async ({ title, when } = {}) => {
        await record("calendar.createReminder");
        return { created: true, title, when };
      },
    },
  };

  // Flat mapping for Standard JSON Function Calling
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

// 14 JSON Schema tool declarations for Standard Tool Calling
export const STANDARD_FUNCTION_DECLARATIONS = [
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
  {
    name: "slack_listChannels",
    description: "List public Slack channels in the workspace.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "slack_postMessage",
    description: "Post a message to a Slack channel (e.g. '#sec-eng').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        channel: { type: Type.STRING, description: "Channel name such as '#sec-eng'" },
        text: { type: Type.STRING, description: "Message text to post" },
      },
      required: ["channel", "text"],
    },
  },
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

// Compact TypeScript declarations (.d.ts) with input AND output types for Code Mode's single `exec` tool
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
/** Persist arbitrary state across turns in host memory without paying token costs. */
declare function store(key: string, value: unknown): void;
declare function load<T = unknown>(key: string): T | undefined;
`.trim();
