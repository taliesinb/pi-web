/**
 * A variant's own settings: which port it answers on, what it calls itself,
 * and whether it reloads from a checkout.
 *
 * These are committed, one file per variant, so that everyone who runs the
 * same variant gets the same port and the same icon. They are separate from
 * PI WEB's own config because they describe how to launch an instance rather
 * than how it behaves once running; the launcher folds the identity into the
 * instance's config file at startup.
 */
import { join } from "node:path";
import { hueForName, variantTileColor, formatHexColor, parseHexColor } from "../shared/webAppColor.js";
import type { InstanceRoots } from "./variantPaths.js";

/** Where committed variant settings live, relative to the repository root. */
export const VARIANTS_CONFIG_DIR = "variants";

/** The lowest port a generated variant will claim. */
export const FIRST_VARIANT_PORT = 8506;

export interface VariantConfig {
  /**
   * The port a browser talks to. Even, because a hot-reloading variant also
   * needs the next port for the API behind its dev server, and pinning the
   * pair to `P` and `P+1` keeps two variants from interleaving.
   */
  readonly port: number;
  /** The icon tile, as `#rrggbb`; the variant's hashed hue when absent. */
  readonly appColor?: string;
  /** The name the app goes by, before the variant suffix. */
  readonly appName?: string;
  /** Whether to run the client through vite, which needs a checkout. */
  readonly hotReload: boolean;
}

/** The file a variant's settings are read from. */
export function variantConfigPath(name: string, repositoryRoot = process.cwd()): string {
  return join(repositoryRoot, VARIANTS_CONFIG_DIR, `${name}.json`);
}

/** The port the API listens on: behind the dev server, or the browser's own. */
export function apiPortFor(config: VariantConfig): number {
  return config.hotReload ? config.port + 1 : config.port;
}

/** Settings for a new variant: the first free port, and its own colour. */
export function defaultVariantConfig(name: string, port: number): VariantConfig {
  return { port, appColor: formatHexColor(variantTileColor(name)), hotReload: false };
}

/** Whether a port may start a variant's pair. */
export function isVariantPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65534 && port % 2 === 0;
}

/** Whether a parsed JSON value is an object with named members. */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseVariantConfig(value: unknown, path: string): VariantConfig {
  if (!isJsonObject(value)) {
    throw new Error(`A variant config must be a JSON object: ${path}`);
  }
  const record = value;
  const port = record["port"];
  if (typeof port !== "number" || !isVariantPort(port)) {
    throw new Error(`A variant config needs an even port between 1024 and 65534: ${path}`);
  }
  const color = record["appColor"];
  if (color !== undefined && (typeof color !== "string" || parseHexColor(color) === undefined)) {
    throw new Error(`A variant's appColor must be a hex colour such as "#6d28d9": ${path}`);
  }
  const name = record["appName"];
  if (name !== undefined && (typeof name !== "string" || name === "")) {
    throw new Error(`A variant's appName must be a non-empty string: ${path}`);
  }
  const hotReload = record["hotReload"];
  if (hotReload !== undefined && typeof hotReload !== "boolean") {
    throw new Error(`A variant's hotReload must be true or false: ${path}`);
  }
  return {
    port,
    ...(color === undefined ? {} : { appColor: color }),
    ...(name === undefined ? {} : { appName: name }),
    hotReload: hotReload ?? false,
  };
}

/**
 * What a variant's child processes are told. The state roots and the port come
 * from the launcher rather than from any file the children might find, so a
 * variant cannot inherit production's state by accident.
 */
export function variantEnvironment(name: string, config: VariantConfig, roots: InstanceRoots): Record<string, string> {
  return {
    PI_WEB_CONFIG: roots.configFile,
    PI_WEB_DATA_DIR: roots.dataDir,
    PI_CODING_AGENT_DIR: roots.agentDir,
    PI_WEB_PORT: String(apiPortFor(config)),
    PI_WEB_APP_VARIANT: name,
    ...(config.appColor === undefined ? {} : { PI_WEB_APP_COLOR: config.appColor }),
    ...(config.appName === undefined ? {} : { PI_WEB_APP_NAME: config.appName }),
  };
}

/** The hue a variant's colour comes from, for the report a new variant prints. */
export function variantHue(name: string): number {
  return hueForName(name);
}
