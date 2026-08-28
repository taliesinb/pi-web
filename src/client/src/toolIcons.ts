import table from "./toolIcons.json";

/**
 * Tool-name (or tool-id) to emoji mapping for the event-chip summary row.
 *
 * The source of truth is `toolIcons.json` in this directory. A key mapped to an
 * empty string uses the `default` glyph; a missing key also falls back to
 * `default`. `thinking` is the glyph for reasoning events, not a tool.
 */
const icons: Record<string, string> = table;

const FALLBACK_DEFAULT = "🔧";
const FALLBACK_THINKING = "💡";

function resolve(key: string, fallback: string): string {
  const value = icons[key];
  return value === undefined || value === "" ? fallback : value;
}

/** The emoji for a tool, by name/id. Empty or unknown names use the default glyph. */
export function toolEmoji(toolName: string): string {
  const value = icons[toolName];
  if (value !== undefined && value !== "") return value;
  return resolve("default", FALLBACK_DEFAULT);
}

/** The emoji for a reasoning (thinking) event. */
export function thinkingEmoji(): string {
  return resolve("thinking", FALLBACK_THINKING);
}
