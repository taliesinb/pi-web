#!/usr/bin/env node
// Persistent, isolated PI WEB preview for driving the UI in a real browser.
//
// Spins up a *separate* PI WEB instance (own data dir, socket, agent dir, ports)
// seeded with fake on-disk session transcripts (no live pi session), then stays
// running so a browser (Chrome/Safari MCP) can automate and screenshot it.
//
//   node scripts/preview-ui.mjs            # free ports, prints PREVIEW_URL=...
//   node scripts/preview-ui.mjs --keep     # keep the temp workspace on exit
//
// Stop with SIGINT/SIGTERM; children and the temp workspace are cleaned up.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildTranscripts } from "./preview-transcripts.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..");
const keepTemp = process.argv.includes("--keep");

const tempRoot = await mkdtemp(join(tmpdir(), "pi-web-preview-"));
const children = new Set();
let cleanedUp = false;

async function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  for (const child of children) {
    try { child.kill("SIGTERM"); } catch { /* already gone */ }
  }
  if (!keepTemp) await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
}
process.once("SIGINT", () => { void cleanup().finally(() => process.exit(130)); });
process.once("SIGTERM", () => { void cleanup().finally(() => process.exit(143)); });

async function main() {
  const dataDir = join(tempRoot, "pi-web-data");
  const configPath = join(tempRoot, "config.json");
  const sessionDir = join(tempRoot, "sessions");
  const agentDir = join(tempRoot, "pi-agent");
  const projectDir = join(tempRoot, "demo-project");
  const logsDir = join(tempRoot, "logs");
  const projectsFile = join(dataDir, "projects.json");
  const socketPath = join(dataDir, "sessiond.sock");
  await Promise.all([
    mkdir(dataDir, { recursive: true }),
    mkdir(sessionDir, { recursive: true }),
    mkdir(agentDir, { recursive: true }),
    mkdir(join(projectDir, "src"), { recursive: true }),
    mkdir(logsDir, { recursive: true }),
  ]);

  const projectId = "preview-project";
  const workspaceId = createHash("sha1").update(`${projectId}:${projectDir}`).digest("hex").slice(0, 12);
  await writeFile(join(projectDir, "README.md"), "# preview project\n", "utf8");
  await writeFile(join(projectDir, "src", "config.ts"), "export const retry = { attempts: 3 };\n", "utf8");
  await writeJson(projectsFile, { projects: [{ id: projectId, name: "preview", path: projectDir, createdAt: new Date().toISOString() }] });
  await writeJson(configPath, { host: "127.0.0.1", allowedHosts: true });

  const transcripts = buildTranscripts(projectDir);
  for (const transcript of transcripts) {
    const file = join(sessionDir, `${transcript.timestamp.replaceAll(":", "-")}_${transcript.sessionId}.jsonl`);
    await writeFile(file, transcript.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n", "utf8");
  }
  const primary = transcripts[0];

  // Isolate from the hosting PI WEB instance: drop inherited PI_WEB_* / agent env,
  // then set our own so the child processes own a separate instance.
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("PI_WEB_") || key.startsWith("PI_CODING_AGENT_")) delete env[key];
  }
  const apiPort = await getFreePort();
  const clientPort = await getFreePort();
  Object.assign(env, {
    PI_WEB_DATA_DIR: dataDir,
    PI_WEB_CONFIG: configPath,
    PI_WEB_PROJECTS_FILE: projectsFile,
    PI_WEB_SESSIOND_SOCKET: socketPath,
    PI_WEB_HOST: "127.0.0.1",
    PI_WEB_PORT: String(apiPort),
    PI_WEB_ALLOWED_HOSTS: "true",
    PI_CODING_AGENT_DIR: agentDir,
    PI_CODING_AGENT_SESSION_DIR: sessionDir,
    PI_OFFLINE: "1",
    NO_COLOR: "1",
  });

  const tsxBin = join(REPO_ROOT, "node_modules", ".bin", "tsx");
  const viteBin = join(REPO_ROOT, "node_modules", ".bin", "vite");

  startChild("sessiond", tsxBin, ["src/server/sessiond.ts"], env, logsDir);
  await waitForFile(socketPath, 15_000);
  startChild("api", tsxBin, ["src/server/index.ts"], env, logsDir);
  await waitForHttp(`http://127.0.0.1:${apiPort}/api/projects`, 20_000);
  startChild("vite", viteBin, ["--host", "127.0.0.1", "--port", String(clientPort), "--strictPort", "true"], env, logsDir);
  await waitForHttp(`http://127.0.0.1:${clientPort}/`, 30_000);

  const url = new URL(`http://127.0.0.1:${clientPort}/`);
  url.searchParams.set("project", projectId);
  url.searchParams.set("workspace", workspaceId);
  url.searchParams.set("session", primary.sessionId);
  url.searchParams.set("view", "chat");
  url.searchParams.set("fullscreen", "1");

  console.log(`PREVIEW_URL=${url.href}`);
  console.log(`PREVIEW_CLIENT_PORT=${clientPort}`);
  console.log(`PREVIEW_API_PORT=${apiPort}`);
  console.log(`PREVIEW_TEMP=${tempRoot}`);
  console.log("Sessions:");
  for (const transcript of transcripts) {
    const sessionUrl = new URL(url.href);
    sessionUrl.searchParams.set("session", transcript.sessionId);
    console.log(`  ${transcript.name}: ${sessionUrl.href}`);
  }
  console.log("Preview ready. Press Ctrl-C to stop.");
}

function startChild(name, command, childArgs, env, logsDir) {
  const child = spawn(command, childArgs, { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  children.add(child);
  const logPath = join(logsDir, `${name}.log`);
  const append = (chunk) => { void writeFileAppend(logPath, chunk); };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (!cleanedUp && code !== 0 && signal === null) console.error(`[preview] ${name} exited with code ${String(code)}; see ${logPath}`);
  });
  return child;
}

const appendQueues = new Map();
async function writeFileAppend(path, chunk) {
  const previous = appendQueues.get(path) ?? Promise.resolve();
  const next = previous.then(async () => {
    const { appendFile } = await import("node:fs/promises");
    await appendFile(path, chunk).catch(() => {});
  });
  appendQueues.set(path, next);
  return next;
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2), "utf8");
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : undefined;
      server.close(() => { port === undefined ? reject(new Error("no port")) : resolvePort(port); });
    });
    server.on("error", reject);
  });
}

async function waitForFile(path, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (existsSync(path)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${path}`);
}

async function waitForHttp(url, timeoutMs) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = new Error(`${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

main().catch(async (error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  await cleanup();
  process.exit(1);
});
