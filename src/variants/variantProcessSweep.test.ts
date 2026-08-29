import { describe, expect, it } from "vitest";
import { parseProcessList, pidsHoldingDataDir } from "./variantProcessSweep.js";

/** A `ps eww -A -o pid=,command=` listing, trimmed to the interesting lines. */
const listing = [
  "  501 /sbin/launchd",
  " 1234 node .bin/tsx src/server/sessiond.ts PI_WEB_DATA_DIR=/home/t/.pi-web-variants/preview/pi-web-data PI_WEB_PORT=8507",
  " 1235 node .bin/vite --host 127.0.0.1 PI_WEB_APP_VARIANT=preview PI_WEB_DATA_DIR=/home/t/.pi-web-variants/preview/pi-web-data",
  " 2000 node .bin/tsx src/server/sessiond.ts PI_WEB_DATA_DIR=/home/t/.pi-web PI_WEB_PORT=8504",
  " 2001 node .bin/tsx src/server/sessiond.ts PI_WEB_DATA_DIR=/home/t/.pi-web-variants/agent-preview/pi-web-data",
  " 3000 grep PI_WEB_DATA_DIR=/home/t/.pi-web-variants/preview/pi-web-data-old",
].join("\n");

describe("finding a variant's leftover processes", () => {
  it("reads pids and their environments from the process listing", () => {
    const processes = parseProcessList(listing);

    expect(processes).toHaveLength(6);
    expect(processes[0]).toEqual({ pid: 501, commandLine: "/sbin/launchd" });
    expect(processes[1]?.pid).toBe(1234);
  });

  it("matches every process of one variant", () => {
    const pids = pidsHoldingDataDir(parseProcessList(listing), "/home/t/.pi-web-variants/preview/pi-web-data");

    expect(pids).toEqual([1234, 1235]);
  });

  it("never matches production, another variant, or a longer path that starts the same", () => {
    const preview = pidsHoldingDataDir(parseProcessList(listing), "/home/t/.pi-web-variants/preview/pi-web-data");

    expect(preview).not.toContain(2000);
    expect(preview).not.toContain(2001);
    // 3000's value is `...pi-web-data-old`, a different directory entirely.
    expect(preview).not.toContain(3000);
    expect(pidsHoldingDataDir(parseProcessList(listing), "/home/t/.pi-web")).toEqual([2000]);
  });

  it("leaves out the processes it was told to spare", () => {
    const pids = pidsHoldingDataDir(parseProcessList(listing), "/home/t/.pi-web-variants/preview/pi-web-data", [1234]);

    expect(pids).toEqual([1235]);
  });
});
