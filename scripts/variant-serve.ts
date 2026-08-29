#!/usr/bin/env tsx
// Runs a variant in the foreground: `npm run variant:serve <name>`.
//
// A variant is a second PI WEB with its own state, port and identity, so that
// a browser installs it as an app of its own and nothing it does reaches
// production's projects or transcripts. Unlike `pi-web start`, which manages
// installed services, this is a process you watch: it stops when you stop it.
//
//   npm run variant:serve preview                       # keep existing state
//   npm run variant:serve preview -- --copy-from prod    # create it from production
//   npm run variant:serve preview -- --overwrite-from blank  # throw it away and start empty
//   npm run variant:serve preview -- --open              # open its window too
//   npm run variant:serve preview -- --open-in chrome    # ...in a particular browser

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { WEB_APP_MANIFEST_PATH, webAppIdentity } from "../src/shared/webAppIdentity.js";
import {
  applicationCandidates,
  browserAppName,
  openCommand,
  parseOpenBrowser,
  startUrlMatchesInstance,
  type OpenBrowser,
} from "../src/variants/variantOpen.js";
import { apiPortFor, parseVariantConfig, variantConfigPath, variantEnvironment, type VariantConfig } from "../src/variants/variantConfig.js";
import { parseVariantSource, sourceRoots, variantRoots, type VariantSource } from "../src/variants/variantPaths.js";
import { parseProcessList, pidsHoldingDataDir, PROCESS_LIST_COMMAND } from "../src/variants/variantProcessSweep.js";
import { ensureVariantState } from "../src/variants/variantState.js";

interface Invocation {
  readonly name: string;
  readonly source: VariantSource;
  readonly overwrite: boolean;
  /** Whether to open a window once the variant is up. */
  readonly open: boolean;
  readonly openIn: OpenBrowser;
}

function parseInvocation(argv: readonly string[]): Invocation {
  const [name, ...rest] = argv;
  if (name === undefined) throw new Error("Usage: npm run variant:serve <name> [-- --copy-from <source> | --overwrite-from <source>]");
  let source: VariantSource = { kind: "blank" };
  let overwrite = false;
  let chosen = false;
  let open = false;
  let openIn: OpenBrowser = { kind: "default" };
  for (let at = 0; at < rest.length; at += 1) {
    const flag = rest[at];
    const value = rest[at + 1];
    if (flag === "--open") {
      open = true;
      continue;
    }
    if (flag === "--open-in") {
      if (value === undefined) throw new Error("--open-in needs a browser: default, safari, chrome, or an application name");
      openIn = parseOpenBrowser(value);
      open = true;
      at += 1;
      continue;
    }
    if (flag !== "--copy-from" && flag !== "--overwrite-from") throw new Error(`Unknown option: ${String(flag)}`);
    if (chosen) throw new Error("Give only one of --copy-from and --overwrite-from");
    if (value === undefined) throw new Error(`${flag} needs a source: prod, blank, or another variant's name`);
    source = parseVariantSource(value);
    overwrite = flag === "--overwrite-from";
    chosen = true;
    at += 1;
  }
  return { name, source, overwrite, open, openIn };
}

function readConfig(name: string): VariantConfig {
  const path = variantConfigPath(name);
  if (!existsSync(path)) {
    throw new Error(`${name} has no settings at ${path}. Create them with: npm run variant:create ${name}`);
  }
  return parseVariantConfig(JSON.parse(readFileSync(path, "utf8")), path);
}

async function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => { resolve(false); });
    probe.listen(port, "127.0.0.1", () => { probe.close(() => { resolve(true); }); });
  });
}

const children = new Set<ChildProcess>();
let stopping = false;

/**
 * Stops a child and anything it started. `tsx` and `npm` run the real process
 * as a grandchild, so signalling the child alone leaves a session daemon or a
 * dev server holding the port and the socket; each child leads its own process
 * group so that one signal reaches the whole tree.
 */
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Already gone; nothing to stop.
    }
  }
}

function stopChildren(): void {
  stopping = true;
  const remaining = [...children];
  for (const child of remaining) signalGroup(child, "SIGTERM");
  // Anything still up after the grace period is taken down outright, so that a
  // stopped variant never leaves its port or its daemon behind.
  setTimeout(() => {
    for (const child of remaining) {
      if (child.exitCode === null && child.signalCode === null) signalGroup(child, "SIGKILL");
    }
  }, 4000).unref();
}

function start(label: string, command: string, args: readonly string[], env: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(command, [...args], { stdio: ["ignore", "inherit", "inherit"], env, detached: true });
  children.add(child);
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (stopping) return;
    console.error(`[variant] ${label} exited (code ${String(code)}, signal ${String(signal)}); stopping the rest.`);
    stopChildren();
    process.exitCode = 1;
  });
  return child;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(what: string, ready: () => Promise<boolean> | boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await ready()) return;
    if (stopping) throw new Error(`Stopped while waiting for ${what}`);
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** Whether a process is still there to signal. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Stops anything left over from an earlier run of this variant. Without it a
 * leftover session daemon still owns the socket and a leftover dev server still
 * holds the port, and the run fails with a port clash that names no cause.
 */
async function sweepLeftovers(name: string, dataDir: string): Promise<void> {
  const [command = "ps", ...listArgs] = PROCESS_LIST_COMMAND;
  const listing = spawnSync(command, listArgs, { encoding: "utf8" });
  if (listing.status !== 0 || typeof listing.stdout !== "string") return;
  const leftovers = pidsHoldingDataDir(parseProcessList(listing.stdout), dataDir, [process.pid, process.ppid]);
  if (leftovers.length === 0) return;

  console.log(`[variant] ${name}: stopping ${String(leftovers.length)} process(es) left from an earlier run: ${leftovers.join(", ")}`);
  for (const pid of leftovers) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Gone between listing and signalling.
    }
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && leftovers.some(isAlive)) await sleep(200);
  for (const pid of leftovers.filter(isAlive)) {
    console.log(`[variant] ${name}: ${String(pid)} ignored SIGTERM; killing it`);
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone in the meantime.
    }
  }
}

async function main(): Promise<void> {
  const invocation = parseInvocation(process.argv.slice(2));
  const config = readConfig(invocation.name);
  const roots = variantRoots(invocation.name);
  const apiPort = apiPortFor(config);

  const outcome = ensureVariantState({
    roots,
    source: sourceRoots(invocation.source),
    overwrite: invocation.overwrite,
  });
  console.log(`[variant] ${invocation.name}: state ${outcome} at ${roots.root}`);

  await sweepLeftovers(invocation.name, roots.dataDir);

  for (const port of config.hotReload ? [config.port, apiPort] : [config.port]) {
    if (!(await portIsFree(port))) throw new Error(`Port ${String(port)} is already in use; ${invocation.name} cannot start.`);
  }

  // The icon masks are a build product, and a variant may be the first thing
  // run in a fresh checkout.
  spawnSync("npm", ["run", "build:app-icons"], { stdio: "inherit" });

  const env: NodeJS.ProcessEnv = { ...process.env, ...variantEnvironment(invocation.name, config, roots), NO_COLOR: "1" };
  const tsx = join(process.cwd(), "node_modules", ".bin", "tsx");
  const vite = join(process.cwd(), "node_modules", ".bin", "vite");

  // Every way this process can be asked to go, plus its own exit, takes the
  // children with it. SIGKILL cannot be caught; the sweep above covers that.
  process.once("SIGINT", () => { stopChildren(); });
  process.once("SIGTERM", () => { stopChildren(); });
  process.once("SIGHUP", () => { stopChildren(); });
  process.once("exit", () => { stopChildren(); });

  start("sessiond", tsx, ["src/server/sessiond.ts"], env);
  await waitFor("the session daemon's socket", () => existsSync(join(roots.dataDir, "sessiond.sock")), 30_000);

  start("api", tsx, config.hotReload ? ["watch", "src/server/index.ts"] : ["src/server/index.ts"], env);
  await waitFor(`the API on ${String(apiPort)}`, async () => !(await portIsFree(apiPort)), 30_000);

  if (config.hotReload) {
    if (!existsSync(vite)) throw new Error("--hotReload needs a checkout: vite is a development dependency and is not installed here.");
    start("vite", vite, ["--host", "127.0.0.1", "--port", String(config.port), "--strictPort"], env);
    await waitFor(`vite on ${String(config.port)}`, async () => !(await portIsFree(config.port)), 30_000);
  }

  const url = `http://127.0.0.1:${String(config.port)}/`;
  if (invocation.open) await openWindow(invocation, roots.root, url);

  console.log(`[variant] ${invocation.name} is at ${url}`);
  console.log(`[variant]   data ${roots.dataDir}`);
  console.log(`[variant]   agent ${roots.agentDir}`);
  console.log(`[variant]   config ${roots.configFile}`);
  console.log("[variant] Press Ctrl-C to stop.");
}

/**
 * The name this instance says it installs as. Read from the running server
 * rather than recomputed here, so the app looked for is the app the manifest
 * would produce, whatever set the name.
 */
async function installedAppName(url: string, variant: string): Promise<string> {
  try {
    const response = await fetch(new URL(WEB_APP_MANIFEST_PATH, url));
    const manifest: unknown = await response.json();
    if (typeof manifest === "object" && manifest !== null && "short_name" in manifest) {
      const shortName = (manifest as { short_name?: unknown }).short_name;
      if (typeof shortName === "string" && shortName !== "") return shortName;
    }
  } catch {
    // Unreachable or unreadable: fall back to the name this instance would
    // have been given, which is what the manifest is built from anyway.
  }
  return webAppIdentity({ variant }).shortName;
}

/** The address an installed web app was installed from, as its bundle records it. */
function installedStartUrl(appPath: string): string | undefined {
  const plist = join(appPath, "Contents", "Info.plist");
  if (!existsSync(plist)) return undefined;
  const read = spawnSync("plutil", ["-extract", "Manifest.start_url", "raw", "-o", "-", plist], { encoding: "utf8" });
  if (read.status !== 0 || typeof read.stdout !== "string") return undefined;
  const value = read.stdout.trim();
  return value === "" ? undefined : value;
}

/**
 * Opens the variant's window: its installed web app when one exists, and
 * otherwise as much of that as the chosen browser gives. Detached and
 * unwatched, since closing the window should not stop the variant.
 */
async function openWindow(invocation: Invocation, variantRoot: string, url: string): Promise<void> {
  const home = homedir();
  const found = (name: string | undefined): string | undefined =>
    name === undefined ? undefined : applicationCandidates(name, home).find((path) => existsSync(path));
  // Only an app installed from this instance's own address: a variant's port
  // may have changed since, and an app carrying the old one opens a window
  // onto a server that is not there.
  const namedApp = found(await installedAppName(url, invocation.name));
  const installedApp = namedApp !== undefined && startUrlMatchesInstance(installedStartUrl(namedApp), url) ? namedApp : undefined;
  if (namedApp !== undefined && installedApp === undefined) {
    console.log(`[variant] ${invocation.name}: ${namedApp} was installed from ${String(installedStartUrl(namedApp))}, not ${url}; using a browser instead`);
  }
  const browserApp = found(browserAppName(invocation.openIn));
  const chromeBinary = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    `${home}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
  ].find((path) => existsSync(path));
  const plan = openCommand({
    browser: invocation.openIn,
    url,
    ...(installedApp === undefined ? {} : { installedApp }),
    ...(browserApp === undefined ? {} : { browserApp }),
    ...(chromeBinary === undefined ? {} : { chromeBinary, chromeProfileDir: join(variantRoot, "chrome-profile") }),
  });
  console.log(`[variant] ${invocation.name}: opening ${plan.describes}`);
  const child = spawn(plan.command, [...plan.args], { stdio: "ignore", detached: true });
  child.unref();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  stopChildren();
  process.exitCode = 1;
});
