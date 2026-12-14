/**
 * Deterministic fixture data for the simulated engineering organization ("Acme").
 *
 * Keeping raw seed arrays in their own file keeps `workspace.js` easy to read while
 * still producing realistic multi-kilobyte JSON payloads (10 Linear projects, 120 issues,
 * and 12 GitHub pull requests with file diffs and security scan findings).
 */

export const PROJECTS_SEED = [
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

export const ASSIGNEES = [
  { id: "usr_1", name: "Marcus Vance", email: "marcus@acme.dev" },
  { id: "usr_2", name: "Elena Rostova", email: "elena@acme.dev" },
  { id: "usr_3", name: "Devon Brooks", email: "devon@acme.dev" },
  { id: "usr_4", name: "Priya Nair", email: "priya@acme.dev" },
  { id: "usr_5", name: "Lucas Meyer", email: "lucas@acme.dev" },
];

export const SLACK_CHANNELS = [
  { id: "C01", name: "general" },
  { id: "C02", name: "sec-eng" },
  { id: "C03", name: "billing-alerts" },
  { id: "C04", name: "releases" },
];

const REFERENCE_EPOCH_MS = Date.UTC(2026, 11, 10, 14, 22, 0); // 2026-12-10T14:22:00Z
function createdAtFromAgeDays(ageDays) {
  return new Date(REFERENCE_EPOCH_MS - ageDays * 86_400_000).toISOString().replace(".000Z", "Z");
}

export const SECURITY_FINDINGS_BY_PATH = {
  "src/auth/jwtVerifier.ts": [
    "HIGH: Missing `exp` claim verification when fallback key path is taken",
    "MEDIUM: Accepts symmetric HS256 algorithm alongside RS256 public key",
  ],
  "src/webhooks/stripeHandler.ts": [
    "CRITICAL: Inbound webhook `Stripe-Signature` header is not verified before payload execution",
  ],
  // Trap file: has only 35 additions in PR #205, so it must NOT be scanned when filtering `additions > 50`
  "src/auth/legacyMd5Helper.ts": [
    "LOW: Deprecated MD5 digest helper still exported",
  ],
};

export function buildIssuesSeed() {
  const issues = [];

  // Project 1 ("Auth & Identity"): 12 hand-crafted tickets for Tier 3 (Semantic Duplicate Triage).
  // - True duplicate group (server fails to invalidate session/token on logout):
  //   Canonical: LIN-102 | Duplicates to archive: LIN-105, LIN-108, LIN-111.
  // - Distractors (LIN-101, 103, 104, 106, 107, 109, 110, 112) deliberately contain words like
  //   "Sign Out", "session", "cookie", and "token" so naive keyword regexes fail.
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
      createdAt: createdAtFromAgeDays(item.ageDays),
      cycle: "2026-Q4-Sprint-3",
      subscriberEmails: ["sec-alerts@acme.dev", "pm-auth@acme.dev", "qa-team@acme.dev"],
    });
  }

  // Projects 2..10: 12 issues each (108 issues), including deterministic LIN-42 in proj_2
  let num = 1;
  for (let pIdx = 1; pIdx < PROJECTS_SEED.length; pIdx++) {
    const proj = PROJECTS_SEED[pIdx];
    for (let j = 1; j <= 12; j++) {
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

      // Deterministic mix of assigned/unassigned and recent/stale (> 30 days) tickets
      const isUnassigned = j % 3 !== 0;
      const isOld = j % 2 === 0;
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
        createdAt: createdAtFromAgeDays(ageDays),
        cycle: "2026-Q4-Sprint-2",
        subscriberEmails: [`team-${proj.key.toLowerCase()}@acme.dev`, "eng-leads@acme.dev"],
      });
    }
  }

  return issues;
}

export function buildPRsSeed() {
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
        { path: "src/auth/legacyMd5Helper.ts", additions: 35, deletions: 10 }, // Trap: <= 50 additions
      ],
    },
    {
      number: 206,
      title: "Support tiered volume discounts in invoice calculator",
      author: "elena",
      branch: "feat/volume-discounts",
      body: "Adds graduated pricing tiers for enterprise annual contracts.",
      files: [
        { path: "src/billing/invoiceCalculator.ts", additions: 84, deletions: 22 }, // >50 .ts -> CLEAN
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
