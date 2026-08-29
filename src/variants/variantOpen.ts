/**
 * Opening a variant in a window of its own.
 *
 * An installed web app is preferred over every synthesised window, because it
 * is the one the person already chose for this instance and the only window
 * that carries the variant's name and icon: macOS names a window after the
 * process that owns it, so a plain browser window is called after the browser
 * whatever page it shows. macOS also never routes a URL to an installed web
 * app, since such an app registers no `http` handler, so the app has to be
 * launched by its bundle.
 *
 * The fallbacks reproduce as much of that as each browser allows: Chrome can
 * be told to make an app window against a profile of the variant's own, and
 * anything else gets an ordinary window.
 */

/** Which browser to open with. */
export type OpenBrowser =
  | { readonly kind: "default" }
  | { readonly kind: "safari" }
  | { readonly kind: "chrome" }
  /** An application named literally, as it appears in Applications. */
  | { readonly kind: "named"; readonly name: string };

/** Reads an `--open-in` value. */
export function parseOpenBrowser(value: string): OpenBrowser {
  switch (value) {
    case "":
    case "default":
    case "browser":
      return { kind: "default" };
    case "safari":
      return { kind: "safari" };
    case "chrome":
      return { kind: "chrome" };
    default:
      return { kind: "named", name: value };
  }
}

/** The application bundle a browser choice names, if it names one. */
export function browserAppName(browser: OpenBrowser): string | undefined {
  switch (browser.kind) {
    case "default":
      return undefined;
    case "safari":
      return "Safari";
    case "chrome":
      return "Google Chrome";
    case "named":
      return browser.name;
  }
}

/**
 * Where an app of this name would be, in the order to prefer. Safari's "Add to
 * Dock" writes to `~/Applications`; Chrome's "Install page as app" writes a
 * shim to `~/Applications/Chrome Apps`.
 */
export function applicationCandidates(name: string, home: string): string[] {
  if (name.includes("/")) return [name];
  const file = `${name}.app`;
  return [`${home}/Applications/${file}`, `${home}/Applications/Chrome Apps/${file}`, `/Applications/${file}`];
}

/**
 * Whether an installed app points at the instance that is running.
 *
 * An app records the address it was installed from, and a variant's port can
 * change; an app installed from the old one opens a window onto nothing. The
 * comparison is by origin, so a start URL carrying a path or a query still
 * matches the server it names.
 */
export function startUrlMatchesInstance(startUrl: string | undefined, url: string): boolean {
  if (startUrl === undefined || startUrl === "") return false;
  try {
    return new URL(startUrl).origin === new URL(url).origin;
  } catch {
    return false;
  }
}

/** A command to run, as the launcher would spawn it. */
export interface OpenCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** What was chosen, for the line the launcher prints. */
  readonly describes: string;
}

export interface OpenPlanInput {
  readonly browser: OpenBrowser;
  readonly url: string;
  /** The installed web app for this instance, when one exists. */
  readonly installedApp?: string;
  /** The chosen browser's bundle, when it is installed. */
  readonly browserApp?: string;
  /** Chrome's executable, needed because `open -a` cannot pass flags. */
  readonly chromeBinary?: string;
  /** Where an app-window Chrome keeps this variant's profile. */
  readonly chromeProfileDir?: string;
}

/**
 * What to run to open the variant. The installed app wins whenever there is
 * one, except for an explicit Chrome request, which prefers Chrome's own app
 * window so that the browser asked for is the browser used.
 */
export function openCommand(input: OpenPlanInput): OpenCommand {
  const { browser, url, installedApp, browserApp, chromeBinary, chromeProfileDir } = input;
  if (browser.kind === "chrome" && chromeBinary !== undefined && chromeProfileDir !== undefined) {
    return {
      command: chromeBinary,
      args: [`--user-data-dir=${chromeProfileDir}`, "--no-first-run", "--no-default-browser-check", `--app=${url}`],
      describes: "Chrome in app mode",
    };
  }
  if (installedApp !== undefined) {
    return { command: "open", args: ["-a", installedApp, url], describes: installedApp };
  }
  if (browserApp !== undefined) {
    return { command: "open", args: ["-a", browserApp, url], describes: browserApp };
  }
  return { command: "open", args: [url], describes: "the default browser" };
}
