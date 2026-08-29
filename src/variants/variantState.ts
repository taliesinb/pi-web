/**
 * Creating a variant's state from another instance's.
 *
 * A variant starts as a copy, so it opens on the projects and transcripts you
 * already have while writing to none of them. The copy is taken with the
 * filesystem's own cloning where there is any (APFS and reflink filesystems
 * make it near-free), and a few entries are left behind or rewritten because
 * copying them verbatim would point the variant back at what it came from.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isJsonObject } from "./variantConfig.js";
import { assertRemovableVariantRoot, type InstanceRoots, type VariantPathOptions, type VariantRoots } from "./variantPaths.js";

/**
 * Entries of a data directory a variant must not inherit.
 *
 * The socket is a live endpoint and cannot be copied at all; the owner file
 * names the running daemon's pid and socket, and a stale copy of it is exactly
 * what the ownership check exists to shout about; logs and archives belong to
 * the instance that wrote them.
 */
export const UNCOPIED_DATA_ENTRIES: readonly string[] = [
  "sessiond.sock",
  "sessiond-owner.json",
  "logs",
  "archived-sessions",
  "archived-sessions.json",
];

/** Whether an entry of a data directory is carried into a variant. */
export function copiesIntoVariant(entry: string): boolean {
  return !UNCOPIED_DATA_ENTRIES.includes(entry);
}

/** What a variant's state was found or made to be. */
export type VariantStateOutcome = "kept" | "created" | "recreated";

export interface EnsureVariantStateOptions {
  readonly roots: VariantRoots;
  /** Where the state is copied from; absent means an empty instance. */
  readonly source: InstanceRoots | undefined;
  /** Whether an existing directory is replaced rather than reused. */
  readonly overwrite: boolean;
  /** Home and environment, for the deletion guard; the real ones by default. */
  readonly paths?: VariantPathOptions;
}

/**
 * The variant's state, ready to run: kept as it stands, or made from the
 * source. Replacing is a delete then a create, so a failure part way through
 * leaves a directory that the next run replaces rather than one that half
 * belongs to two instances.
 */
export function ensureVariantState(options: EnsureVariantStateOptions): VariantStateOutcome {
  const { roots, source, overwrite } = options;
  const exists = existsSync(roots.root);
  if (exists && !overwrite) return "kept";
  if (exists) {
    // The only deletion this feature performs, gated on the path being one
    // variant's own directory and nothing else.
    assertRemovableVariantRoot(roots, options.paths ?? {});
    rmSync(roots.root, { recursive: true, force: true });
  }

  mkdirSync(dirname(roots.configFile), { recursive: true });
  mkdirSync(roots.dataDir, { recursive: true });
  mkdirSync(roots.agentDir, { recursive: true });

  if (source !== undefined) {
    if (existsSync(source.configFile)) cloneEntry(source.configFile, roots.configFile);
    copyDirectoryInto(source.dataDir, roots.dataDir, copiesIntoVariant);
    copyDirectoryInto(source.agentDir, roots.agentDir);
  }
  if (!existsSync(roots.configFile)) writeFileSync(roots.configFile, "{}\n", "utf8");
  detachInheritedSessionDir(roots.agentDir);
  return exists ? "recreated" : "created";
}

/**
 * Copies a directory's contents into an existing directory, entry by entry.
 * Entry by entry rather than whole: `cp` copies a directory *into* a
 * destination that already exists, which would bury the state one level down,
 * and the data directory has entries that must be left behind anyway.
 */
function copyDirectoryInto(from: string, to: string, include: (entry: string) => boolean = () => true): void {
  if (!existsSync(from)) return;
  for (const entry of readdirSync(from)) {
    if (!include(entry)) continue;
    cloneEntry(join(from, entry), join(to, entry));
  }
}

/**
 * pi's `settings.json` may carry an absolute `sessionDir`, which wins over the
 * agent directory. Inherited unchanged, a variant would write its sessions
 * back into the directory it was copied from, which is the one thing a variant
 * exists to avoid.
 */
function detachInheritedSessionDir(agentDir: string): void {
  const settingsPath = join(agentDir, "settings.json");
  if (!existsSync(settingsPath)) return;
  const parsed: unknown = JSON.parse(readFileSync(settingsPath, "utf8"));
  if (!isJsonObject(parsed)) return;
  const settings = parsed;
  if (settings["sessionDir"] === undefined) return;
  delete settings["sessionDir"];
  writeFileSync(settingsPath, `${JSON.stringify(settings, undefined, 2)}\n`, "utf8");
}

/**
 * A copy that shares storage where the filesystem allows it: `cp -c` clones on
 * APFS, `--reflink=auto` on btrfs and XFS, and both fall back to a plain copy
 * elsewhere. Node's own `cp` is the last resort, for platforms with no `cp` at
 * all.
 */
function cloneEntry(from: string, to: string): void {
  const args = process.platform === "darwin" ? ["-cR", from, to] : ["-a", "--reflink=auto", from, to];
  const result = spawnSync("cp", args, { stdio: "ignore" });
  if (result.status === 0) return;
  cpSync(from, to, { recursive: true, force: true });
}
