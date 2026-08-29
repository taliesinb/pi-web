import { describe, expect, it } from "vitest";
import { resolveInitialFullscreen } from "./panelCollapseController";

describe("resolveInitialFullscreen", () => {
  it("forces fullscreen on when the query param is set", () => {
    expect(resolveInitialFullscreen("?fullscreen=1", false)).toBe(true);
    expect(resolveInitialFullscreen("?view=chat&fullscreen=true", false)).toBe(true);
  });

  it("forces fullscreen off when the query param disables it", () => {
    expect(resolveInitialFullscreen("?fullscreen=0", true)).toBe(false);
    expect(resolveInitialFullscreen("?fullscreen=false", true)).toBe(false);
  });

  it("falls back to the stored flag when the param is absent", () => {
    expect(resolveInitialFullscreen("", true)).toBe(true);
    expect(resolveInitialFullscreen("?view=chat", false)).toBe(false);
  });
});
