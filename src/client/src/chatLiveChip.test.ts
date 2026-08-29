import { describe, expect, it } from "vitest";
import { liveChipContent } from "./chatLiveChip";
import type { ChatPart } from "./components/shared";

function exec(overrides: Partial<Extract<ChatPart, { type: "toolExecution" }>>): ChatPart {
  return { type: "toolExecution", toolName: "bash", summary: "", status: "running", ...overrides };
}

describe("liveChipContent", () => {
  it("summarizes a bash command with a mid ellipsis", () => {
    expect(liveChipContent(exec({ args: { command: "echo hi | nc host 22 | grep ok" } }))).toEqual({ text: "echo | nc | grep", mode: "mid", style: "mono" });
  });

  it("shows a file basename for path tools", () => {
    expect(liveChipContent(exec({ toolName: "edit", args: { path: "/a/b/config.ts" } }))).toEqual({ text: "config.ts", mode: "mid", style: "mono" });
  });

  it("shows code for executable code tools", () => {
    const content = liveChipContent(exec({ toolName: "ctx_execute", args: { language: "python", code: "print(1)" } }));
    expect(content.style).toBe("code");
    expect(content.mode).toBe("mid");
  });

  it("uses a camera glyph for screenshots", () => {
    expect(liveChipContent(exec({ toolName: "safari_screenshot", args: {} })).mode).toBe("pic");
  });

  it("shows the search query for web_search", () => {
    expect(liveChipContent(exec({ toolName: "web_search", args: { queries: ["retry backoff jitter"] } }))).toEqual({ text: "retry backoff jitter", mode: "right", style: "prose" });
  });

  it("tails thinking text", () => {
    expect(liveChipContent({ type: "thinking", text: "line one\nline two" })).toEqual({ text: "line one line two", mode: "tail", style: "prose" });
  });
});
