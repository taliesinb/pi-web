/**
 * Where a variant's state lives.
 *
 * A variant is a second PI WEB that shares nothing with production: its own
 * config file, its own data directory, its own pi agent directory. They sit
 * together under one directory per variant so that inspecting, copying or
 * deleting a variant is a single path, and that directory is a sibling of the
 * state it shadows so nothing that enumerates production's data walks into it.
 */
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** The source a variant's state is taken from when it is created. */
export type VariantSource = { readonly kind: "production" } | { readonly kind: "blank" } | { readonly kind: "variant"; readonly name: string };

/** Names that mean something other than a variant, and so cannot be one. */
export const RESERVED_VARIANT_NAMES: readonly string[] = ["prod", "production", "blank"];

/** What a name has to look like: a plain word, safe as a path segment. */
const VARIANT_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** The three state roots one PI WEB instance owns. */
export interface InstanceRoots {
  /** `$PI_WEB_CONFIG`: the config file itself, not its directory. */
  readonly configFile: string;
  /** `$PI_WEB_DATA_DIR`: projects, archives, unread state, the socket. */
  readonly dataDir: string;
  /** `$PI_CODING_AGENT_DIR`: pi's own settings, credentials and transcripts. */
  readonly agentDir: string;
}

/** A variant's roots, plus the directory that holds them. */
export interface VariantRoots extends InstanceRoots {
  readonly name: string;
  readonly root: string;
  /** The directory all variants live in, kept for the deletion guard. */
  readonly variantsDir: string;
}

export interface VariantPathOptions {
  /** Where all variants live; `~/.pi-web-variants` unless overridden. */
  readonly variantsDir?: string;
  /** The environment production's own roots are read from. */
  readonly env?: NodeJS.ProcessEnv;
  /** Home, for tests that must not touch the real one. */
  readonly home?: string;
}

/** Where all variants live. */
export function variantsDir(options: VariantPathOptions = {}): string {
  const configured = options.variantsDir ?? options.env?.["PI_WEB_VARIANTS_DIR"];
  if (configured !== undefined && configured !== "") return configured;
  return join(options.home ?? homedir(), ".pi-web-variants");
}

/**
 * Rejects a name that is reserved, or that would not survive being a path
 * segment. Throwing here keeps every later path construction total.
 */
export function assertVariantName(name: string): void {
  if (RESERVED_VARIANT_NAMES.includes(name)) {
    throw new Error(`"${name}" names the unforked instance, not a variant`);
  }
  if (!VARIANT_NAME_PATTERN.test(name)) {
    throw new Error(`A variant name must be lower-case letters, digits and dashes, up to 32 characters: "${name}"`);
  }
}

export function variantRoots(name: string, options: VariantPathOptions = {}): VariantRoots {
  assertVariantName(name);
  const parent = variantsDir(options);
  const root = join(parent, name);
  return {
    name,
    root,
    variantsDir: parent,
    configFile: join(root, "pi-web-config", "config.json"),
    dataDir: join(root, "pi-web-data"),
    agentDir: join(root, "pi-coding-agent"),
  };
}

/** Production's roots, as the environment and the defaults describe them. */
export function productionRoots(options: VariantPathOptions = {}): InstanceRoots {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const configured = (key: string): string | undefined => {
    const value = env[key];
    return value === undefined || value === "" ? undefined : value;
  };
  return {
    configFile: configured("PI_WEB_CONFIG") ?? join(home, ".config", "pi-web", "config.json"),
    dataDir: configured("PI_WEB_DATA_DIR") ?? join(home, ".pi-web"),
    agentDir: configured("PI_CODING_AGENT_DIR") ?? join(home, ".pi", "agent"),
  };
}

/** The roots a source names, or nothing at all when the source is `blank`. */
export function sourceRoots(source: VariantSource, options: VariantPathOptions = {}): InstanceRoots | undefined {
  switch (source.kind) {
    case "blank":
      return undefined;
    case "production":
      return productionRoots(options);
    case "variant":
      return variantRoots(source.name, options);
  }
}

/**
 * Refuses to hand out a path for deletion unless it is one variant's own
 * directory, directly inside the variants directory, named as a variant, and
 * nowhere near any state PI WEB or pi keeps. Deleting a variant is the only
 * destructive act in this feature, so the check is a gate rather than an
 * assertion: it fails closed, and a caller cannot opt out of it.
 */
export function assertRemovableVariantRoot(roots: VariantRoots, options: VariantPathOptions = {}): void {
  assertVariantName(roots.name);
  if (!isAbsolute(roots.variantsDir)) throw new Error(`The variants directory must be an absolute path: ${roots.variantsDir}`);
  const parent = resolve(roots.variantsDir);
  const root = resolve(roots.root);
  if (parent.split(sep).filter((segment) => segment !== "").length < 2) {
    throw new Error(`Refusing to treat ${parent} as the variants directory: it is too close to the root of the filesystem`);
  }
  if (root !== join(parent, roots.name) || relative(parent, root) !== roots.name) {
    throw new Error(`Refusing to delete ${root}: it is not ${roots.name}'s own directory inside ${parent}`);
  }
  const home = resolve(options.home ?? homedir());
  const production = productionRoots(options);
  // Nothing PI WEB or pi keeps may be the directory to delete, or sit inside it.
  const guardedPaths = [
    home,
    resolve(home, ".pi"),
    resolve(production.dataDir),
    resolve(production.agentDir),
    resolve(production.configFile),
  ];
  for (const guarded of guardedPaths) {
    if (root === guarded || guarded.startsWith(`${root}${sep}`)) {
      throw new Error(`Refusing to delete ${root}: it holds or is ${guarded}`);
    }
  }
  // Nor may the variants directory be nested inside that state, which would put
  // every variant one mistake away from taking some of it along. Home is left
  // out: a variants directory inside home is the ordinary case.
  for (const guarded of guardedPaths.filter((path) => path !== home)) {
    if (parent === guarded || parent.startsWith(`${guarded}${sep}`)) {
      throw new Error(`Refusing to delete ${root}: the variants directory lives inside ${guarded}`);
    }
  }
}

/** Reads a source as written on a command line: `prod`, `blank`, or a variant name. */
export function parseVariantSource(text: string): VariantSource {
  if (text === "blank") return { kind: "blank" };
  if (text === "prod" || text === "production") return { kind: "production" };
  assertVariantName(text);
  return { kind: "variant", name: text };
}
