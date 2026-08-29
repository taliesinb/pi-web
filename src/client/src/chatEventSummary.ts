import { leadingCommand } from "./toolIcons";

/**
 * Single-line summaries for the live summary chip's right-hand side.
 *
 * These reduce a value to a compact one-liner (dropping detail); the component
 * then measures and truncates it to the chip width with the appropriate ellipsis.
 */

const MID = "\u22ef";

const OPERATOR = /^(\|\||&&|;|\||<|>>|>)$/;

/** A redirect operand keeps a leading marker when it referenced a directory. */
function redirectTarget(token: string): string {
  const base = token.split("/").pop() ?? token;
  return token.includes("/") ? MID + "/" + base : base;
}

/**
 * Summarize a shell command line to its command names and operators, dropping
 * arguments: `echo hi | nc host 22 | grep OK` -> `echo | nc | grep`.
 */
export function summarizeBashCommand(command: string): string {
  const parts = command.trim().split(/\s*(\|\||&&|;|\||<|>>|>)\s*/).filter((p) => p !== "");
  const out: string[] = [];
  for (const part of parts) {
    if (OPERATOR.test(part)) {
      out.push(part);
      continue;
    }
    const token = part.trim().split(/\s+/)[0] ?? "";
    if (token === "") continue;
    const previous = out[out.length - 1];
    out.push(previous === "<" || previous === ">" || previous === ">>" ? redirectTarget(token) : leadingCommand(token));
  }
  return out.join(" ").replace(/ ; /g, "; ");
}

/**
 * Flatten executed code to a single line, dropping comments and collapsing long
 * bracketed bodies to `{ ... }`, for the live chip. The multi-line detail view
 * uses its own builder.
 */
export function summarizeCodeLine(code: string): string {
  let s = code.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)#.*$/gm, "$1");
  s = s.replace(/\s+/g, " ").trim();
  for (let pass = 0; pass < 6 && s.length > 40; pass++) {
    let next = s.replace(/\{[^{}]{6,}\}/, "{" + MID + "}");
    if (next === s) next = s.replace(/\([^()]{10,}\)/, "(" + MID + ")");
    if (next === s) break;
    s = next;
  }
  return s;
}

/** The file name of a path (its final segment). */
export function fileName(path: string): string {
  return path.split("/").filter((p) => p !== "").pop() ?? path;
}

/** Prettify a namespaced sub-tool name: `safari_list_tabs` -> `list tabs`. */
export function prettifySubtool(toolName: string): string {
  const underscore = toolName.indexOf("_");
  const rest = underscore < 0 ? toolName : toolName.slice(underscore + 1);
  return rest.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
}
