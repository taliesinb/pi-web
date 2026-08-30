import type { ChatPart, ToolExecutionPart } from "./components/shared";

/**
 * Pure model for the event detail (strip) view and the live summary chip.
 *
 * The detail view renders each event as labelled strips (Command, File, Result,
 * Applied diff, ...). Each strip has a contracted (smart-truncated) view and a
 * full view. This module produces that structured content; rendering and any
 * width measurement live in the component.
 */

const MID = "\u22ef"; // midline ellipsis (interior elision)
const END = "\u2026"; // horizontal ellipsis (line-end elision)

/** A rendered line of detail content, optionally classified for diff colouring. */
export type DiffClass = "added" | "removed" | "hunk" | "context";
export type DetailSegment = { readonly type: "line"; readonly text: string; readonly cls?: DiffClass } | { readonly type: "sep" };

export interface LineView {
  readonly contracted: readonly DetailSegment[];
  readonly full: readonly DetailSegment[];
  /** Whether the contracted view actually hides anything (drives the expand toggle). */
  readonly truncated: boolean;
}

export type SectionStyle = "mono" | "result" | "code" | "error" | "prose";

export type SectionContent =
  | { readonly kind: "text"; readonly style: SectionStyle; readonly view: LineView; readonly text: string }
  | { readonly kind: "diff"; readonly view: LineView; readonly text: string }
  | { readonly kind: "link"; readonly path: string }
  | { readonly kind: "image"; readonly path: string; readonly url?: string; readonly caption: string };

export interface DetailSection {
  readonly label: string;
  readonly content: SectionContent;
  /** Live tail detail: the contracted view is a bottom-anchored rolling window clipped by CSS. */
  readonly ticker?: boolean;
}

function capLine(line: string, width: number): string {
  return line.length <= width ? line : line.slice(0, width - 1) + END;
}

function line(text: string, cls?: DiffClass): DetailSegment {
  return cls === undefined ? { type: "line", text } : { type: "line", text, cls };
}

const SEP: DetailSegment = { type: "sep" };

/** Multiline text: cap each line to `width`, keep the first `first` and last `last` lines. */
export function buildTextView(text: string, first = 3, last = 2, width = 80): LineView {
  const lines = text.split("\n");
  const full = lines.map((l) => line(l));
  if (lines.length <= first + last) {
    const overWide = lines.some((l) => l.length > width);
    return { contracted: lines.map((l) => line(capLine(l, width))), full, truncated: overWide };
  }
  const head = lines.slice(0, first).map((l) => line(capLine(l, width)));
  const tail = lines.slice(lines.length - last).map((l) => line(capLine(l, width)));
  return { contracted: [...head, SEP, ...tail], full, truncated: true };
}

/** Thinking ticker: the contracted view is a rolling window over the tail of the
 * streamed text, sized to overfill about two rendered lines. The component
 * bottom-anchors and clips it, so the newest reasoning stays visible while it
 * streams; per-line ellipsis would only ever show stale line beginnings. */
export const THINKING_TICKER_CHARS = 240;

export function buildThinkingView(text: string): LineView {
  const full = text.split("\n").map((l) => line(l));
  if (text.length <= THINKING_TICKER_CHARS) return { contracted: full, full, truncated: false };
  return { contracted: [line(text.slice(-THINKING_TICKER_CHARS))], full, truncated: true };
}

function diffClass(l: string): DiffClass {
  if (l.startsWith("+") && !l.startsWith("+++")) return "added";
  if (l.startsWith("-") && !l.startsWith("---")) return "removed";
  if (l.startsWith("@@")) return "hunk";
  return "context";
}

function isChangeLine(l: string): boolean {
  return (l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---"));
}

/** Diff: contracted shows the first 2 + last 2 lines of the first block of changed lines. */
export function buildDiffView(diff: string, width = 80): LineView {
  const lines = diff.split("\n");
  const render = (arr: readonly string[]): DetailSegment[] => arr.map((l) => line(capLine(l, width), diffClass(l)));
  const full = render(lines);
  const start = lines.findIndex(isChangeLine);
  if (start < 0) return { contracted: render(lines.slice(0, 4)), full, truncated: lines.length > 4 };
  let end = start;
  while (end < lines.length && isChangeLine(lines[end] ?? "")) end++;
  const block = lines.slice(start, end);
  const contracted = block.length <= 4 ? render(block) : [...render(block.slice(0, 2)), SEP, ...render(block.slice(block.length - 2))];
  return { contracted, full, truncated: block.length > 4 || lines.length > block.length };
}

function collapseOnce(source: string): string {
  const open = "{[(";
  const close = "}])";
  const stack: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const ch = source[i] ?? "";
    if (open.includes(ch)) stack.push(i);
    else if (close.includes(ch)) {
      const openIndex = stack.pop();
      if (openIndex === undefined) continue;
      if (stack.length === 0 && source.slice(openIndex + 1, i).includes("\n")) {
        return source.slice(0, openIndex + 1) + " " + MID + " " + source.slice(i);
      }
    }
  }
  return source;
}

function collapseBlocks(code: string, target: number): string {
  let s = code;
  for (let guard = 0; guard < 20 && s.split("\n").length > target; guard++) {
    const next = collapseOnce(s);
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Executed code: collapse multi-line bracket bodies toward ~4 lines (line fallback otherwise). */
export function buildCodeView(text: string, width = 80): LineView {
  const raw = text.split("\n");
  const full = raw.map((l) => line(l));
  if (raw.length <= 4 && !raw.some((l) => l.length > width)) return { contracted: raw.map((l) => line(l)), full, truncated: false };
  const collapsed = collapseBlocks(text, 4).split("\n");
  const contracted = collapsed.length <= 4
    ? collapsed.map((l) => line(capLine(l, width)))
    : [...collapsed.slice(0, 3).map((l) => line(capLine(l, width))), SEP, ...collapsed.slice(collapsed.length - 1).map((l) => line(capLine(l, width)))];
  return { contracted, full, truncated: true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A compact JSON summary: first keys, capped strings, collapsed nesting. */
export function smartJson(value: unknown, maxKeys = 5, maxStr = 40): string {
  const short = (v: unknown): string => {
    if (typeof v === "string") return JSON.stringify(v.length > maxStr ? v.slice(0, maxStr - 1) + MID : v);
    if (Array.isArray(v)) return v.length ? `[ ${MID} ${String(v.length)} item${v.length > 1 ? "s" : ""} ]` : "[]";
    if (isRecord(v)) return `{ ${MID} }`;
    return String(v);
  };
  if (Array.isArray(value)) {
    const shown = value.slice(0, maxKeys).map((v) => "  " + short(v));
    const more = value.length > maxKeys ? `,\n  ${MID} ${String(value.length - maxKeys)} more` : "";
    return "[\n" + shown.join(",\n") + more + "\n]";
  }
  if (!isRecord(value)) return String(value);
  const keys = Object.keys(value);
  const shown = keys.slice(0, maxKeys);
  const body = shown.map((k, i) => `  ${JSON.stringify(k)}: ${short(value[k])}${i < shown.length - 1 || keys.length > maxKeys ? "," : ""}`);
  if (keys.length > maxKeys) body.push(`  ${MID} ${String(keys.length - maxKeys)} more`);
  return "{\n" + body.join("\n") + "\n}";
}

/** Parse `text` as JSON and build a smart-summary view; returns undefined if not JSON. */
export function buildJsonView(text: string): LineView | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) && !Array.isArray(parsed)) return undefined;
  const fullStr = JSON.stringify(parsed, null, 2);
  const shortStr = smartJson(parsed);
  return {
    contracted: shortStr.split("\n").map((l) => line(l)),
    full: fullStr.split("\n").map((l) => line(l)),
    truncated: shortStr !== fullStr,
  };
}

function getString(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const found = value[key];
  return typeof found === "string" ? found : undefined;
}

function pathFromArgs(args: unknown): string | undefined {
  return getString(args, "path") ?? getString(args, "file_path");
}

function countDiffLines(diff: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+") && !l.startsWith("+++")) added++;
    else if (l.startsWith("-") && !l.startsWith("---")) removed++;
  }
  return { added, removed };
}

function textSection(label: string, style: SectionStyle, view: LineView, text: string): DetailSection {
  return { label, content: { kind: "text", style, view, text } };
}

/** Build the labelled strips for a tool execution, in display order. */
export function toolExecutionSections(execution: ToolExecutionPart): DetailSection[] {
  const sections: DetailSection[] = [];
  const path = pathFromArgs(execution.args);
  const command = getString(execution.args, "command");
  const code = getString(execution.args, "code");
  const input = execution.summary;

  if (path !== undefined && path !== "") sections.push({ label: "File", content: { kind: "link", path } });
  else if (command !== undefined && command !== "") sections.push(textSection("Command", "mono", buildTextView(command), command));
  else if (code !== undefined && code !== "") sections.push(textSection("Code", "code", buildCodeView(code), code));
  else if (input !== "") sections.push(textSection("Input", "mono", buildTextView(input), input));

  const diff = getString(execution.details, "diff") ?? execution.preview?.diff;
  const errorText = execution.status === "error" ? execution.resultText : execution.preview?.error;
  const bodyText = diff === undefined ? execution.resultText : undefined;

  if (diff !== undefined) {
    const stats = countDiffLines(diff);
    sections.push({ label: `Applied diff  +${String(stats.added)}/-${String(stats.removed)}`, content: { kind: "diff", view: buildDiffView(diff), text: diff } });
  } else if (errorText !== undefined && errorText !== "") {
    sections.push(textSection("Error", "error", buildTextView(errorText), errorText));
  } else if (bodyText !== undefined && bodyText !== "") {
    sections.push(resultSection(bodyText));
  }
  return sections;
}

function resultSection(text: string, label = "Result"): DetailSection {
  const jsonView = buildJsonView(text);
  return jsonView === undefined ? textSection(label, "result", buildTextView(text), text) : textSection(label, "result", jsonView, text);
}

/** The status colour for any event: gray (ok), red (error), yellow (running). */
export function eventStatus(part: ChatPart): "ok" | "error" | "running" {
  if (part.type === "toolExecution") return part.status === "error" ? "error" : part.status === "running" || part.status === "pending" ? "running" : "ok";
  if (part.type === "toolResult") return part.isError ? "error" : "ok";
  return "ok";
}

/** The labelled strips for any event chip's detail block (tool, thinking, result, call). */
export function eventSections(part: ChatPart): DetailSection[] {
  if (part.type === "toolExecution") return toolExecutionSections(part);
  if (part.type === "thinking") return [{ ...textSection("Thinking", "prose", buildThinkingView(part.text), part.text), ticker: true }];
  if (part.type === "toolResult") {
    if (part.text === "") return [];
    return part.isError ? [textSection("Error", "error", buildTextView(part.text), part.text)] : [resultSection(part.text)];
  }
  if (part.type === "toolCall") return part.summary === "" ? [] : [textSection("Input", "mono", buildTextView(part.summary), part.summary)];
  return [];
}
