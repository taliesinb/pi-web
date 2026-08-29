import { describe, expect, it } from "vitest";
import { leadingCommand, resolveToolIcon, thinkingIcon } from "./toolIcons";

describe("resolveToolIcon", () => {
  it("resolves plain tools to their emoji glyph", () => {
    expect(resolveToolIcon("bash")).toEqual({ kind: "emoji", glyph: "$" });
    expect(resolveToolIcon("web_search")).toEqual({ kind: "emoji", glyph: "\ud83c\udf10" });
    expect(thinkingIcon()).toEqual({ kind: "emoji", glyph: "\ud83e\udd28" });
  });

  it("falls back to the default glyph for unknown tools", () => {
    expect(resolveToolIcon("totally_unknown")).toEqual({ kind: "emoji", glyph: "\ud83d\udd27" });
  });

  it("matches prefix rules to a brand image", () => {
    for (const tool of ["safari_list_tabs", "safari_screenshot"]) {
      const icon = resolveToolIcon(tool);
      expect(icon.kind).toBe("image");
      if (icon.kind === "image") expect(icon.url).toContain("safari");
    }
    const chrome = resolveToolIcon("chrome_take_screenshot");
    expect(chrome.kind).toBe("image");
    const wolfram = resolveToolIcon("wolfram_Show");
    expect(wolfram.kind).toBe("image");
  });

  it("picks the language logo from the language argument", () => {
    const python = resolveToolIcon("ctx_execute", { language: "python", code: "print(1)" });
    // small SVGs are inlined as data URIs by the bundler, so assert shape not filename
    expect(python.kind).toBe("image");
    if (python.kind === "image") expect(python.url.length).toBeGreaterThan(0);
    const ts = resolveToolIcon("ctx_execute", { language: "typescript" });
    expect(ts.kind).toBe("image");
    if (python.kind === "image" && ts.kind === "image") expect(python.url).not.toBe(ts.url);
  });

  it("tints mono language logos", () => {
    const rust = resolveToolIcon("ctx_execute", { language: "rust" });
    expect(rust).toMatchObject({ kind: "tinted", color: "#f0863b" });
  });

  it("falls back to the tool glyph for a language with no logo", () => {
    expect(resolveToolIcon("ctx_execute", { language: "cobol" })).toEqual({ kind: "emoji", glyph: "\ud83d\udd27" });
    expect(resolveToolIcon("ctx_execute")).toEqual({ kind: "emoji", glyph: "\ud83d\udd27" });
  });

  it("keys the bash icon off the leading command name", () => {
    expect(resolveToolIcon("bash", { command: "rg --json \"todo\" src" })).toEqual({ kind: "emoji", glyph: "\ud83d\udd0d" });
    expect(resolveToolIcon("bash", { command: "grep -r x ." })).toEqual({ kind: "emoji", glyph: "\ud83d\udd0d" });
    expect(resolveToolIcon("bash", { command: "echo hi | grep x" })).toEqual({ kind: "emoji", glyph: "$" });
  });
});

describe("leadingCommand", () => {
  it("takes the basename of the first token", () => {
    expect(leadingCommand("rg --json todo")).toBe("rg");
    expect(leadingCommand("/usr/bin/grep -n x")).toBe("grep");
    expect(leadingCommand("  npm run build ")).toBe("npm");
  });
});
