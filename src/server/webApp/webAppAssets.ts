/**
 * The assets that tell a browser what this instance is: its manifest, its
 * icons, and its favicons.
 *
 * An instance's identity is fixed for the life of the process, and the artwork
 * behind it never changes, so each asset is painted once on first request and
 * kept. The cache lives here rather than in the routes so that the same
 * service backs both the server and the vite dev middleware.
 */
import type { PiWebAppIdentityConfig } from "../../shared/apiTypes.js";
import { parseHexColor } from "../../shared/webAppColor.js";
import { webAppIdentity, webAppManifest, type WebAppIdentity } from "../../shared/webAppIdentity.js";
import { renderWebAppFaviconSvg, renderWebAppIconPng } from "./webAppIconRender.js";

export interface WebAppAssets {
  readonly identity: WebAppIdentity;
  /**
   * The manifest as it is served: text, because both servers send it as text.
   * The port is the one the browser asked on, which is what an installed app
   * records and what its Dock label carries; it is absent when the request
   * carried none, as behind a proxy on the default port.
   */
  manifestJson: (port?: number) => string;
  iconPng: (size: number) => Buffer;
  faviconSvg: () => string;
}

/**
 * The assets for an instance configured this way. An invalid colour throws
 * here rather than when a browser first asks for a PNG; the config loader
 * validates the same value, so this only catches a caller that bypassed it.
 */
export function createWebAppAssets(config?: PiWebAppIdentityConfig): WebAppAssets {
  const color = config?.color === undefined ? undefined : parseHexColor(config.color);
  if (config?.color !== undefined && color === undefined) {
    throw new Error(`The app colour must be a hex colour such as "#6d28d9": ${config.color}`);
  }
  const identityInput = {
    ...(config?.variant === undefined ? {} : { variant: config.variant }),
    ...(config?.name === undefined ? {} : { name: config.name }),
    ...(color === undefined ? {} : { color }),
  };
  const identity = webAppIdentity(identityInput);
  const icons = new Map<number, Buffer>();
  const manifests = new Map<number, string>();
  let favicon: string | undefined;
  return {
    identity,
    manifestJson: (port) => {
      const cached = manifests.get(port ?? 0);
      if (cached !== undefined) return cached;
      const named = port === undefined ? identity : webAppIdentity({ ...identityInput, port });
      const json = JSON.stringify(webAppManifest(named), undefined, 2);
      manifests.set(port ?? 0, json);
      return json;
    },
    iconPng: (size) => {
      const painted = icons.get(size) ?? renderWebAppIconPng(size, identity);
      icons.set(size, painted);
      return painted;
    },
    faviconSvg: () => (favicon ??= renderWebAppFaviconSvg(identity)),
  };
}
