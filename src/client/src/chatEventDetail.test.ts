import { describe, expect, it } from "vitest";
import { buildCodeView, buildDiffView, buildTextView, buildThinkingView, eventSections, eventStatus, smartJson, THINKING_TICKER_CHARS, toolExecutionSections } from "./chatEventDetail";

const thinkingPart = (text: string) => ({ type: "thinking", text }) as const;
import type { ChatPart, ToolExecutionPart } from "./components/shared";

function texts(segments: readonly { type: string; text?: string }[]): string[] {
  return segments.filter((s) => s.type === "line").map((s) => s.text ?? "");
}
function hasSep(segments: readonly { type: string }[]): boolean {
  return segments.some((s) => s.type === "sep");
}

describe("buildTextView", () => {
  it("is not truncated for short content", () => {
    const view = buildTextView("one\ntwo");
    expect(view.truncated).toBe(false);
    expect(texts(view.contracted)).toEqual(["one", "two"]);
  });

  it("keeps first 3 and last 2 lines with a separator", () => {
    const view = buildTextView("a\nb\nc\nd\ne\nf\ng");
    expect(view.truncated).toBe(true);
    expect(hasSep(view.contracted)).toBe(true);
    expect(texts(view.contracted)).toEqual(["a", "b", "c", "f", "g"]);
    expect(texts(view.full)).toHaveLength(7);
  });

  it("caps long lines and flags truncation", () => {
    const long = "x".repeat(100);
    const view = buildTextView(long);
    expect(view.truncated).toBe(true);
    expect(texts(view.contracted)[0]?.length).toBe(80);
  });
});

describe("buildThinkingView", () => {
  it("shows short thinking in full without a toggle", () => {
    const view = buildThinkingView("l1\nl2\nl3");
    expect(view.truncated).toBe(false);
    expect(texts(view.contracted)).toEqual(["l1", "l2", "l3"]);
  });

  it("contracts long thinking to the tail of the text as one rolling segment", () => {
    const head = "a".repeat(300);
    const tail = "b".repeat(200);
    const view = buildThinkingView(head + tail);
    expect(view.truncated).toBe(true);
    expect(texts(view.contracted)).toHaveLength(1);
    const only = texts(view.contracted)[0];
    expect(only).toHaveLength(THINKING_TICKER_CHARS);
    expect(only?.endsWith(tail)).toBe(true);
  });
});

describe("buildDiffView", () => {
  it("shows first 2 and last 2 lines of the first change block", () => {
    const diff = " context\n+a\n+b\n+c\n+d\n+e\n context2";
    const view = buildDiffView(diff);
    expect(view.truncated).toBe(true);
    expect(texts(view.contracted)).toEqual(["+a", "+b", "+d", "+e"]);
    expect(hasSep(view.contracted)).toBe(true);
  });

  it("classifies added and removed lines", () => {
    const view = buildDiffView("-old\n+new");
    const classes = view.contracted.flatMap((s) => (s.type === "line" && s.cls ? [s.cls] : []));
    expect(classes).toEqual(["removed", "added"]);
  });
});

describe("buildCodeView", () => {
  it("collapses a multi-line bracket body", () => {
    const code = "const rows = query();\nconst data = rows.map(r => {\n  return r.size;\n});\nreturn data;";
    const view = buildCodeView(code);
    expect(view.truncated).toBe(true);
    expect(texts(view.contracted).join("\n")).toContain("\u22ef");
  });
});

describe("smartJson", () => {
  it("caps keys and collapses nested containers", () => {
    const out = smartJson({ a: "1", b: "2", c: "3", d: "4", e: "5", f: "6", nested: { x: 1 } });
    expect(out).toContain("\u22ef 2 more");
  });
});

function execution(overrides: Partial<ToolExecutionPart>): ToolExecutionPart {
  return { type: "toolExecution", toolName: "bash", summary: "", status: "success", ...overrides };
}

describe("toolExecutionSections", () => {
  it("builds Command + Result for a bash execution", () => {
    const sections = toolExecutionSections(execution({ args: { command: "ls -la" }, resultText: "a\nb\nc" }));
    expect(sections.map((s) => s.label)).toEqual(["Command", "Result"]);
    expect(sections[0]?.content.kind).toBe("text");
  });

  it("builds a File link and an Applied diff for an edit", () => {
    const sections = toolExecutionSections(execution({ toolName: "edit", args: { path: "/x/y.ts" }, details: { diff: " ctx\n+added\n-removed" } }));
    expect(sections[0]?.content.kind).toBe("link");
    expect(sections[1]?.label).toContain("Applied diff");
    expect(sections[1]?.content.kind).toBe("diff");
  });

  it("shows an Error strip for a failed execution", () => {
    const sections = toolExecutionSections(execution({ status: "error", args: { command: "rg x" }, resultText: "rg: not found" }));
    expect(sections.map((s) => s.label)).toEqual(["Command", "Error"]);
  });

  it("summarizes a JSON result", () => {
    const sections = toolExecutionSections(execution({ toolName: "read", args: { path: "/c.json" }, resultText: JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }) }));
    const result = sections.find((s) => s.label === "Result");
    expect(result?.content.kind).toBe("text");
    if (result?.content.kind === "text") expect(result.content.view.truncated).toBe(true);
  });
});

describe("eventSections / eventStatus", () => {
  it("gives a thinking event a single Thinking strip", () => {
    const part: ChatPart = { type: "thinking", text: "one\ntwo\nthree\nfour" };
    const sections = eventSections(part);
    expect(sections.map((s) => s.label)).toEqual(["Thinking"]);
    expect(eventStatus(part)).toBe("ok");
  });

  it("maps tool execution status to a colour", () => {
    expect(eventStatus({ type: "toolExecution", toolName: "bash", summary: "", status: "running" })).toBe("running");
    expect(eventStatus({ type: "toolExecution", toolName: "bash", summary: "", status: "error" })).toBe("error");
    expect(eventStatus({ type: "toolExecution", toolName: "bash", summary: "", status: "success" })).toBe("ok");
  });

  it("shows an Error strip for a failed tool result", () => {
    const part: ChatPart = { type: "toolResult", toolName: "bash", text: "boom", isError: true };
    expect(eventSections(part).map((s) => s.label)).toEqual(["Error"]);
    expect(eventStatus(part)).toBe("error");
  });
});

describe("eventSections thinking ticker", () => {
  it("marks the thinking section as a live ticker", () => {
    const sections = eventSections(thinkingPart("reasoning away"));
    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe("Thinking");
    expect(sections[0]?.ticker).toBe(true);
  });

  it("leaves non-thinking sections untickered", () => {
    const sections = eventSections({ type: "toolCall", toolName: "bash", summary: "ls" });
    expect(sections[0]?.ticker).toBeUndefined();
  });
});
