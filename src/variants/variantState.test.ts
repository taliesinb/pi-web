import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertRemovableVariantRoot, variantRoots, type VariantRoots } from "./variantPaths.js";
import { copiesIntoVariant, ensureVariantState, UNCOPIED_DATA_ENTRIES } from "./variantState.js";

const temporary: string[] = [];

const emptyEnvironment: NodeJS.ProcessEnv = {};

function workspace(): { home: string; paths: { home: string; env: NodeJS.ProcessEnv } } {
  const home = mkdtempSync(join(tmpdir(), "pi-web-variant-test-"));
  temporary.push(home);
  return { home, paths: { home, env: emptyEnvironment } };
}

/** A production-shaped instance to copy from. */
function seedProduction(home: string): { configFile: string; dataDir: string; agentDir: string } {
  const dataDir = join(home, ".pi-web");
  const agentDir = join(home, ".pi", "agent", "sessions", "--project--");
  mkdirSync(join(dataDir, "logs"), { recursive: true });
  mkdirSync(join(dataDir, "archived-sessions"), { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(join(home, ".config", "pi-web"), { recursive: true });
  writeFileSync(join(dataDir, "projects.json"), '{"projects":[]}', "utf8");
  writeFileSync(join(dataDir, "sessiond-owner.json"), '{"pid":1}', "utf8");
  writeFileSync(join(dataDir, "archived-sessions.json"), '{"sessions":[]}', "utf8");
  writeFileSync(join(dataDir, "logs", "web.log"), "old", "utf8");
  writeFileSync(join(agentDir, "transcript.jsonl"), "{}\n", "utf8");
  writeFileSync(join(home, ".pi", "agent", "settings.json"), JSON.stringify({ theme: "ayu", sessionDir: join(home, ".pi", "agent", "sessions") }), "utf8");
  writeFileSync(join(home, ".config", "pi-web", "config.json"), '{"port":8504}', "utf8");
  return { configFile: join(home, ".config", "pi-web", "config.json"), dataDir, agentDir: join(home, ".pi", "agent") };
}

afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("variant state", () => {
  it("copies the state worth inheriting and leaves the rest behind", () => {
    const { home, paths } = workspace();
    const source = seedProduction(home);
    const roots = variantRoots("preview", paths);

    expect(ensureVariantState({ roots, source, overwrite: false, paths })).toBe("created");

    expect(readFileSync(join(roots.dataDir, "projects.json"), "utf8")).toContain("projects");
    expect(readFileSync(join(roots.agentDir, "sessions", "--project--", "transcript.jsonl"), "utf8")).toBe("{}\n");
    expect(readFileSync(roots.configFile, "utf8")).toContain("8504");
    for (const entry of UNCOPIED_DATA_ENTRIES) {
      expect(copiesIntoVariant(entry), entry).toBe(false);
    }
    expect(() => readFileSync(join(roots.dataDir, "sessiond-owner.json"), "utf8")).toThrow();
    expect(() => readFileSync(join(roots.dataDir, "logs", "web.log"), "utf8")).toThrow();
  });

  it("drops the inherited sessionDir, so the variant cannot write into its source", () => {
    const { home, paths } = workspace();
    const source = seedProduction(home);
    const roots = variantRoots("preview", paths);

    ensureVariantState({ roots, source, overwrite: false, paths });

    const settings: unknown = JSON.parse(readFileSync(join(roots.agentDir, "settings.json"), "utf8"));
    expect(settings).toEqual({ theme: "ayu" });
  });

  it("keeps existing state unless replacing was asked for", () => {
    const { home, paths } = workspace();
    const source = seedProduction(home);
    const roots = variantRoots("preview", paths);
    ensureVariantState({ roots, source, overwrite: false, paths });
    writeFileSync(join(roots.dataDir, "projects.json"), '{"projects":["mine"]}', "utf8");

    expect(ensureVariantState({ roots, source, overwrite: false, paths })).toBe("kept");
    expect(readFileSync(join(roots.dataDir, "projects.json"), "utf8")).toContain("mine");

    expect(ensureVariantState({ roots, source, overwrite: true, paths })).toBe("recreated");
    expect(readFileSync(join(roots.dataDir, "projects.json"), "utf8")).not.toContain("mine");
  });

  it("starts a blank variant with nothing inherited at all", () => {
    const { home, paths } = workspace();
    seedProduction(home);
    const roots = variantRoots("scratch", paths);

    ensureVariantState({ roots, source: undefined, overwrite: false, paths });

    expect(readFileSync(roots.configFile, "utf8")).toBe("{}\n");
    expect(() => readFileSync(join(roots.dataDir, "projects.json"), "utf8")).toThrow();
  });
});

describe("the deletion guard", () => {
  it("allows exactly one variant's own directory", () => {
    const { paths } = workspace();
    expect(() => { assertRemovableVariantRoot(variantRoots("preview", paths), paths); }).not.toThrow();
  });

  it("refuses anything that is not that", () => {
    const { home, paths } = workspace();
    const good = variantRoots("preview", paths);
    const forged = (overrides: Partial<VariantRoots>): VariantRoots => ({ ...good, ...overrides });

    const cases: [VariantRoots, RegExp][] = [
      [forged({ root: join(home, ".pi-web") }), /not preview's own directory/],
      [forged({ root: good.variantsDir }), /not preview's own directory/],
      [forged({ root: join(good.variantsDir, "preview", "nested") }), /not preview's own directory/],
      [forged({ root: home, variantsDir: home }), /not preview's own directory/],
      [forged({ variantsDir: "/", root: "/preview" }), /too close to the root/],
      [forged({ variantsDir: "relative/dir", root: "relative/dir/preview" }), /absolute path/],
    ];
    for (const [roots, message] of cases) {
      expect(() => { assertRemovableVariantRoot(roots, paths); }, roots.root).toThrow(message);
    }
  });

  it("refuses a variants directory that would take pi's own state with it", () => {
    const { home, paths } = workspace();
    const roots = variantRoots("preview", { ...paths, variantsDir: join(home, ".pi") });

    expect(() => { assertRemovableVariantRoot(roots, paths); }).toThrow(/variants directory lives inside/);
  });

  it("never deletes through a symlink that points outside the variants directory", () => {
    const { home, paths } = workspace();
    const source = seedProduction(home);
    const roots = variantRoots("preview", paths);
    mkdirSync(roots.variantsDir, { recursive: true });
    symlinkSync(source.dataDir, roots.root);

    // The guard passes on the path itself, so the real protection is that a
    // symlink is removed rather than followed: its target must survive.
    ensureVariantState({ roots, source, overwrite: true, paths });

    expect(readFileSync(join(source.dataDir, "projects.json"), "utf8")).toContain("projects");
  });
});
