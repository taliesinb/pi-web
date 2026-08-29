#!/usr/bin/env tsx
// Writes the settings for a new variant: `npm run variant:create <name>`.
//
// A variant's port has to be stable, because an installed web app remembers
// the address it was installed from, so the port is chosen once here and
// committed rather than picked at each launch. The colour is derived from the
// name so that two variants never look alike in the Dock without anyone
// choosing colours; edit the file afterwards to override either.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import {
  apiPortFor,
  defaultVariantConfig,
  FIRST_VARIANT_PORT,
  isVariantPort,
  parseVariantConfig,
  VARIANTS_CONFIG_DIR,
  variantConfigPath,
  variantHue,
} from "../src/variants/variantConfig.js";
import { assertVariantName } from "../src/variants/variantPaths.js";

const [name, ...rest] = process.argv.slice(2);
if (name === undefined || rest.length > 0) {
  console.error("Usage: npm run variant:create <name>");
  process.exit(2);
}
assertVariantName(name);

const path = variantConfigPath(name);
if (existsSync(path)) {
  console.error(`${name} already has settings at ${path}; edit that file rather than recreating it.`);
  process.exit(1);
}

/**
 * Ports the other variants have already claimed. A bind probe only sees what
 * is running, and variants are usually stopped when a new one is created, so
 * without this two of them would be handed the same port and only collide
 * later, when both are wanted at once.
 */
function claimedPorts(): Set<number> {
  const directory = join(process.cwd(), VARIANTS_CONFIG_DIR);
  const claimed = new Set<number>();
  if (!existsSync(directory)) return claimed;
  for (const file of readdirSync(directory)) {
    if (!file.endsWith(".json")) continue;
    const configPath = join(directory, file);
    const config = parseVariantConfig(JSON.parse(readFileSync(configPath, "utf8")), configPath);
    claimed.add(config.port);
    claimed.add(config.port + 1);
  }
  return claimed;
}

/** Whether both halves of a pair can be bound right now. */
async function pairIsFree(port: number): Promise<boolean> {
  for (const candidate of [port, port + 1]) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createServer();
      probe.once("error", () => { resolve(false); });
      probe.listen(candidate, "127.0.0.1", () => { probe.close(() => { resolve(true); }); });
    });
    if (!free) return false;
  }
  return true;
}

/**
 * The first free even port at or above the base. Both halves are probed even
 * for a variant that will not hot-reload, so turning that on later cannot
 * collide with a neighbour.
 */
async function firstFreePair(): Promise<number> {
  const claimed = claimedPorts();
  for (let port = FIRST_VARIANT_PORT; isVariantPort(port); port += 2) {
    if (claimed.has(port) || claimed.has(port + 1)) continue;
    if (await pairIsFree(port)) return port;
  }
  throw new Error("No free port pair was found above " + String(FIRST_VARIANT_PORT));
}

const config = defaultVariantConfig(name, await firstFreePair());
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify(config, undefined, 2)}\n`, "utf8");

console.log(`${path}`);
console.log(`  port      ${String(config.port)} (API on ${String(apiPortFor({ ...config, hotReload: true }))} when hotReload is on)`);
console.log(`  appColor  ${String(config.appColor)} (hue ${variantHue(name).toFixed(0)}, from the name)`);
console.log(`  hotReload ${String(config.hotReload)}`);
console.log(`Start it with: npm run variant:serve ${name}`);
