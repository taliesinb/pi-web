import { describe, expect, it } from "vitest";
import { fitLiveChipText, liveChipContent, type LiveChipContent } from "./chatLiveChip";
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

describe("fitLiveChipText", () => {
  const mid = (text: string): LiveChipContent => ({ text, mode: "mid", style: "mono" });

  it("leaves short mono text untouched", () => {
    expect(fitLiveChipText(mid("echo | grep"))).toBe("echo | grep");
  });

  it("mid-truncates long mono text by character budget", () => {
    const long = "a".repeat(80);
    const fitted = fitLiveChipText(mid(long), 100);
    expect(fitted).toContain("\u22ef");
    expect(fitted.length).toBeLessThan(long.length);
  });

  it("does not truncate right/tail/pic modes (CSS elides those)", () => {
    const query = "a very long search query that exceeds the width easily";
    expect(fitLiveChipText({ text: query, mode: "right", style: "prose" }, 40)).toBe(query);
    expect(fitLiveChipText({ text: "\ud83d\udcf7", mode: "pic", style: "prose" })).toBe("\ud83d\udcf7");
  });
});
