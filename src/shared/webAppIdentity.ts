/**
 * What a running PI WEB instance calls itself when a browser installs it as a
 * desktop app: its names, its tile colour, and the manifest that carries them.
 *
 * Safari's "Add to Dock" and Chrome's install both read the manifest, and both
 * capture what they find at install time. An instance therefore has to state
 * its own identity: production and each variant run on their own port, so they
 * become separate installed apps, and only the name and colour tell them apart
 * in the Dock.
 */
import { formatHexColor, inkColorFor, PRODUCTION_TILE_COLOR, variantTileColor, type RgbColor } from "./webAppColor.js";

/** U+1D745 MATHEMATICAL BOLD ITALIC SMALL PI, the Dock label. */
export const PI_WEB_APP_SYMBOL = "\u{1D745}";

/** The name a PI WEB instance goes by when nothing overrides it. */
export const DEFAULT_APP_NAME = "pi web";

/** The page background, and the manifest's theme and background colour. */
const APP_BACKGROUND_COLOR = "#0d1117";

/**
 * What a browser tab calls this instance: the same short name the Dock uses,
 * so a window and its icon agree wherever both are shown.
 */
export function webAppDocumentTitle(app: { readonly name?: string; readonly variant?: string } | undefined, port?: number): string {
  return webAppIdentity({
    ...(app?.name === undefined ? {} : { name: app.name }),
    ...(app?.variant === undefined ? {} : { variant: app.variant }),
    ...(port === undefined ? {} : { port }),
  }).shortName;
}

/** A PNG icon an instance serves, named relative to the app root. */
export interface WebAppIconAsset {
  readonly path: string;
  readonly size: number;
}

/** The icons the manifest offers, and so the ones an instance must serve. */
export const WEB_APP_ICONS: readonly WebAppIconAsset[] = [
  { path: "pwa-icon-192.png", size: 192 },
  { path: "pwa-icon-512.png", size: 512 },
];

/** iOS and older Safari take this one, outside the manifest. */
export const WEB_APP_APPLE_TOUCH_ICON: WebAppIconAsset = { path: "apple-touch-icon.png", size: 192 };

/** The vector favicon, which the page links directly. */
export const WEB_APP_FAVICON_SVG_PATH = "favicon.svg";

/**
 * The legacy favicon. Browsers ask for it whatever the page says, and Safari
 * caches the answer per origin, so an instance serves its own rather than
 * letting one instance's icon stick to another's port.
 */
export const WEB_APP_FAVICON_ICO_PATH = "favicon.ico";

/** Where the manifest lives, relative to the app root. */
export const WEB_APP_MANIFEST_PATH = "manifest.webmanifest";

/** How an instance identifies itself, before any of it is rendered. */
export interface WebAppIdentityInput {
  /** The variant name; absent for production. */
  readonly variant?: string;
  /** The human name, defaulting to `pi web`. */
  readonly name?: string;
  /** The tile colour, defaulting to production purple or the variant's hue. */
  readonly color?: RgbColor;
  /**
   * The port a browser reaches this instance on, which goes into the Dock
   * label. An installed app is a file named after that label and remembers the
   * address it was installed from, so without the port an instance moved to
   * another port finds an app of the same name pointing somewhere else.
   * Absent when the instance is reached without one, as behind a proxy.
   */
  readonly port?: number;
}

/**
 * The port as it appears in a name: four upper-case hex digits, which is
 * shorter than the decimal and reads as a tag rather than as a number someone
 * is meant to type.
 */
export function portLabel(port: number): string {
  return port.toString(16).toUpperCase().padStart(4, "0");
}

/** An instance's rendered identity. */
export interface WebAppIdentity {
  readonly variant: string | undefined;
  /** The long name, for the browser tab and the manifest's `name`. */
  readonly name: string;
  /** The Dock label, for the manifest's `short_name`. */
  readonly shortName: string;
  readonly tile: RgbColor;
  readonly ink: RgbColor;
}

export function webAppIdentity(input: WebAppIdentityInput = {}): WebAppIdentity {
  const variant = input.variant === undefined || input.variant === "" ? undefined : input.variant;
  const name = input.name ?? DEFAULT_APP_NAME;
  const tile = input.color ?? (variant === undefined ? PRODUCTION_TILE_COLOR : variantTileColor(variant));
  const label = [PI_WEB_APP_SYMBOL, variant, input.port === undefined ? undefined : portLabel(input.port)];
  return {
    variant,
    name: variant === undefined ? name : `${name} (${variant})`,
    shortName: label.filter((part): part is string => part !== undefined).join(" "),
    tile,
    ink: inkColorFor(tile),
  };
}

/** A manifest icon entry. */
export interface WebAppManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose: string;
}

/** The subset of the web app manifest PI WEB serves. */
export interface WebAppManifest {
  readonly id: string;
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: string;
  readonly background_color: string;
  readonly theme_color: string;
  readonly icons: readonly WebAppManifestIcon[];
}

/**
 * The manifest an instance serves. Every PI WEB instance listens on a port it
 * was configured with, so an installed app keeps resolving to it; there is no
 * ephemeral case that would want a manifest a browser declines to install.
 */
export function webAppManifest(identity: WebAppIdentity): WebAppManifest {
  const background = formatHexColor(identity.tile);
  return {
    id: identity.variant === undefined ? "pi-web" : `pi-web-${identity.variant}`,
    name: identity.name,
    short_name: identity.shortName,
    description: "Remote web UI and browser control plane for persistent Pi Coding Agent sessions.",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: APP_BACKGROUND_COLOR,
    theme_color: background,
    icons: WEB_APP_ICONS.map(({ path, size }) => ({
      src: `./${path}`,
      sizes: `${String(size)}x${String(size)}`,
      type: "image/png",
      purpose: "any maskable",
    })),
  };
}
