/**
 * Finding a variant's leftover processes.
 *
 * A variant's launcher stops what it started, but it cannot promise to run at
 * all: killed outright, or signalled through the `tsx` wrapper rather than the
 * process holding the handler, it leaves a session daemon or a dev server
 * behind. Those hold the variant's socket and its port, so the next run finds
 * them rather than starting cleanly.
 *
 * A leftover is recognised by the state it was pointed at, which is exact:
 * every process of one variant carries that variant's data directory in its
 * environment, and no other instance ever carries the same value.
 */

/** The environment key that names which instance a process belongs to. */
const DATA_DIR_KEY = "PI_WEB_DATA_DIR";

export interface RunningProcess {
  readonly pid: number;
  /** The process's command line with its environment, as `ps eww` prints it. */
  readonly commandLine: string;
}

/** The command that lists every process of this user with its environment. */
export const PROCESS_LIST_COMMAND = ["ps", "eww", "-A", "-o", "pid=,command="] as const;

/** Reads that listing: a pid, then the command line and environment. */
export function parseProcessList(output: string): RunningProcess[] {
  const processes: RunningProcess[] = [];
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match === null) continue;
    const [, pid = "", commandLine = ""] = match;
    processes.push({ pid: Number(pid), commandLine });
  }
  return processes;
}

/**
 * The processes pointed at this data directory, excluding the caller and its
 * own children. The match is on the whole value, so `~/.pi-web` never matches
 * `~/.pi-web-variants/preview/pi-web-data`, and two variants never match each
 * other.
 */
export function pidsHoldingDataDir(processes: readonly RunningProcess[], dataDir: string, exclude: readonly number[] = []): number[] {
  const excluded = new Set(exclude);
  const marker = `${DATA_DIR_KEY}=${dataDir}`;
  return processes
    .filter((process) => !excluded.has(process.pid))
    .filter((process) => holdsValue(process.commandLine, marker))
    .map((process) => process.pid);
}

/**
 * Whether the listing contains the marker as a whole environment value rather
 * than as the prefix of a longer path.
 */
function holdsValue(commandLine: string, marker: string): boolean {
  let at = commandLine.indexOf(marker);
  while (at !== -1) {
    const before = at === 0 ? " " : commandLine.charAt(at - 1);
    const after = commandLine.charAt(at + marker.length);
    if ((before === " " || before === "\t") && (after === "" || after === " " || after === "\t")) return true;
    at = commandLine.indexOf(marker, at + 1);
  }
  return false;
}
