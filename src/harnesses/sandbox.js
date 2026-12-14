/**
 * JavaScript Execution Runtime (`node:vm`) for Code Mode Benchmarking.
 *
 * SECURITY NOTE:
 * `node:vm` is NOT a security boundary against untrusted or adversarial code
 * (V8 contexts that bridge host functions/intrinsics can be escaped to the host
 * process). It is used here strictly as a zero-dependency local benchmark harness.
 * Production Code Mode deployments MUST execute generated code inside true isolation
 * boundaries such as V8 isolates (`isolated-vm` / Cloudflare `workerd`),
 * QuickJS/WebAssembly sandboxes, or container/microVM sandboxes (gVisor, Firecracker).
 *
 * Runtime Semantics:
 * - Exposes `tools.*` (fenced so timed-out scripts cannot continue mutating state),
 *   `text(output)` (the strict gate into the LLM's context window), and
 *   `store(key, val)` / `load(key)` (deep-cloned cross-turn host memory at 0 token cost).
 * - Enforces BOTH synchronous CPU timeouts (`runInContext` timeout) and async wall-clock
 *   timeouts (`Promise.race` + lifecycle fence).
 */

import vm from "node:vm";

export function normalizeModelCode(rawCode) {
  let cleaned = String(rawCode || "")
    .trim()
    .replace(/^```(?:javascript|typescript|js|ts)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // If the model wrapped its script in `(async () => { ... })()` without `await`, await it
  if (/^\(\s*async\s*(?:function\s*\(\s*\)|\(\s*\)\s*=>)\s*\{[\s\S]*\}\s*\)\s*\(\s*\)\s*;?$/.test(cleaned)) {
    cleaned = `await ${cleaned}`;
  }
  return cleaned;
}

function wrapToolsWithLifecycleFence(target, assertActive) {
  const wrapped = Object.create(null);
  for (const [key, value] of Object.entries(target)) {
    if (typeof value === "function") {
      wrapped[key] = async (...args) => {
        assertActive();
        const res = await value(...args);
        assertActive();
        return res;
      };
    } else if (value && typeof value === "object") {
      wrapped[key] = wrapToolsWithLifecycleFence(value, assertActive);
    }
  }
  return Object.freeze(wrapped);
}

export async function executeInSandbox({ code, tools, kvStore, timeoutMs = 15000 }) {
  const emittedLines = [];
  const consoleLines = [];
  let terminated = false;

  const assertActive = () => {
    if (terminated) {
      throw new Error("Sandbox execution already terminated");
    }
  };

  const formatValue = (val) => (typeof val === "string" ? val : JSON.stringify(val, null, 2));
  const formatConsoleArgs = (args) =>
    args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");

  const emitText = (val) => {
    assertActive();
    emittedLines.push(formatValue(val));
  };

  const emitConsole = (...args) => {
    if (!terminated) {
      consoleLines.push(formatConsoleArgs(args));
    }
  };

  const sandboxGlobals = {
    tools: wrapToolsWithLifecycleFence(tools, assertActive),
    text: emitText,
    store(key, value) {
      assertActive();
      kvStore.set(String(key), structuredClone(value));
    },
    load(key) {
      assertActive();
      const val = kvStore.get(String(key));
      return val === undefined ? undefined : structuredClone(val);
    },
    console: Object.freeze({
      log: emitConsole,
      warn: emitConsole,
      error: emitConsole,
    }),
    Promise,
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Error,
  };

  const context = vm.createContext(sandboxGlobals);
  const wrappedSource = `(async () => {\n${normalizeModelCode(code)}\n})()`;

  let timer;
  try {
    const script = new vm.Script(wrappedSource, { filename: "codemode-exec.js" });
    const executionPromise = script.runInContext(context, { timeout: timeoutMs });
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Sandbox timed out after ${timeoutMs}ms`)),
        timeoutMs
      );
    });

    await Promise.race([executionPromise, timeoutPromise]);

    // Strict context gate: `console.log` debug lines never leak when `text()` was used.
    // If a model mistakenly used only `console.log` and forgot `text()`, fall back gracefully.
    const output =
      emittedLines.length > 0
        ? emittedLines.join("\n")
        : consoleLines.length > 0
          ? consoleLines.join("\n")
          : "(Script executed successfully with no text() output.)";

    return { ok: true, output };
  } catch (err) {
    const isSyncTimeout = String(err?.message || "").includes("Script execution timed out");
    const errorMessage = isSyncTimeout
      ? `Error: Sandbox timed out after ${timeoutMs}ms`
      : `${err?.name || "Error"}: ${err?.message || String(err)}`;
    const partialOutput =
      emittedLines.length > 0 ? emittedLines.join("\n") : consoleLines.join("\n");

    return {
      ok: false,
      error: errorMessage,
      partialOutput,
    };
  } finally {
    terminated = true;
    clearTimeout(timer);
  }
}
