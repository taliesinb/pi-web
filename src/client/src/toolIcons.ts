import table from "./toolIcons.json";

import safariUrl from "./icons/safari.svg";
import chromeUrl from "./icons/chrome.svg";
import wolframUrl from "./icons/wolfram.svg";
import langJavascriptUrl from "./icons/lang-javascript.svg";
import langTypescriptUrl from "./icons/lang-typescript.svg";
import langPythonUrl from "./icons/lang-python.svg";
import langShellUrl from "./icons/lang-shell.svg";
import langRubyUrl from "./icons/lang-ruby.svg";
import langGoUrl from "./icons/lang-go.svg";
import langRustUrl from "./icons/lang-rust.svg";
import langPhpUrl from "./icons/lang-php.svg";
import langPerlUrl from "./icons/lang-perl.svg";
import langRUrl from "./icons/lang-r.svg";
import langElixirUrl from "./icons/lang-elixir.svg";
import langCsharpUrl from "./icons/lang-csharp.svg";

/**
 * Tool/event icon resolution.
 *
 * `toolIcons.json` is the source of truth for icon rules. A rule key is one of:
 *   - `"tool"`            exact tool name
 *   - `"prefix_"`         prefix rule (key ends with `_`); matches any tool with that prefix
 *   - `"tool?arg=value"`  literal argument match; fires only when the argument equals value
 * Rule values are a plain emoji glyph, or `"svg:<name>"` referencing a named SVG
 * asset. An `svg:lang-*` logo that is a single dark colour is tinted (see TINT)
 * so it stays legible; other logos render in their own colours.
 *
 * ctx_execute language rules (`ctx_execute?language=python` -> the python logo)
 * are generated from the available `lang-*` assets rather than listed by hand.
 */

/** Named SVG assets referenced by `svg:<name>` icon rules. */
const ASSETS: Readonly<Record<string, string>> = {
  safari: safariUrl,
  chrome: chromeUrl,
  wolfram: wolframUrl,
  "lang-javascript": langJavascriptUrl,
  "lang-typescript": langTypescriptUrl,
  "lang-python": langPythonUrl,
  "lang-shell": langShellUrl,
  "lang-ruby": langRubyUrl,
  "lang-go": langGoUrl,
  "lang-rust": langRustUrl,
  "lang-php": langPhpUrl,
  "lang-perl": langPerlUrl,
  "lang-r": langRUrl,
  "lang-elixir": langElixirUrl,
  "lang-csharp": langCsharpUrl,
};

/** Mono/dark logos that would vanish on the dark chip, tinted to a legible colour. */
const TINT: Readonly<Record<string, string>> = {
  "lang-rust": "#f0863b",
  "lang-perl": "#9aa7d8",
};

/** Tools whose icon is chosen by their `language` argument. */
const CODE_TOOLS: readonly string[] = ["ctx_execute", "ctx_execute_file"];

/** Languages with a brand logo asset, derived from the `lang-*` asset names. */
const LANGUAGES: readonly string[] = Object.keys(ASSETS)
  .filter((name) => name.startsWith("lang-"))
  .map((name) => name.slice("lang-".length));

const DEFAULT_FALLBACK = "\ud83d\udd27";

/** A resolved icon: an emoji glyph, a colour SVG, or a tinted mono SVG. */
export type ToolIcon =
  | { readonly kind: "emoji"; readonly glyph: string }
  | { readonly kind: "image"; readonly url: string }
  | { readonly kind: "tinted"; readonly url: string; readonly color: string };

interface IconRule {
  readonly tool: string;
  readonly prefix: boolean;
  readonly argName?: string;
  readonly argValue?: string;
  readonly value: string;
}

function parseRule(key: string, value: string): IconRule {
  const q = key.indexOf("?");
  if (q < 0) return { tool: key, prefix: key.endsWith("_"), value };
  const tool = key.slice(0, q);
  const argExpr = key.slice(q + 1);
  const eq = argExpr.indexOf("=");
  if (eq < 0) return { tool, prefix: tool.endsWith("_"), argName: argExpr, value };
  return { tool, prefix: tool.endsWith("_"), argName: argExpr.slice(0, eq), argValue: argExpr.slice(eq + 1), value };
}

function buildRules(): IconRule[] {
  const rules = Object.entries(table).map(([key, value]) => parseRule(key, value));
  for (const tool of CODE_TOOLS) {
    for (const language of LANGUAGES) {
      rules.push({ tool, prefix: false, argName: "language", argValue: language, value: `svg:lang-${language}` });
    }
  }
  return rules;
}

const RULES: readonly IconRule[] = buildRules();

/** The leading command name of a shell command line (basename of the first token). */
export function leadingCommand(command: string): string {
  const first = command.trim().split(/\s+/)[0] ?? "";
  const segments = first.split("/");
  return segments[segments.length - 1] ?? first;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The argument values an icon rule can match against (`language`, `cmd`). */
function matchValues(args: unknown): Record<string, string> {
  const values: Record<string, string> = {};
  if (!isRecord(args)) return values;
  const language = args["language"];
  if (typeof language === "string" && language !== "") values["language"] = language;
  const command = args["command"];
  if (typeof command === "string" && command.trim() !== "") values["cmd"] = leadingCommand(command);
  return values;
}

/** Map a rule value to an icon, or `undefined` if it should be skipped (empty, missing asset). */
function toIcon(value: string): ToolIcon | undefined {
  if (value === "") return undefined;
  if (!value.startsWith("svg:")) return { kind: "emoji", glyph: value };
  const name = value.slice("svg:".length);
  const url = ASSETS[name];
  if (url === undefined) return undefined;
  const color = TINT[name];
  return color === undefined ? { kind: "image", url } : { kind: "tinted", url, color };
}

function ruleMatches(rule: IconRule, toolName: string, values: Record<string, string>): boolean {
  const toolOk = rule.prefix ? toolName.startsWith(rule.tool) : toolName === rule.tool;
  if (!toolOk) return false;
  if (rule.argName === undefined) return true;
  const actual = values[rule.argName];
  if (actual === undefined) return false;
  return rule.argValue === undefined || actual === rule.argValue;
}

/** An argument match beats a plain tool; an exact tool beats a prefix; longer prefixes win. */
function ruleScore(rule: IconRule): number {
  const argScore = rule.argName === undefined ? 0 : rule.argValue === undefined ? 60 : 100;
  return argScore + (rule.prefix ? rule.tool.length : 50);
}

/**
 * The icon for a tool/event. `args` are the tool-call arguments, used for
 * argument-keyed rules (a bash command's leading name, ctx_execute's language).
 */
export function resolveToolIcon(toolName: string, args?: unknown): ToolIcon {
  const values = matchValues(args);
  let best: ToolIcon | undefined;
  let bestScore = -1;
  for (const rule of RULES) {
    const score = ruleScore(rule);
    if (score <= bestScore) continue;
    if (!ruleMatches(rule, toolName, values)) continue;
    const icon = toIcon(rule.value);
    if (icon === undefined) continue;
    best = icon;
    bestScore = score;
  }
  return best ?? { kind: "emoji", glyph: DEFAULT_FALLBACK };
}

/** The icon for a reasoning (thinking) event. */
export function thinkingIcon(): ToolIcon {
  return resolveToolIcon("thinking");
}
