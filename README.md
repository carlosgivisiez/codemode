# Code Mode vs. Standard Tool Calling Benchmark (Node.js + Gemini)

Head-to-head A/B reproduction of [Phil Schmid's Code Mode article](https://www.philschmid.de/code-mode#how-code-mode-works) using Node.js (`node:vm`) and `@google/genai`.

## Codebase Layout & Reading Guide

The source tree is split into small, single-purpose modules so you can study the exact architectural difference between **Standard Tool Calling** and **Code Mode** in three steps:

```text
src/
├── schemas/                    # STEP 1: Compare what the LLM receives upfront
│   ├── standardSchemas.js      # 14 verbose JSON Schema tool declarations (input-only)
│   └── codeModeTypes.js        # 1 `exec` tool + compact TypeScript `.d.ts` (input + return types)
│
├── harnesses/                  # STEP 2: Compare the two agent control loops side by side
│   ├── standardHarness.js      # Harness A: Multi-turn parallel JSON function-calling loop
│   ├── codeModeHarness.js      # Harness B: Single-tool `exec(code)` agentic loop
│   ├── sandbox.js              # Isolated `node:vm` runtime (`tools.*`, `text()`, `store`/`load`)
│   └── llmClient.js            # Shared Gemini API caller, token metrics & Free-Tier RPM backoff
│
├── backend/                    # STEP 3: The shared world both harnesses operate on
│   ├── workspace.js            # Fresh in-memory workspace + the 14 underlying service functions
│   └── seedData.js             # Deterministic fixtures (10 Linear projects, 120 issues, 12 PRs)
│
├── benchmark/                  # Evaluation & CLI presentation
│   ├── tasks.js                # The 4 workload tiers + ground-truth database state evaluators
│   ├── reporter.js             # Terminal delta scoreboard formatter & JSON report writer
│   └── smokeClient.js          # Offline mock LLM client for `npm run bench:smoke`
│
└── index.js                    # Clean CLI entrypoint running both harnesses per task
```

### Recommended Reading Order
1. **`src/schemas/standardSchemas.js` vs. `src/schemas/codeModeTypes.js`** — See how 14 input-only JSON Schemas collapse into one `exec` tool with `.d.ts` return types (`Promise<...>`), giving the model upfront knowledge to chain dependent calls in one turn.
2. **`src/harnesses/standardHarness.js` vs. `src/harnesses/codeModeHarness.js`** — Both files follow the exact same 4-step loop (`Step 1` -> `Step 4`). Notice Step 4: Standard Mode appends every raw API JSON payload into `contents`, whereas Code Mode (`sandbox.js`) keeps payloads inside VM memory and returns *only* explicit `text()` summaries.
3. **`src/benchmark/tasks.js` & `src/backend/workspace.js`** — Inspect the 4 tasks, their deliberate edge-case traps, and how both harnesses invoke the exact same underlying backend functions.

---

## Quick Start

1. Install dependencies and configure your Gemini API key:

```bash
npm install
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=...
```

2. Run the full 4-tier benchmark suite:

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

---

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
