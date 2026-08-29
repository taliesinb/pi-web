import { describe, expect, it } from "vitest";
import { createWebAppAssets } from "./webAppAssets.js";

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(bytes.subarray(12, 16).toString("latin1")).toBe("IHDR");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("web app assets", () => {
  it("serves a manifest that names this instance", () => {
    const assets = createWebAppAssets({ variant: "preview" });
    const manifest: unknown = JSON.parse(assets.manifestJson());

    expect(assets.identity.name).toBe("pi web (preview)");
    expect(manifest).toMatchObject({
      short_name: "\u{1D745} preview",
      start_url: "./",
      icons: [{ sizes: "192x192" }, { sizes: "512x512" }],
    });
  });

  it("paints each icon size once and keeps it", () => {
    const assets = createWebAppAssets();
    const first = assets.iconPng(192);
    const second = assets.iconPng(192);

    expect(second).toBe(first);
    expect(pngSize(first)).toEqual({ width: 192, height: 192 });
    expect(pngSize(assets.iconPng(512))).toEqual({ width: 512, height: 512 });
  });

  it("refuses a size no mask was baked for, naming the ones there are", () => {
    const assets = createWebAppAssets();
    expect(() => assets.iconPng(64)).toThrow(/available sizes: 192, 512/);
  });

  it("paints the configured colour into the icon and the favicon", () => {
    const red = createWebAppAssets({ variant: "mcp", color: "#c02727" });
    const favicon = red.faviconSvg();

    expect(favicon).toContain('fill="#c02727"');
    expect(favicon).toContain("<circle");
    expect(red.identity.tile).toEqual([0xc0, 0x27, 0x27]);
    expect(red.iconPng(192).equals(createWebAppAssets({ variant: "mcp" }).iconPng(192))).toBe(false);
  });

  it("rejects a colour it cannot read, rather than falling back to a default", () => {
    expect(() => createWebAppAssets({ color: "puce" })).toThrow(/hex colour/);
  });
});
