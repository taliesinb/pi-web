import { fileName, summarizeBashCommand, summarizeCodeLine } from "./chatEventSummary";
import type { ChatPart } from "./components/shared";

/**
 * Right-hand-side content for the live summary chip (the running, rightmost
 * event in the live tail). `liveChipContent` is a pure selector of what to show
 * and how to elide; `fitLiveChipText` measures and truncates to the chip width.
 */

export type LiveChipMode = "mid" | "right" | "tail" | "pic";
export type LiveChipStyle = "mono" | "code" | "prose";
export interface LiveChipContent {
  readonly text: string;
  readonly mode: LiveChipMode;
  readonly style: LiveChipStyle;
}

const CAMERA = "\ud83d\udcf7";
const MID = "\u22ef";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function getString(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const found = value[key];
  return typeof found === "string" ? found : undefined;
}
function firstQuery(args: unknown): string | undefined {
  const single = getString(args, "query");
  if (single !== undefined) return single;
  if (isRecord(args)) {
    const queries = args["queries"];
    if (Array.isArray(queries) && typeof queries[0] === "string") return queries[0];
  }
  return undefined;
}
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What the live summary chip shows for an event, and how to truncate it. */
export function liveChipContent(part: ChatPart): LiveChipContent {
  if (part.type === "thinking") return { text: flatten(part.text), mode: "tail", style: "prose" };
  if (part.type === "toolResult") return { text: flatten(part.text), mode: "right", style: "prose" };
  if (part.type === "toolCall") return { text: flatten(part.summary), mode: "right", style: "prose" };
  if (part.type === "toolExecution") {
    const path = getString(part.args, "path") ?? getString(part.args, "file_path");
    if (path !== undefined && path !== "") return { text: fileName(path), mode: "mid", style: "mono" };
    const command = getString(part.args, "command");
    if (command !== undefined && command !== "") return { text: summarizeBashCommand(command), mode: "mid", style: "mono" };
    const code = getString(part.args, "code");
    if (code !== undefined && code !== "") return { text: summarizeCodeLine(code), mode: "mid", style: "code" };
    if (/screenshot/i.test(part.toolName)) return { text: CAMERA, mode: "pic", style: "prose" };
    if (part.toolName === "web_search") {
      const query = firstQuery(part.args);
      if (query !== undefined) return { text: flatten(query), mode: "right", style: "prose" };
    }
    return { text: flatten(part.summary), mode: "right", style: "prose" };
  }
  return { text: "", mode: "right", style: "prose" };
}

/**
 * Approximate advance width per character for the monospace chip styles, in px.
 * Monospace fonts are ~0.6em wide, so a character count is an accurate width
 * estimate without any layout measurement. Prose is not truncated here (CSS
 * elides it), so its value is unused.
 */
const CHAR_PX: Readonly<Record<LiveChipStyle, number>> = {
  mono: 7.25, // ~0.6em at 12px
  code: 6.65, // ~0.6em at 11px
  prose: 6.5,
};

/** Approximate px available for the chip's text (icon + divider + padding subtracted). */
export const LIVE_CHIP_TEXT_PX = 200;

function midTruncate(text: string, keep: number): string {
  if (text.length <= keep) return text;
  const budget = keep - 1;
  const head = Math.ceil(budget * 0.6);
  const tail = budget - head;
  return text.slice(0, head) + MID + text.slice(text.length - tail);
}

/**
 * Truncate the chip text. Only `mid` (monospace command/path/code) truncates
 * here, by character count against the font's fixed advance width — no canvas
 * or layout measurement. `right` prose elides with a native CSS ellipsis,
 * `tail` thinking is left-clipped by CSS, and `pic` is a glyph.
 */
export function fitLiveChipText(content: LiveChipContent, availPx: number = LIVE_CHIP_TEXT_PX): string {
  if (content.mode !== "mid") return content.text;
  const budget = Math.max(4, Math.floor(availPx / CHAR_PX[content.style]));
  return midTruncate(content.text, budget);
}
