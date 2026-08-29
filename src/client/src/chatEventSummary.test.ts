import { describe, expect, it } from "vitest";
import { fileName, prettifySubtool, summarizeBashCommand, summarizeCodeLine } from "./chatEventSummary";

describe("summarizeBashCommand", () => {
  it("keeps command names and operators, dropping arguments", () => {
    expect(summarizeBashCommand("echo hi | nc host 22 | grep OK")).toBe("echo | nc | grep");
    expect(summarizeBashCommand("echo start; ls -la ~/dev; find . -name '*.ts'")).toBe("echo; ls; find");
  });

  it("marks redirect targets, abbreviating directories", () => {
    expect(summarizeBashCommand("ssh user@host < /Users/tali/foo.txt")).toBe("ssh < \u22ef/foo.txt");
    expect(summarizeBashCommand("cat < local.txt")).toBe("cat < local.txt");
  });

  it("takes the basename of a pathed command", () => {
    expect(summarizeBashCommand("/usr/bin/env node")).toBe("env");
  });
});

describe("summarizeCodeLine", () => {
  it("flattens whitespace and drops comments", () => {
    expect(summarizeCodeLine("const x = 1; // set x\nconst y = 2;")).toBe("const x = 1; const y = 2;");
  });

  it("collapses long bracketed bodies", () => {
    const code = "const data = items.map(i => {\n  return i.size * 2;\n});";
    expect(summarizeCodeLine(code)).toContain("{\u22ef}");
  });
});

describe("fileName", () => {
  it("returns the final path segment", () => {
    expect(fileName("/Users/tali/x/config.ts")).toBe("config.ts");
    expect(fileName("config.ts")).toBe("config.ts");
    expect(fileName("/Users/tali/x/")).toBe("x");
  });
});

describe("prettifySubtool", () => {
  it("strips the namespace prefix and spaces the name", () => {
    expect(prettifySubtool("safari_list_tabs")).toBe("list tabs");
    expect(prettifySubtool("chrome_navigate_page")).toBe("navigate page");
    expect(prettifySubtool("wolfram_WolframLanguageEvaluator")).toBe("Wolfram Language Evaluator");
  });
});
