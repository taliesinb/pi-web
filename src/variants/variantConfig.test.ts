import { describe, expect, it } from "vitest";
import { apiPortFor, defaultVariantConfig, parseVariantConfig, variantEnvironment } from "./variantConfig.js";

const roots = {
  configFile: "/variants/preview/pi-web-config/config.json",
  dataDir: "/variants/preview/pi-web-data",
  agentDir: "/variants/preview/pi-coding-agent",
};

describe("variant config", () => {
  it("reads the settings a variant needs, defaulting only hot reload", () => {
    const config = parseVariantConfig({ port: 8506, appColor: "#006a8e" }, "variants/preview.json");

    expect(config).toEqual({ port: 8506, appColor: "#006a8e", hotReload: false });
  });

  it("rejects settings that would collide or would not paint", () => {
    const cases: [unknown, RegExp][] = [
      [{ port: 8507 }, /even port/],
      [{ port: 80 }, /even port/],
      [{}, /even port/],
      [{ port: 8506, appColor: "puce" }, /hex colour/],
      [{ port: 8506, appName: "" }, /non-empty string/],
      [{ port: 8506, hotReload: "yes" }, /true or false/],
      [[], /JSON object/],
    ];
    for (const [value, message] of cases) {
      expect(() => parseVariantConfig(value, "variants/preview.json"), JSON.stringify(value)).toThrow(message);
    }
  });

  it("puts the API behind the dev server only when hot reload is on", () => {
    expect(apiPortFor({ port: 8506, hotReload: false })).toBe(8506);
    expect(apiPortFor({ port: 8506, hotReload: true })).toBe(8507);
  });

  it("gives a new variant its own colour, derived from its name", () => {
    expect(defaultVariantConfig("preview", 8506)).toEqual({ port: 8506, appColor: "#006a8e", hotReload: false });
    expect(defaultVariantConfig("agent-preview", 8508).appColor).not.toBe(defaultVariantConfig("preview", 8506).appColor);
  });

  it("tells the child processes where their state is, rather than letting them find it", () => {
    const environment = variantEnvironment("preview", { port: 8506, appColor: "#006a8e", hotReload: true }, roots);

    expect(environment).toEqual({
      PI_WEB_CONFIG: roots.configFile,
      PI_WEB_DATA_DIR: roots.dataDir,
      PI_CODING_AGENT_DIR: roots.agentDir,
      PI_WEB_PORT: "8507",
      PI_WEB_APP_VARIANT: "preview",
      PI_WEB_APP_COLOR: "#006a8e",
    });
  });
});
