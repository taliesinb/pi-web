import { describe, expect, it } from "vitest";
import { PRODUCTION_TILE_COLOR, variantTileColor } from "./webAppColor.js";
import { PI_WEB_APP_SYMBOL, portLabel, webAppDocumentTitle, webAppIdentity, webAppManifest } from "./webAppIdentity.js";

describe("web app identity", () => {
  it("names production by the mark alone", () => {
    const identity = webAppIdentity();
    expect(identity.variant).toBeUndefined();
    expect(identity.name).toBe("pi web");
    expect(identity.shortName).toBe(PI_WEB_APP_SYMBOL);
    expect(identity.tile).toEqual(PRODUCTION_TILE_COLOR);
  });

  it("puts the variant in both names and takes the variant's colour", () => {
    const identity = webAppIdentity({ variant: "preview" });
    expect(identity.name).toBe("pi web (preview)");
    expect(identity.shortName).toBe(`${PI_WEB_APP_SYMBOL} preview`);
    expect(identity.tile).toEqual(variantTileColor("preview"));
  });

  it("treats an empty variant as production, so an unset value cannot rename the app", () => {
    expect(webAppIdentity({ variant: "" })).toEqual(webAppIdentity());
  });

  it("honours a chosen name and colour over the defaults", () => {
    const identity = webAppIdentity({ variant: "mcp", name: "pi web", color: [0xc0, 0x27, 0x27] });
    expect(identity.name).toBe("pi web (mcp)");
    expect(identity.tile).toEqual([0xc0, 0x27, 0x27]);
  });

  it("carries the port in the label, so an app installed from another port is a different app", () => {
    expect(portLabel(8506)).toBe("213A");
    expect(portLabel(8508)).toBe("213C");
    expect(portLabel(80)).toBe("0050");

    expect(webAppIdentity({ variant: "preview", port: 8506 }).shortName).toBe(`${PI_WEB_APP_SYMBOL} preview 213A`);
    expect(webAppIdentity({ port: 8504 }).shortName).toBe(`${PI_WEB_APP_SYMBOL} 2138`);
    // Reached without a port, as behind a proxy, the label carries none.
    expect(webAppIdentity({ variant: "preview" }).shortName).toBe(`${PI_WEB_APP_SYMBOL} preview`);
    expect(webAppManifest(webAppIdentity({ variant: "preview", port: 8506 })).short_name).toBe(`${PI_WEB_APP_SYMBOL} preview 213A`);
  });

  it("titles the browser tab with the same short name the Dock shows", () => {
    expect(webAppDocumentTitle(undefined)).toBe(PI_WEB_APP_SYMBOL);
    expect(webAppDocumentTitle({})).toBe(PI_WEB_APP_SYMBOL);
    expect(webAppDocumentTitle({ variant: "" })).toBe(PI_WEB_APP_SYMBOL);
    expect(webAppDocumentTitle({ variant: "scratch-2" })).toBe(`${PI_WEB_APP_SYMBOL} scratch-2`);
    // The long name renames the app, not the Dock label, so the title follows
    // the label rather than the name.
    expect(webAppDocumentTitle({ name: "something else", variant: "scratch-2" })).toBe(webAppIdentity({ variant: "scratch-2" }).shortName);
    expect(webAppDocumentTitle({ variant: "preview" }, 8506)).toBe(`${PI_WEB_APP_SYMBOL} preview 213A`);
  });

  it("gives each variant its own manifest identity, icons and theme", () => {
    const production = webAppManifest(webAppIdentity());
    const preview = webAppManifest(webAppIdentity({ variant: "preview" }));

    expect(production.id).toBe("pi-web");
    expect(preview.id).toBe("pi-web-preview");
    expect(preview.short_name).toBe(`${PI_WEB_APP_SYMBOL} preview`);
    expect(production.theme_color).toBe("#6d28d9");
    expect(preview.theme_color).not.toBe(production.theme_color);
    expect(production.start_url).toBe("./");
    expect(production.scope).toBe("./");
    expect(production.display).toBe("standalone");
    expect(production.icons.map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);
    expect(production.icons.every((icon) => icon.src.startsWith("./"))).toBe(true);
  });
});
