import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertVariantName, parseVariantSource, productionRoots, sourceRoots, variantRoots } from "./variantPaths.js";

const emptyEnvironment: NodeJS.ProcessEnv = {};
const options = { home: "/home/tester", env: emptyEnvironment };

describe("variant paths", () => {
  it("keeps a variant's three roots together, beside the state they shadow", () => {
    const roots = variantRoots("preview", options);

    expect(roots.root).toBe("/home/tester/.pi-web-variants/preview");
    expect(roots.configFile).toBe(join(roots.root, "pi-web-config", "config.json"));
    expect(roots.dataDir).toBe(join(roots.root, "pi-web-data"));
    expect(roots.agentDir).toBe(join(roots.root, "pi-coding-agent"));
    expect(roots.root.startsWith(productionRoots(options).dataDir + "/")).toBe(false);
  });

  it("refuses names that mean production, or that would not survive as a path", () => {
    for (const name of ["prod", "production", "blank"]) {
      expect(() => { assertVariantName(name); }, name).toThrow(/unforked instance/);
    }
    for (const name of ["../escape", "Preview", "with space", ""]) {
      expect(() => { assertVariantName(name); }, name).toThrow(/lower-case letters/);
    }
  });

  it("reads production's roots from the environment when it overrides them", () => {
    const env: NodeJS.ProcessEnv = { PI_WEB_DATA_DIR: "/state/data", PI_CODING_AGENT_DIR: "/state/agent" };

    expect(productionRoots({ home: "/home/tester", env })).toEqual({
      configFile: "/home/tester/.config/pi-web/config.json",
      dataDir: "/state/data",
      agentDir: "/state/agent",
    });
  });

  it("resolves a source to the roots it names, and blank to nothing to copy", () => {
    expect(parseVariantSource("prod")).toEqual({ kind: "production" });
    expect(parseVariantSource("blank")).toEqual({ kind: "blank" });
    expect(parseVariantSource("agent-preview")).toEqual({ kind: "variant", name: "agent-preview" });

    expect(sourceRoots({ kind: "blank" }, options)).toBeUndefined();
    expect(sourceRoots({ kind: "production" }, options)?.dataDir).toBe("/home/tester/.pi-web");
    expect(sourceRoots({ kind: "variant", name: "preview" }, options)?.dataDir).toBe(
      "/home/tester/.pi-web-variants/preview/pi-web-data",
    );
  });
});
