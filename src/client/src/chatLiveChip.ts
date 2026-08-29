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
const END = "\u2026";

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

const FONTS: Readonly<Record<LiveChipStyle, string>> = {
  mono: "12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  code: '11px "SF Mono", "Roboto Mono", ui-monospace, Menlo, monospace',
  prose: "12px system-ui, sans-serif",
};

/** Approximate px available for the chip's text (icon + divider + padding subtracted). */
export const LIVE_CHIP_TEXT_PX = 200;

const measurer: CanvasRenderingContext2D | null = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
function measure(text: string, font: string): number {
  if (measurer === null) return text.length * 7;
  measurer.font = font;
  return measurer.measureText(text).width;
}

function midTruncate(text: string, keep: number): string {
  if (text.length <= keep) return text;
  const budget = keep - 1;
  const head = Math.ceil(budget * 0.6);
  const tail = budget - head;
  return text.slice(0, head) + MID + text.slice(text.length - tail);
}

/**
 * Truncate the chip text to fit `px`. `pic`/`tail` are returned unchanged (the
 * camera glyph, and the tail-window which the CSS right-clips); `mid` uses an
 * interior ellipsis (commands, paths, code) and `right` a trailing one (prose).
 */
export function fitLiveChipText(content: LiveChipContent, px: number = LIVE_CHIP_TEXT_PX): string {
  if (content.mode === "pic" || content.mode === "tail") return content.text;
  const font = FONTS[content.style];
  const text = content.text;
  if (measure(text, font) <= px) return text;
  if (content.mode === "right") {
    let lo = 0;
    let hi = text.length;
    let best = END;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const candidate = text.slice(0, mid) + END;
      if (measure(candidate, font) <= px) { best = candidate; lo = mid + 1; } else hi = mid - 1;
    }
    return best;
  }
  let lo = 1;
  let hi = text.length;
  let best = MID;
  while (lo <= hi) {
    const keep = (lo + hi) >> 1;
    const candidate = midTruncate(text, keep);
    if (measure(candidate, font) <= px) { best = candidate; lo = keep + 1; } else hi = keep - 1;
  }
  return best;
}
