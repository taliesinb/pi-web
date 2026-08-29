import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { createWebAppAssets } from "./webApp/webAppAssets.js";

async function appServing(variant: string | undefined) {
  return buildApp({
    webAppAssets: createWebAppAssets(variant === undefined ? {} : { variant }),
    clientDist: false,
    logger: false,
  });
}

describe("web app routes", () => {
  it("serves the manifest, icons and favicons of the running instance", async () => {
    const app = await appServing("preview");
    try {
      const manifest = await app.inject({ method: "GET", url: "/manifest.webmanifest" });
      expect(manifest.statusCode).toBe(200);
      expect(manifest.headers["content-type"]).toContain("application/manifest+json");
      expect(manifest.json<{ short_name: string }>().short_name).toBe("\u{1D745} preview");

      for (const path of ["/pwa-icon-192.png", "/pwa-icon-512.png", "/apple-touch-icon.png", "/favicon.ico"]) {
        const icon = await app.inject({ method: "GET", url: path });
        expect(icon.statusCode, path).toBe(200);
        expect(icon.headers["content-type"], path).toContain("image/png");
        expect(icon.rawPayload.subarray(1, 4).toString("latin1"), path).toBe("PNG");
      }

      const favicon = await app.inject({ method: "GET", url: "/favicon.svg" });
      expect(favicon.headers["content-type"]).toContain("image/svg+xml");
      expect(favicon.body).toContain("<svg");
    } finally {
      await app.close();
    }
  });

  it("names itself after the port the browser asked on, not the one it listens on", async () => {
    const app = await appServing("preview");
    try {
      const onPort = await app.inject({ method: "GET", url: "/manifest.webmanifest", headers: { host: "127.0.0.1:8506" } });
      expect(onPort.json<{ short_name: string }>().short_name).toBe("\u{1D745} preview 213A");

      // Reached without a port, as behind a proxy, the label carries none.
      const proxied = await app.inject({ method: "GET", url: "/manifest.webmanifest", headers: { host: "pi.example" } });
      expect(proxied.json<{ short_name: string }>().short_name).toBe("\u{1D745} preview");
    } finally {
      await app.close();
    }
  });

  it("distinguishes two instances by name and colour", async () => {
    const production = await appServing(undefined);
    const preview = await appServing("preview");
    try {
      const one = (await production.inject({ method: "GET", url: "/manifest.webmanifest" })).json<{ id: string; theme_color: string }>();
      const other = (await preview.inject({ method: "GET", url: "/manifest.webmanifest" })).json<{ id: string; theme_color: string }>();

      expect(one.id).not.toBe(other.id);
      expect(one.theme_color).not.toBe(other.theme_color);

      const oneIcon = await production.inject({ method: "GET", url: "/pwa-icon-192.png" });
      const otherIcon = await preview.inject({ method: "GET", url: "/pwa-icon-192.png" });
      expect(oneIcon.rawPayload.equals(otherIcon.rawPayload)).toBe(false);
    } finally {
      await production.close();
      await preview.close();
    }
  });
});
