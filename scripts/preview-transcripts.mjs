// Fake session transcripts for the UI preview harness (scripts/preview-ui.mjs).
//
// These are plain on-disk session logs (no live pi session). Each transcript
// exercises the event-chip row and the detail strip view across event kinds.
// Add or edit transcripts here; the raw shapes mirror real pi session JSONL.

function zeroUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
}

/** Incrementing id / parent / timestamp chain builder for one transcript. */
function chain(baseMs) {
  let n = 0;
  let parentId = null;
  return {
    next(partial) {
      const id = `1000${String(n).padStart(4, "0")}`;
      const entry = { id, parentId, timestamp: new Date(baseMs + n * 1000).toISOString(), ...partial };
      parentId = id;
      n++;
      return entry;
    },
  };
}

function assistantToolCall(c, name, args) {
  return c.next({
    type: "message",
    message: { role: "assistant", content: [{ type: "toolCall", id: `call_${name}_${Math.random().toString(36).slice(2, 8)}`, name, arguments: args }], provider: "anthropic", model: "claude", usage: zeroUsage(), stopReason: "toolUse" },
  });
}

function assistantThinkingAndCall(c, thinking, name, args) {
  const call = { type: "toolCall", id: `call_${name}_${Math.random().toString(36).slice(2, 8)}`, name, arguments: args };
  const entry = c.next({
    type: "message",
    message: { role: "assistant", content: [{ type: "thinking", thinking }, call], provider: "anthropic", model: "claude", usage: zeroUsage(), stopReason: "toolUse" },
  });
  return { entry, callId: call.id };
}

function toolResult(c, callId, toolName, text, { isError = false, details } = {}) {
  return c.next({
    type: "message",
    message: { role: "toolResult", toolCallId: callId, toolName, content: [{ type: "text", text }], isError, ...(details === undefined ? {} : { details }), timestamp: Date.now() },
  });
}

function assistantText(c, text) {
  return c.next({ type: "message", message: { role: "assistant", content: [{ type: "text", text }], provider: "anthropic", model: "claude", usage: zeroUsage(), stopReason: "stop" } });
}

function userText(c, text) {
  return c.next({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
}

const SAMPLE_DIFF = [
  " 14   getItem(key: string): string | null {",
  "-15     const value = store.get(key);",
  "-16     return value === undefined ? null : value;",
  "+15     return store.get(key) ?? null;",
  " 17   },",
  " 18   key(index: number): string | null {",
].join("\n");

const SAMPLE_JSON = JSON.stringify({ lastChangelogVersion: "0.84.3", theme: "dark", defaultProvider: "anthropic", defaultModel: "claude-opus", defaultThinkingLevel: "medium", quietStartup: true, packages: ["../rho"] }, null, 2);

const SAMPLE_PY = 'import os\ndef count(ext):\n    files = [f for f in os.listdir("src") if f.endswith(ext)]\n    return len(files)\nprint(count(".ts"), count(".py"))';

/** Build the fake transcripts, rooted at the given project directory. */
export function buildTranscripts(projectDir) {
  const base = Date.now() - 600_000;
  const sessionId = "019ef4c0-0000-7000-8000-0000000000aa";
  const timestamp = new Date(base).toISOString();
  const c = chain(base);

  const entries = [];
  entries.push(c.next({ type: "session", version: 3, id: sessionId, timestamp, cwd: projectDir }));
  entries.push(c.next({ type: "model_change", provider: "anthropic", modelId: "claude-opus" }));
  entries.push(c.next({ type: "thinking_level_change", thinkingLevel: "medium" }));
  entries.push(userText(c, "Investigate the retry configuration and fix the failing localStorage test."));
  entries.push(c.next({ type: "session_info", name: "Fix retry config" }));

  const bash1 = assistantThinkingAndCall(
    c,
    "I need to look into the retry configuration.\nThe settings live under the project config.\nI should read the config first, then check the test.\nThen decide whether to change the backoff.",
    "bash",
    { command: "ls -la src | grep config" },
  );
  entries.push(bash1.entry);
  entries.push(toolResult(c, bash1.callId, "bash", "-rw-r--r--  1 tali  staff  120 Aug 29 10:00 config.ts\n-rw-r--r--  1 tali  staff  340 Aug 29 10:00 config.test.ts"));

  const read = assistantToolCall(c, "read", { path: `${projectDir}/.pi/agent/settings.json` });
  entries.push(read.entry ?? read);
  entries.push(toolResult(c, callIdOf(read), "read", SAMPLE_JSON));

  const edit = assistantToolCall(c, "edit", { path: `${projectDir}/src/config.ts`, edits: [{ oldText: "const value", newText: "return store.get" }] });
  entries.push(edit);
  entries.push(toolResult(c, callIdOf(edit), "edit", `Successfully replaced 1 block(s) in ${projectDir}/src/config.ts.`, { details: { diff: SAMPLE_DIFF, firstChangedLine: 15 } }));

  const search = assistantToolCall(c, "web_search", { queries: ["retry backoff exponential jitter best practice"] });
  entries.push(search);
  entries.push(toolResult(c, callIdOf(search), "web_search", "# Retry backoff\n\n## Recommendation\nUse exponential backoff with full jitter; cap the maximum delay and the attempt count. Prefer idempotent retries and a deadline over a fixed attempt count when latency matters."));

  const exec = assistantToolCall(c, "ctx_execute", { language: "python", code: SAMPLE_PY });
  entries.push(exec);
  entries.push(toolResult(c, callIdOf(exec), "ctx_execute", "42 12"));

  const rg = assistantToolCall(c, "bash", { command: "rg --json 'TODO' src | head" });
  entries.push(rg);
  entries.push(toolResult(c, callIdOf(rg), "bash", "bash: rg: command not found", { isError: true }));

  entries.push(assistantText(c, "Done. I simplified `getItem` to use `?? null` and confirmed the config parses. `rg` is not installed here, so I used `grep` instead; install ripgrep with `brew install ripgrep` for faster searches."));

  return [{ name: "Fix retry config", sessionId, timestamp, entries }];
}

function callIdOf(entry) {
  const content = entry?.message?.content ?? [];
  const call = content.find((part) => part.type === "toolCall");
  return call?.id ?? "";
}
