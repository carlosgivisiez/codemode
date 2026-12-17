# Code Mode vs. Standard Tool Calling Benchmark (Node.js + Gemini)

Head-to-head A/B reproduction of [Phil Schmid's Code Mode article](https://www.philschmid.de/code-mode#how-code-mode-works) (*"Why Agents Are Soon Only Going to Have 1 Tool"*) using Node.js (`node:vm`) and `@google/genai`.

## Codebase Layout & Reading Guide

The source tree is split into small, single-purpose modules so you can study the exact architectural difference between **Standard Tool Calling** and **Code Mode**:

```text
├── src/
│   ├── schemas/                    # STEP 1: Compare what the LLM receives upfront
│   │   ├── standardSchemas.js      # 14 JSON Schema tool declarations (input-only)
│   │   └── codeModeTypes.js        # 1 `exec` tool + TypeScript `.d.ts` (input + return types)
│   │
│   ├── harnesses/                  # STEP 2: Compare the two agent control loops side by side
│   │   ├── standardHarness.js      # Harness A: Multi-turn parallel JSON function-calling loop
│   │   ├── codeModeHarness.js      # Harness B: Single-tool `exec(code)` agentic loop
│   │   ├── sandbox.js              # Fenced `node:vm` runtime (`tools.*`, strict `text()`, `store`/`load`)
│   │   └── llmClient.js            # Shared Gemini API caller, cached/effective token metrics & RPM backoff
│   │
│   ├── backend/                    # STEP 3: The shared world both harnesses operate on
│   │   ├── workspace.js            # Isolated in-memory workspace + the 14 underlying service functions
│   │   └── seedData.js             # Deterministic fixtures (10 Linear projects, 120 issues, 12 PRs)
│   │
│   ├── benchmark/                  # Evaluation & CLI presentation
│   │   ├── tasks.js                # 4 workload tiers + ground-truth state & call-log evaluators
│   │   ├── reporter.js             # Terminal delta scoreboard formatter & JSON report writer
│   │   └── smokeClient.js          # Deterministic offline mock client for `npm run bench:smoke`
│   │
│   └── index.js                    # CLI entrypoint (alternating harness order, multi-trial runner)
│
└── test/                           # Zero-dependency `node:test` unit & integration suite (`npm test`)
    ├── backend.test.js             # Fixture determinism, monotonic timestamps & tool validation
    ├── sandbox.test.js             # Strict `text()` gate, `store`/`load`, CPU & async timeout fencing
    ├── evaluators.test.js          # Positive & negative tests for all 4 ground-truth evaluators
    └── harnesses.test.js           # Retry backoff, cache accounting, error self-healing & CLI runs
```

### Recommended Reading Order
1. **`src/schemas/standardSchemas.js` vs. `src/schemas/codeModeTypes.js`** — Compare 14 input-only JSON Schemas against a single `exec` tool with `.d.ts` return types (`Promise<...>`), which gives the model upfront output shapes so it can chain dependent calls in one script.
2. **`src/harnesses/standardHarness.js` vs. `src/harnesses/codeModeHarness.js`** — Both files follow the exact same 4-step loop (`Step 1` -> `Step 4`). In Step 4, Standard Mode appends every raw API JSON payload into `contents`, whereas Code Mode (`sandbox.js`) keeps payloads inside VM memory and returns *only* explicit `text()` output.
3. **`src/benchmark/tasks.js` & `src/backend/workspace.js`** — Inspect the 4 workload tiers, their keyword and line-count traps, and how both harnesses call the exact same underlying service functions.

---

## Quick Start

Requires **Node.js >= 22.9** (`npm run bench` uses `--env-file-if-exists`). With nvm: `nvm install && nvm use` (reads `.nvmrc`).

1. Install dependencies and configure your Gemini API key:

```bash
npm install
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=...
```

2. Run the unit & offline smoke tests (no API key required):

```bash
npm test
npm run bench:smoke
```

3. Run the live 4-tier benchmark suite:

```bash
npm run bench
```

Each live run writes a timestamped trace to `results/<model>[-thinking][-latN][-task-X]-<UTC timestamp>.json` (earlier traces are never overwritten) and, for full 4-tier runs, also refreshes `results/latest.json`.

### CLI Flags

```bash
# Print turn logs and the exact JavaScript scripts Gemini writes inside exec():
npm run bench -- --verbose --show-code

# Enable explicit thinking level (MINIMAL | LOW | MEDIUM | HIGH | XHIGH):
npm run bench -- --model=gemini-3.5-flash-lite --thinking=HIGH --verbose --show-code

# Test another Gemini model (e.g. gemini-3.1-flash-lite, gemini-3.5-flash):
npm run bench -- --model=gemini-3.1-flash-lite --show-code

# Simulate realistic SaaS HTTP latency per tool call (default: 10ms) and multiple alternating trials:
npm run bench -- --latency=250 --runs=3 --order=alternate

# Run a single tier/task (1..4 or task ID substring) and fail non-zero on any FAIL:
npm run bench -- --task=tier2-linear-fanout --strict --show-code
```

---

## Live Benchmark Results

### 1. Per-Tier Breakdown (`gemini-3.5-flash-lite` with `thinking=HIGH`)

| Task / Mode | Pass | Turns | API Calls | Input Tok | Cached | Eff. In\* | Think Tok | Out Tok | Peak Ctx | Active Time |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Tier 1: Single Lookup (`LIN-42`)** | | | | | | | | | | |
| Standard (14 JSON tools) | PASS | 2 | 1 | 2,622 | 0 | 2,622 | 263 | 67 | 1,506 | 12.50s |
| Code Mode (1 `exec` tool) | PASS | 2 (`0%`) | 1 (`0%`) | 2,770 (`+6%`) | 0 | 2,770 (`+6%`) | 132 (`-50%`) | 94 (`+40%`) | 1,590 (`+6%`) | **6.04s (`-52%`)** |
| **Tier 2a: Mass Fan-Out (120 issues -> 40 targets)** | | | | | | | | | | |
| Standard (14 JSON tools) | FAIL† | 4 | 52 | 60,382 | 24,190 | 42,240 | 7,145 | 1,809 | 32,266 | 29.28s |
| Code Mode (1 `exec` tool) | **PASS** | **2 (`-50%`)** | **51 (`-2%`)** | **2,947 (`-95%`)** | 0 | **2,947 (`-93%`)** | **316 (`-96%`)** | **351 (`-81%`)** | **1,738 (`-95%`)** | **16.05s (`-45%`)** |
| **Tier 2b: PR Security Scan -> Comment -> Slack** | | | | | | | | | | |
| Standard (14 JSON tools) | PASS | 5 | 21 | 17,220 | 1,956 | 15,753 | 2,143 | 1,149 | 5,725 | 13.33s |
| Code Mode (1 `exec` tool) | **PASS** | **2 (`-60%`)** | 21 (`0%`) | **3,502 (`-80%`)** | 0 | **3,502 (`-78%`)** | **606 (`-72%`)** | **626 (`-46%`)** | **2,261 (`-61%`)** | **11.20s (`-16%`)** |
| **Tier 3: Semantic Duplicate Triage** | | | | | | | | | | |
| Standard (14 JSON tools) | PASS | 4 | 5 | 12,904 | 2,001 | 11,403 | 1,953 | 237 | 5,902 | 17.04s |
| Code Mode (1 `exec` tool) | **PASS** | **3 (`-25%`)** | 6 (`+20%`) | **8,358 (`-35%`)** | 0 | **8,358 (`-27%`)** | **902 (`-54%`)** | 534 (`+125%`) | **4,037 (`-32%`)** | **16.83s (`-1%`)** |
| **Total (All 4 Tiers)** | **3/4 vs 4/4** | **15 -> 9 (`-40%`)** | **79 -> 79 (`0%`)** | **93,128 -> 17,577 (`-81%`)** | **28,147 -> 0** | **72,018 -> 17,577 (`-76%`)** | **11,504 -> 1,956 (`-83%`)** | **3,262 -> 1,605 (`-51%`)** | — | **72.1s -> 50.1s (`-31%`)** |

*\*`Eff. In` = uncached input tokens + `0.25 * cached` input tokens (accounting for Gemini's 75% implicit context-cache discount).*  
*†Standard Mode archived 41 issues instead of 40 (1 false positive across ~32k tokens of raw JSON).*

### 2. Multi-Model Summary Across Committed Traces (`results/`)

| Model Configuration | Standard Pass | Code Mode Pass | Raw Input Tok (`Std -> CM`) | Eff. Input Tok\* (`Std -> CM`) | Turns (`Std -> CM`) | Key Failure Modes Observed |
| :--- | :---: | :---: | ---: | ---: | :---: | :--- |
| `gemini-3.5-flash-lite` (`thinking=HIGH`) | 3/4 | **4/4** | `93,128 -> 17,577` (**`-81%`**) | `72,018 -> 17,577` (**`-76%`**) | `15 -> 9` (`-40%`) | **Standard** failed Tier 2a (41/40 archived: 1 attention false positive). |
| `gemini-3.5-flash-lite` (default) | 2/4 | **4/4** | `82,080 -> 20,658` (**`-75%`**) | `62,877 -> 20,658` (**`-67%`**) | `15 -> 10` (`-33%`) | **Standard** failed Tier 2a (47/40 archived) & Tier 2b (scanned `eslint.config.mjs` & `README.md`, missed `PR #211`). |
| `gemini-3.1-flash-lite` (default) | 3/4 | 3/4 | `85,198 -> 11,044` (**`-87%`**) | `67,097 -> 11,044` (**`-84%`**) | `16 -> 8` (`-50%`) | **Standard** failed Tier 2a (39/40 archived); **Code Mode** failed Tier 3 (wrote a 1-turn keyword filter that hit traps `LIN-103` & `LIN-106`). |
| `gemini-3.8-flash` (default) | **4/4** | **4/4** | `95,488 -> 20,120` (**`-79%`**) | `68,491 -> 19,246` (**`-72%`**) | `16 -> 9` (`-44%`) | No failures. **Standard** passed Tier 2a (40/40) but needed ~59k input tokens vs ~5.8k in Code Mode (`-90%`) and 42.5s vs 11.0s (`-74%`). |
| `gemini-3.8-flash` (default, run 2, after harness fixes) | **4/4** | **4/4** | `90,915 -> 19,217` (**`-79%`**) | `66,301 -> 18,341` (**`-72%`**) | `15 -> 9` (`-40%`) | No failures; token savings reproduce run 1 exactly. Wall-time gain shrank to `-15%` because one Code Mode Tier 2a LLM call took 38.7s (API latency; sandbox time 0.1s). Trace: `results/gemini-3.8-flash-2026-12-17T15-39-32Z.json`. |
| `gemini-3.5-flash-lite` (default, run 2) | 2/4 | 3/4 | `86,533 -> 42,344` (**`-51%`**) | `67,027 -> 37,865` (**`-44%`**) | `16 -> 16` (`0%`) | Same config as row 2, re-run on a later date. **Standard** failed Tier 2a (44/40 archived, 5 missed, 9 false positives) & Tier 2b (scanned non-`.ts` files). **Code Mode** failed Tier 3 (also archived canonical `LIN-102`, ~34k tokens). Trace: `results/gemini-3.5-flash-lite-run2.json`. |

---

## Key Empirical Findings & Nuances

1. **Where the 75%–87% token savings actually come from**: At a small 14-tool catalog, Code Mode's Turn 1 prompt is actually **+1% to +6% larger** than Standard Mode (`Tier 1`) because `.d.ts` embeds full return types alongside sandbox rules (upfront schema compression only appears on larger 50+ tool MCP catalogs). Code Mode's massive savings come from **turn compression** (chaining dependent calls without re-sending conversation history) and **explicit context filtering via `text()`** (keeping ~27k–32k tokens of intermediate JSON payloads out of context).
2. **Deterministic filtering beats LLM attention at scale**: Across all three *lite* model runs, Standard Mode failed Tier 2a (`39/40`, `47/40`, `41/40`) when filtering 120 raw JSON objects in attention—even with `thinking=HIGH`. Code Mode delegated filtering to `issues.filter(i => !i.assignee && i.ageDays > 30)` and achieved **40/40 (`100%`)** in every run. The stronger `gemini-3.8-flash` closes the accuracy gap (Standard also hit 40/40), but the cost gap remains: `59,122 -> 5,824` input tokens (`-90%`) and `42.5s -> 11.0s` on Tier 2a. A better model fixes Standard Mode's accuracy, not its context growth.
3. **The Semantic Regex Trap (Tier 3)**: Code Mode is *not* free of failure modes. On `gemini-3.1-flash-lite`, the model bypassed LLM reading comprehension and wrote a 1-shot keyword filter (`['logout', 'sign out', 'session', 'invalidate']`), falsely archiving UI distractors `LIN-103` and `LIN-106`. Stronger models (`gemini-3.5-flash-lite`, `gemini-3.8-flash`) naturally used a 2-turn `Probe -> Judge -> Act` pattern—printing descriptions via `text()` in Turn 1, reasoning semantically, and archiving the exact 3 duplicates in Turn 2.
4. **Concurrency under realistic network latency (`--latency=250`)**: Standard Mode executes per-turn tool batches via `Promise.all` (`~1.0s` tool wait across 4 batches at `250ms`/call), whereas models in Code Mode sometimes write sequential `for ... of` `await` loops (`~12.8s` tool wait across 51 calls at `250ms`/call, though pure LLM inference time still drops from `36.8s` to `6.8s`). Prompting or linting for `Promise.all` is essential when underlying HTTP APIs have high latency.
5. **Single runs are noisy**: Re-running `gemini-3.5-flash-lite` with identical settings flipped Code Mode's Tier 3 from PASS to FAIL and halved its token savings (`-75%` -> `-51%`), while Standard Mode's failures moved between different false positives. Treat single-run pass counts as indicative; use `--runs=N` before drawing conclusions about accuracy.

6. **Prompt asymmetry (by design, disclose when citing results)**: Both harnesses share the task prompt and turn budget (15), but Code Mode's `exec` description and system prompt carry Code-Mode-specific guidance: `Promise.all` for fan-out and `text()`-only output (both recommended practices in the [source article](https://www.philschmid.de/code-mode)), plus a hint to inspect natural-language text via `text()` before mutating state on semantic tasks. That last hint is this project's addition, not from the article, and plausibly helps Code Mode on Tier 3. Standard Mode needs no equivalent because every raw payload already enters its context.

## Sandbox Semantics

- **Un-awaited tool calls are drained**: calls the script starts but never awaits (e.g. `items.forEach(async (i) => await tools.linear.archiveIssue(...))`) finish *before* `exec` returns, so their mutations are visible to the evaluator and the next turn rather than racing in the background.
- **Un-awaited rejections are reported, not fatal**: a floating promise that rejects is appended to the `exec` output as `[sandbox] N un-awaited promise(s) rejected: ...` so the model can self-correct; it no longer crashes the benchmark process.
- **Timeouts**: after the timeout no *new* tool call can start (lifecycle fence). A call already in flight when the timeout fires completes, like an HTTP request that was already sent.

## Security Note on `node:vm`

`src/harnesses/sandbox.js` uses Node's built-in `node:vm` module (with V8 synchronous CPU timeouts and post-timeout tool mutation fences) strictly as a **zero-dependency local benchmark runtime**. Per Node.js documentation, `node:vm` is **not** a security boundary against untrusted or adversarial code. Production Code Mode deployments must run LLM-generated scripts inside true isolation boundaries such as V8 isolates (`isolated-vm` / Cloudflare `workerd`), QuickJS/WebAssembly sandboxes, or container/microVM sandboxes (gVisor, Firecracker).
