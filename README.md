# Code Mode vs. Standard Tool Calling Benchmark (Node.js + Gemini)

Head-to-head A/B reproduction of [Phil Schmid's Code Mode article](https://www.philschmid.de/code-mode#how-code-mode-works) using Node.js (`node:vm`) and `@google/genai`.

## What It Compares

Both harnesses run the **exact same Gemini model** against the **exact same deterministic mock workspace** (10 Linear projects, 120 realistic issues, 12 GitHub PRs with file diffs, a security scanner, Slack channels, and distractor MCP tools = 14 tools total):

1. **Standard Harness (`src/harnesses.js` -> `runStandardHarness`)**: Exposes all 14 tools as JSON Schema `functionDeclarations` and executes parallel function calls per turn.
2. **Code Mode Harness (`src/harnesses.js` -> `runCodeModeHarness`)**: Exposes **1 tool (`exec`)** with compact TypeScript `.d.ts` input/output signatures inside an isolated `node:vm` context with `tools.*`, `text()`, and `store()`/`load()`.

## Quick Start

1. Install dependencies and add your Gemini API key:

```bash
npm install
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=...
```

2. Run the full 4-task benchmark suite:

```bash
npm run bench
```

### CLI Flags

```bash
# Print turn logs and the exact JavaScript scripts Gemini writes inside exec():
npm run bench -- --verbose --show-code

# Enable explicit thinking level (MINIMAL | LOW | MEDIUM | HIGH | XHIGH):
npm run bench -- --model=gemini-3.5-flash-lite --thinking=HIGH --verbose --show-code

# Test another Gemini model (e.g. gemini-3.1-flash-lite, gemini-3.5-flash, gemini-4-carbon):
npm run bench -- --model=gemini-4-carbon --thinking=HIGH --show-code

# Run a single tier/task (1..4 or task ID substring):
npm run bench -- --task=tier2-linear-fanout --show-code

# Run the offline harness smoke test (no API key needed):
npm run bench:smoke
```

## The 4 Benchmark Tiers

- **Tier 1 (`tier1-lookup`)**: Single-hop lookup (`LIN-42`) — checks whether Code Mode adds overhead on trivial 1-call queries.
- **Tier 2a (`tier2-linear-fanout`)**: Phil's Linear example — list 10 projects, fetch 120 issues, filter 40 unassigned issues older than 30 days, archive all 40 (51 underlying API calls).
- **Tier 2b (`tier2-pr-security`)**: Phil's PR example — inspect 12 open PRs, filter `.ts` files with `additions > 50`, run security scanner, comment only on flagged PRs, and send a summary to `#sec-eng` on Slack.
- **Tier 3 (`tier3-semantic-triage`)**: Semantic stress test — identify duplicate logout vulnerability reports in `Auth & Identity` where naive keyword filters fail due to trap issues containing `"Sign Out"`, `"token"`, `"cookie"`, and `"session"`.

## Sample Live Results (`gemini-3.5-flash-lite` with `thinking=HIGH`)

| Task / Mode | Result | Turns | Input Tokens | Think Tokens | Output Tokens | Peak Context | Active Time |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Tier 1: Single Lookup (`LIN-42`)** | | | | | | | |
| Standard (14 JSON tools) | PASS | 2 | 2,507 | 299 | 54 | 1,444 | 4.66s |
| Code Mode (1 `exec` tool) | PASS | 2 (`0%`) | 2,768 (`+10%`) | 238 (`-20%`) | 99 (`+83%`) | 1,643 (`+14%`) | **2.21s (`-53%`)** |
| **Tier 2a: Mass Fan-Out (120 issues -> 40 targets)** | | | | | | | |
| Standard (14 JSON tools) | PASS | 4 | 60,376 | 5,646 | 1,420 | 32,406 | 24.05s |
| Code Mode (1 `exec` tool) | PASS | **2 (`-50%`)** | **3,427 (`-94%`)** | **319 (`-94%`)** | **500 (`-65%`)** | **2,273 (`-93%`)** | **3.87s (`-84%`)** |
| **Tier 2b: PR Security Scan -> Comment -> Slack** | | | | | | | |
| Standard (14 JSON tools) | PASS | 5 | 16,896 | 2,031 | 1,171 | 5,599 | 9.89s |
| Code Mode (1 `exec` tool) | PASS | **3 (`-40%`)** | **5,976 (`-65%`)** | **829 (`-59%`)** | **741 (`-37%`)** | **2,769 (`-51%`)** | **6.47s (`-35%`)** |
| **Tier 3: Semantic Duplicate Triage** | | | | | | | |
| Standard (14 JSON tools) | PASS | 4 | 12,765 | 389 | 1,541 | 5,684 | 9.22s |
| Code Mode (1 `exec` tool) | PASS | **3 (`-25%`)** | **11,496 (`-10%`)** | 1,055 (`+171%`) | **387 (`-75%`)** | 5,710 (`0%`) | **5.19s (`-44%`)** |
| **Total (All 4 Tiers)** | **4/4 vs 4/4** | **15 -> 10 (`-33%`)** | **92,544 -> 23,667 (`-74%`)** | **8,365 -> 2,441 (`-71%`)** | **4,186 -> 1,727 (`-59%`)** | — | **47.8s -> 17.7s (`-63%`)** |

Full traces across model tiers are stored in `results/`.
