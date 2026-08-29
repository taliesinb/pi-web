import { describe, expect, it } from "vitest";
import {
  formatHexColor,
  hueForName,
  inkColorFor,
  oklchToSrgb,
  parseHexColor,
  PRODUCTION_TILE_COLOR,
  srgbToOklch,
  variantTileColor,
} from "./webAppColor.js";

describe("web app colours", () => {
  it("parses the hex forms a person would write, and rejects the rest", () => {
    expect(parseHexColor("#6d28d9")).toEqual([0x6d, 0x28, 0xd9]);
    expect(parseHexColor("6D28D9")).toEqual([0x6d, 0x28, 0xd9]);
    expect(parseHexColor("#abc")).toEqual([0xaa, 0xbb, 0xcc]);
    expect(parseHexColor("  #abc  ")).toEqual([0xaa, 0xbb, 0xcc]);
    expect(parseHexColor("#abcd")).toBeUndefined();
    expect(parseHexColor("purple")).toBeUndefined();
    expect(parseHexColor("")).toBeUndefined();
  });

  it("round-trips a colour through Oklch", () => {
    expect(formatHexColor(oklchToSrgb(srgbToOklch(PRODUCTION_TILE_COLOR)))).toBe("#6d28d9");
  });

  it("gives a variant the production lightness and chroma at its own hue", () => {
    const production = srgbToOklch(PRODUCTION_TILE_COLOR);
    const variant = srgbToOklch(variantTileColor("preview"));
    // Rounding to sRGB bytes moves the hue by a fraction of a degree.
    expect(Math.abs(variant.hueDegrees - hueForName("preview"))).toBeLessThan(2);
    expect(variant.lightness).toBeCloseTo(production.lightness, 2);
    // Chroma is pulled in where a hue would leave the sRGB gamut, so it is
    // bounded by production's rather than equal to it.
    expect(variant.chroma).toBeLessThanOrEqual(production.chroma + 0.001);
  });

  it("hashes a name to a stable hue outside the muddy arc", () => {
    expect(hueForName("preview")).toBe(hueForName("preview"));
    expect(hueForName("preview")).not.toBe(hueForName("mcp"));
    for (const name of ["preview", "mcp", "debug", "agent", "scratch", "a", "", "x".repeat(64)]) {
      const hue = hueForName(name);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
      expect(hue < 50 || hue >= 130).toBe(true);
    }
  });

  it("keeps the mark legible by flipping the ink on a very dark tile", () => {
    expect(inkColorFor(PRODUCTION_TILE_COLOR)).toEqual([0x0a, 0x0a, 0x0f]);
    expect(inkColorFor([0xff, 0xff, 0xff])).toEqual([0x0a, 0x0a, 0x0f]);
    expect(inkColorFor([0x05, 0x05, 0x08])).toEqual([0xf4, 0xf4, 0xf8]);
  });
});
