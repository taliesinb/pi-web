/**
 * The routes a browser reads before it offers to install this instance.
 *
 * They are registered ahead of the static client so that an instance's own
 * manifest and icons win over anything of the same name in the built client,
 * and `/favicon.ico` is answered here because browsers ask for it whatever a
 * page declares, and cache the answer per origin.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  WEB_APP_APPLE_TOUCH_ICON,
  WEB_APP_FAVICON_ICO_PATH,
  WEB_APP_FAVICON_SVG_PATH,
  WEB_APP_ICONS,
  WEB_APP_MANIFEST_PATH,
} from "../../shared/webAppIdentity.js";
import type { WebAppAssets } from "./webAppAssets.js";

/**
 * Icons are painted from configuration, so a stale copy would outlive a colour
 * change with nothing to invalidate it. They are small and served rarely.
 */
const NO_STORE = "no-store";

/**
 * The port the browser used, from the request's host. An installed app is
 * named and addressed by that, not by the port this process happens to listen
 * on: under hot reload the dev server is in front, and behind a proxy neither
 * port is the one the browser knows.
 */
function requestedPort(host: string | undefined): number | undefined {
  const port = Number(host?.split(":").at(1));
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
  // A default port is not part of the address a browser shows, so it is not
  // part of the name either.
  return DEFAULT_HTTP_PORTS.includes(port) ? undefined : port;
}

const DEFAULT_HTTP_PORTS: readonly number[] = [80, 443];

export function registerWebAppRoutes(app: FastifyInstance, assets: WebAppAssets): void {
  app.get(`/${WEB_APP_MANIFEST_PATH}`, async (request, reply) =>
    reply.header("cache-control", NO_STORE).type("application/manifest+json").send(assets.manifestJson(requestedPort(request.headers.host))),
  );

  app.get(`/${WEB_APP_FAVICON_SVG_PATH}`, async (_request, reply) =>
    reply.header("cache-control", NO_STORE).type("image/svg+xml").send(assets.faviconSvg()),
  );

  for (const icon of [...WEB_APP_ICONS, WEB_APP_APPLE_TOUCH_ICON]) {
    app.get(`/${icon.path}`, async (_request, reply) => sendIcon(reply, assets, icon.size));
  }

  app.get(`/${WEB_APP_FAVICON_ICO_PATH}`, async (_request, reply) => sendIcon(reply, assets, WEB_APP_APPLE_TOUCH_ICON.size));
}

function sendIcon(reply: FastifyReply, assets: WebAppAssets, size: number): FastifyReply {
  return reply.header("cache-control", NO_STORE).type("image/png").send(assets.iconPng(size));
}
