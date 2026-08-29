import { describe, expect, it } from "vitest";
import { applicationCandidates, browserAppName, openCommand, parseOpenBrowser, startUrlMatchesInstance } from "./variantOpen.js";

const url = "http://127.0.0.1:8506/";
const installedApp = "/home/t/Applications/\u{1D745} preview.app";

describe("opening a variant", () => {
  it("reads the browsers it knows and takes anything else as an application name", () => {
    expect(parseOpenBrowser("default")).toEqual({ kind: "default" });
    expect(parseOpenBrowser("browser")).toEqual({ kind: "default" });
    expect(parseOpenBrowser("safari")).toEqual({ kind: "safari" });
    expect(parseOpenBrowser("chrome")).toEqual({ kind: "chrome" });
    expect(parseOpenBrowser("Google Chrome Canary")).toEqual({ kind: "named", name: "Google Chrome Canary" });
    expect(browserAppName(parseOpenBrowser("safari"))).toBe("Safari");
    expect(browserAppName(parseOpenBrowser("default"))).toBeUndefined();
  });

  it("looks where each browser installs a web app, and takes a path as given", () => {
    expect(applicationCandidates("\u{1D745} preview", "/home/t")).toEqual([
      "/home/t/Applications/\u{1D745} preview.app",
      "/home/t/Applications/Chrome Apps/\u{1D745} preview.app",
      "/Applications/\u{1D745} preview.app",
    ]);
    expect(applicationCandidates("/opt/Some.app", "/home/t")).toEqual(["/opt/Some.app"]);
  });

  it("accepts an installed app only when it was installed from this instance's address", () => {
    expect(startUrlMatchesInstance("http://127.0.0.1:8506/", url)).toBe(true);
    // A path or query on either side still names the same server.
    expect(startUrlMatchesInstance("http://127.0.0.1:8506/?view=chat", url)).toBe(true);
    // The port is what changes when a variant is renumbered.
    expect(startUrlMatchesInstance("http://127.0.0.1:8508/", url)).toBe(false);
    expect(startUrlMatchesInstance("https://127.0.0.1:8506/", url)).toBe(false);
    // A bundle with no recorded address cannot be shown to match, so it is not used.
    expect(startUrlMatchesInstance(undefined, url)).toBe(false);
    expect(startUrlMatchesInstance("not a url", url)).toBe(false);
  });

  it("prefers the installed app, which is the only window that carries the variant's name", () => {
    expect(openCommand({ browser: { kind: "default" }, url, installedApp, browserApp: "/Applications/Safari.app" })).toEqual({
      command: "open",
      args: ["-a", installedApp, url],
      describes: installedApp,
    });
  });

  it("uses the named browser when no app was installed for this variant", () => {
    expect(openCommand({ browser: { kind: "safari" }, url, browserApp: "/Applications/Safari.app" })).toEqual({
      command: "open",
      args: ["-a", "/Applications/Safari.app", url],
      describes: "/Applications/Safari.app",
    });
  });

  it("gives an explicit Chrome its own app window against the variant's profile", () => {
    const plan = openCommand({
      browser: { kind: "chrome" },
      url,
      installedApp,
      chromeBinary: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      chromeProfileDir: "/home/t/.pi-web-variants/preview/chrome-profile",
    });

    expect(plan.command).toBe("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    expect(plan.args).toEqual([
      "--user-data-dir=/home/t/.pi-web-variants/preview/chrome-profile",
      "--no-first-run",
      "--no-default-browser-check",
      `--app=${url}`,
    ]);
  });

  it("falls back to the system, rather than failing, when nothing was found", () => {
    expect(openCommand({ browser: { kind: "default" }, url })).toEqual({
      command: "open",
      args: [url],
      describes: "the default browser",
    });
  });
});
