/**
 * Isolated JavaScript Sandbox (`node:vm`) for Code Mode.
 *
 * How it works:
 * - Exposes `tools.*` (bridged to host functions where real credentials would live),
 *   `text(output)` (the ONLY gate into the LLM's context window), and
 *   `store(key, val)` / `load(key)` (cross-turn state stored in host memory at 0 token cost).
 * - Runs the model's generated async JavaScript inside `(async () => { ... })()` with a timeout.
 * - Catches syntax and runtime errors cleanly so the model can self-correct on the next turn.
 */

import vm from "node:vm";

function normalizeModelCode(rawCode) {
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

export async function executeInSandbox({ code, tools, kvStore, timeoutMs = 15000 }) {
  const emittedLines = [];
  const emitText = (val) => {
    emittedLines.push(typeof val === "string" ? val : JSON.stringify(val, null, 2));
  };

  const formatConsoleArgs = (args) =>
    args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");

  const sandboxGlobals = {
    tools,
    text: emitText,
    store(key, value) {
      kvStore.set(String(key), structuredClone(value));
    },
    load(key) {
      const val = kvStore.get(String(key));
      return val === undefined ? undefined : structuredClone(val);
    },
    console: {
      log: (...args) => emitText(formatConsoleArgs(args)),
      warn: (...args) => emitText(formatConsoleArgs(args)),
      error: (...args) => emitText(formatConsoleArgs(args)),
    },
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
    const executionPromise = script.runInContext(context);
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Sandbox timed out after ${timeoutMs}ms`)),
        timeoutMs
      );
    });

    await Promise.race([executionPromise, timeoutPromise]);

    return {
      ok: true,
      output:
        emittedLines.join("\n") ||
        "(Script executed successfully with no text() output.)",
    };
  } catch (err) {
    return {
      ok: false,
      error: `${err?.name || "Error"}: ${err?.message || String(err)}`,
      partialOutput: emittedLines.join("\n"),
    };
  } finally {
    clearTimeout(timer);
  }
}
