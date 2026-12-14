import test from "node:test";
import assert from "node:assert/strict";

import { executeInSandbox, normalizeModelCode } from "../src/harnesses/sandbox.js";
import { createMockWorkspace } from "../src/backend/workspace.js";

test("normalizeModelCode strips markdown fences and awaits top-level async IIFEs", () => {
  const fenced = "```javascript\nconst x = 1;\ntext(String(x));\n```";
  assert.equal(normalizeModelCode(fenced), "const x = 1;\ntext(String(x));");

  const iife = "(async () => {\n  const x = await tools.linear.listProjects();\n  text(String(x.length));\n})();";
  assert.ok(normalizeModelCode(iife).startsWith("await (async () =>"));
});

test("sandbox enforces strict text() context gate without leaking console.log", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });
  const kvStore = new Map();

  // When text() is called, debug console.log lines must NOT leak into LLM context
  const resWithText = await executeInSandbox({
    code: `
      console.log("DEBUG PAYLOAD THAT SHOULD NOT LEAK");
      const issue = await tools.linear.getIssue({ identifier: "LIN-42" });
      text(issue.assignee.email);
    `,
    tools: ws.tools,
    kvStore,
  });
  assert.equal(resWithText.ok, true);
  assert.equal(resWithText.output, "elena@acme.dev");

  // When text() is omitted, console.log acts as a graceful fallback
  const resConsoleOnly = await executeInSandbox({
    code: `console.log("fallback", 123);`,
    tools: ws.tools,
    kvStore,
  });
  assert.equal(resConsoleOnly.ok, true);
  assert.equal(resConsoleOnly.output, "fallback 123");

  // When neither text() nor console.log is called, returns explicit placeholder
  const resSilent = await executeInSandbox({
    code: `const x = 1 + 1;`,
    tools: ws.tools,
    kvStore,
  });
  assert.equal(resSilent.ok, true);
  assert.match(resSilent.output, /no text\(\) output/);
});

test("store() and load() persist deep-cloned state across sandbox invocations", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });
  const kvStore = new Map();

  await executeInSandbox({
    code: `
      const obj = { items: ["LIN-102", "LIN-105"] };
      store("triage", obj);
      obj.items.push("MUTATED_AFTER_STORE");
      text("stored");
    `,
    tools: ws.tools,
    kvStore,
  });

  const turn2 = await executeInSandbox({
    code: `
      const firstRead = load("triage");
      firstRead.items.push("MUTATED_AFTER_LOAD");
      const secondRead = load("triage");
      text(JSON.stringify({ first: secondRead.items, missing: load("unknown") === undefined }));
    `,
    tools: ws.tools,
    kvStore,
  });

  assert.equal(turn2.ok, true);
  assert.deepEqual(JSON.parse(turn2.output), {
    first: ["LIN-102", "LIN-105"],
    missing: true,
  });
});

test("sandbox catches syntax/runtime errors and preserves partialOutput", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });
  const kvStore = new Map();

  const runtimeErr = await executeInSandbox({
    code: `
      text("step 1 ok");
      await tools.linear.getIssue({ identifier: "LIN-DOES-NOT-EXIST" });
    `,
    tools: ws.tools,
    kvStore,
  });
  assert.equal(runtimeErr.ok, false);
  assert.match(runtimeErr.error, /Issue not found/);
  assert.equal(runtimeErr.partialOutput, "step 1 ok");

  const syntaxErr = await executeInSandbox({
    code: `const broken = ;`,
    tools: ws.tools,
    kvStore,
  });
  assert.equal(syntaxErr.ok, false);
  assert.match(syntaxErr.error, /SyntaxError/);
});

test("sandbox terminates synchronous infinite loops via V8 CPU timeout", async () => {
  const ws = createMockWorkspace({ latencyMs: 0 });
  const kvStore = new Map();

  const started = performance.now();
  const res = await executeInSandbox({
    code: `while (true) {}`,
    tools: ws.tools,
    kvStore,
    timeoutMs: 50,
  });
  const elapsed = performance.now() - started;

  assert.equal(res.ok, false);
  assert.match(res.error, /Sandbox timed out after 50ms/);
  assert.ok(elapsed < 1000, `Expected sync timeout < 1000ms, took ${elapsed}ms`);
});

test("sandbox fences post-timeout dangling async scripts from mutating workspace or kvStore", async () => {
  const ws = createMockWorkspace({ latencyMs: 80 });
  const kvStore = new Map();

  const res = await executeInSandbox({
    code: `
      await tools.linear.listProjects(); // sleeps 80ms -> exceeds 30ms timeout
      await tools.linear.archiveIssue({ id: "LIN-42" });
      store("lateWrite", true);
    `,
    tools: ws.tools,
    kvStore,
    timeoutMs: 30,
  });

  assert.equal(res.ok, false);
  assert.match(res.error, /Sandbox timed out after 30ms/);

  // Wait past the 80ms tool sleep and verify the fenced dangling promise could NOT archive LIN-42
  await new Promise((r) => setTimeout(r, 120));
  const lin42 = ws.state.issues.find((i) => i.identifier === "LIN-42");
  assert.equal(lin42.archived, false);
  assert.equal(kvStore.has("lateWrite"), false);
});
