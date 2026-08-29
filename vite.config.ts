import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { effectivePiWebConfig } from "./src/config";
import { createWebAppAssets } from "./src/server/webApp/webAppAssets";
import {
  WEB_APP_APPLE_TOUCH_ICON,
  WEB_APP_FAVICON_ICO_PATH,
  WEB_APP_FAVICON_SVG_PATH,
  WEB_APP_ICONS,
  WEB_APP_MANIFEST_PATH,
} from "./src/shared/webAppIdentity";

const { config } = effectivePiWebConfig();
const apiPort = config.port ?? 8504;
const docsRoot = resolve("docs");
const docsPrefix = "/site";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webm": "video/webm",
  ".xml": "application/xml; charset=utf-8",
};

type MiddlewareNext = (error?: unknown) => void;

async function serveDevDocs(request: IncomingMessage, response: ServerResponse, next: MiddlewareNext): Promise<void> {
  const requestUrl = request.url;
  if (requestUrl === undefined) {
    next();
    return;
  }

  const url = new URL(requestUrl, "http://localhost");
  if (url.pathname === docsPrefix) {
    response.statusCode = 302;
    response.setHeader("Location", `${docsPrefix}/`);
    response.end();
    return;
  }
  if (!url.pathname.startsWith(`${docsPrefix}/`)) {
    next();
    return;
  }

  const relativePath = decodeURIComponent(url.pathname.slice(docsPrefix.length + 1)) || "index.html";
  const requestedPath = relativePath.endsWith("/") ? join(relativePath, "index.html") : relativePath;
  const candidatePaths = extname(requestedPath) === "" ? [requestedPath, `${requestedPath}.html`] : [requestedPath];

  for (const candidatePath of candidatePaths) {
    const filePath = resolve(docsRoot, candidatePath);
    if (filePath !== docsRoot && !filePath.startsWith(`${docsRoot}${sep}`)) {
      response.statusCode = 403;
      response.end("Forbidden");
      return;
    }

    try {
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) continue;

      response.statusCode = 200;
      response.setHeader("Content-Type", contentTypes[extname(filePath)] ?? "application/octet-stream");
      response.setHeader("Cache-Control", "no-store");
      createReadStream(filePath).pipe(response);
      return;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "ENOENT") continue;
      next(error);
      return;
    }
  }

  response.statusCode = 404;
  response.end("Not found");
}

/**
 * Serves the instance's manifest, icons and favicon in development.
 *
 * The dev server, not the API server, is the origin a browser loads in
 * development, so it has to answer for the installable-app assets too. Both
 * ask the same module for them, so a variant looks the same either way.
 */
function webAppAssetsPlugin(): Plugin {
  const assets = createWebAppAssets(config.app);
  const png = (size: number) => () => ({ body: assets.iconPng(size), type: "image/png" });
  // The port the browser used, which under hot reload is this dev server's
  // rather than the API's, and is what an installed app is named after.
  const requestedPort = (host: string | undefined): number | undefined => {
    const port = Number(host?.split(":").at(1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
    // A default port is not part of the address a browser shows.
    return port === 80 || port === 443 ? undefined : port;
  };
  const routes = new Map<string, (host: string | undefined) => { body: string | Buffer; type: string }>([
    [`/${WEB_APP_MANIFEST_PATH}`, (host) => ({ body: assets.manifestJson(requestedPort(host)), type: "application/manifest+json" })],
    [`/${WEB_APP_FAVICON_SVG_PATH}`, () => ({ body: assets.faviconSvg(), type: "image/svg+xml" })],
    [`/${WEB_APP_FAVICON_ICO_PATH}`, png(WEB_APP_APPLE_TOUCH_ICON.size)],
    [`/${WEB_APP_APPLE_TOUCH_ICON.path}`, png(WEB_APP_APPLE_TOUCH_ICON.size)],
    ...WEB_APP_ICONS.map((icon): [string, () => { body: Buffer; type: string }] => [`/${icon.path}`, png(icon.size)]),
  ]);
  return {
    name: "pi-web-app-assets",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? "/", "http://localhost").pathname;
        const asset = routes.get(path);
        if (asset === undefined) {
          next();
          return;
        }
        const { body, type } = asset(request.headers.host);
        response.statusCode = 200;
        response.setHeader("Content-Type", type);
        response.setHeader("Cache-Control", "no-store");
        response.end(body);
      });
    },
  };
}

function devDocsPlugin(): Plugin {
  return {
    name: "pi-web-dev-docs",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        void serveDevDocs(request, response, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [webAppAssetsPlugin(), devDocsPlugin()],
  root: "src/client",
  base: "./",
  build: {
    outDir: "../../dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@codemirror/legacy-modes")) return "vendor-editor-legacy";
          if (id.includes("@lezer/common") || id.includes("@lezer/highlight") || id.includes("@lezer/lr")) return "vendor-editor-core";
          if (id.includes("@codemirror/lang-") || id.includes("@lezer/")) return "vendor-editor-languages";
          if (id.includes("@codemirror") || id.includes("codemirror")) return "vendor-editor-core";
          if (id.includes("@xterm")) return "vendor-terminal";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 8505,
    strictPort: true,
    ...(config.allowedHosts === undefined ? {} : { allowedHosts: config.allowedHosts }),
    proxy: {
      "/api": { target: `http://localhost:${String(apiPort)}`, ws: true },
      "/pi-web-plugins": { target: `http://localhost:${String(apiPort)}` },
    },
  },
});
