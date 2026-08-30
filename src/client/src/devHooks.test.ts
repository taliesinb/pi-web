// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { SessionInfo, SessionStatus } from "./api";
import { installPiWebDevHooks, type DevHookScheduler, type PiWebDevHooks } from "./devHooks";

function statusWith(overrides: Partial<SessionStatus>): SessionStatus {
    return Object.assign({
        sessionId: "session-1",
        isStreaming: false,
        isCompacting: false,
        isBashRunning: false,
        pendingMessageCount: 0,
        queuedMessages: [],
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        cost: 0,
    }, overrides);
}

function session(id: string): SessionInfo {
    return {
        id,
        cwd: "/tmp/project",
        path: `/tmp/project/.pi/sessions/${id}.jsonl`,
        created: "2026-01-01T00:00:00Z",
        modified: "2026-01-01T00:00:00Z",
        messageCount: 0,
        firstMessage: "",
    };
}

/** Deterministic clock and timer replacement so waits are driven by the test. */
class ManualScheduler {
    private clockMs = 0;
    private pending: { run: () => void; at: number; cancelled: boolean }[] = [];

    readonly now = (): number => this.clockMs;

    readonly schedule: DevHookScheduler = (callback, ms) => {
        const entry = { run: callback, at: this.clockMs + ms, cancelled: false };
        this.pending.push(entry);
        return () => { entry.cancelled = true; };
    };

    advance(ms: number): void {
        this.clockMs += ms;
        for (;;) {
            const due = this.pending.filter((entry) => !entry.cancelled && entry.at <= this.clockMs);
            if (due.length === 0) return;
            for (const entry of due) {
                entry.cancelled = true;
                entry.run();
            }
        }
    }
}

function drainMicrotasks(): Promise<void> {
    return Promise.resolve().then(() => undefined).then(() => undefined).then(() => undefined);
}

/** Poll interval the harness installs; one pump elapses exactly one poll. */
const POLL_MS = 10;

interface Harness {
    readonly scheduler: ManualScheduler;
    readonly submitted: string[];
    readonly hooks: PiWebDevHooks;
    setStatus(status: SessionStatus | undefined): void;
    /** Elapses one poll interval and lets the wait loop take the new state in. */
    pump(): Promise<void>;
    uninstall(): void;
}

function harness(initialStatus: SessionStatus | undefined): Harness {
    const scheduler = new ManualScheduler();
    const submitted: string[] = [];
    let status = initialStatus;
    const uninstall = installPiWebDevHooks({
        getState: () => ({ status, selectedSession: status === undefined ? undefined : session("session-1") }),
        submit: (text) => { submitted.push(text); },
    }, { pollIntervalMs: POLL_MS, scheduler: scheduler.schedule, now: scheduler.now });
    const hooks = window.piWebDevHooks;
    if (hooks === undefined) throw new Error("installPiWebDevHooks did not install the window global");
    return {
        scheduler,
        submitted,
        hooks,
        setStatus: (next) => { status = next; },
        pump: async () => {
            scheduler.advance(POLL_MS);
            await drainMicrotasks();
        },
        uninstall,
    };
}

describe("installPiWebDevHooks", () => {
    it("installs the window global and removes it on uninstall", () => {
        const scheduler = new ManualScheduler();
        const uninstall = installPiWebDevHooks({ getState: () => ({ status: undefined, selectedSession: undefined }), submit: () => undefined }, { scheduler: scheduler.schedule, now: scheduler.now });
        expect(window.piWebDevHooks).toBeDefined();
        uninstall();
        expect(window.piWebDevHooks).toBeUndefined();
    });

    it("an earlier uninstall never removes a later install", () => {
        const scheduler = new ManualScheduler();
        const first = installPiWebDevHooks({ getState: () => ({ status: undefined, selectedSession: undefined }), submit: () => undefined }, { scheduler: scheduler.schedule, now: scheduler.now });
        const second = installPiWebDevHooks({ getState: () => ({ status: undefined, selectedSession: undefined }), submit: () => undefined }, { scheduler: scheduler.schedule, now: scheduler.now });
        first();
        expect(window.piWebDevHooks).toBeDefined();
        second();
        expect(window.piWebDevHooks).toBeUndefined();
    });
});

describe("piWebDevHooks", () => {
    it("reports the selected session's work state", () => {
        const env = harness(statusWith({ isStreaming: true, model: { id: "glm-5.3-flash", provider: "zai-coding-cn" } }));
        expect(env.hooks.ready()).toBe(false);
        expect(env.hooks.status()).toMatchObject({ sessionId: "session-1", ready: false, isStreaming: true, modelId: "glm-5.3-flash" });
    });

    it("treats a missing session as ready with no snapshot", () => {
        const env = harness(undefined);
        expect(env.hooks.ready()).toBe(true);
        expect(env.hooks.status()).toBeUndefined();
    });

    it("counts queued messages as not ready", () => {
        const env = harness(statusWith({ pendingMessageCount: 2 }));
        expect(env.hooks.ready()).toBe(false);
    });

    it("submits through the send path", () => {
        const env = harness(undefined);
        env.hooks.submit("hello");
        expect(env.submitted).toEqual(["hello"]);
    });

    it("waitForReady resolves immediately when ready", async () => {
        const env = harness(undefined);
        await expect(env.hooks.waitForReady(1000)).resolves.toBeUndefined();
    });

    it("waitForReady waits for a busy session to settle", async () => {
        const env = harness(statusWith({ isStreaming: true }));
        const promise = env.hooks.waitForReady(5000);
        await env.pump();
        env.setStatus(statusWith({}));
        await env.pump();
        await expect(promise).resolves.toBeUndefined();
    });

    it("waitForReady rejects when the timeout passes", async () => {
        const env = harness(statusWith({ isStreaming: true }));
        const promise = env.hooks.waitForReady(100);
        await env.pump();
        env.scheduler.advance(200);
        await expect(promise).rejects.toThrow(/gave up after 100ms/);
        await expect(promise).rejects.toThrow(/become ready/);
    });

    it("submitAndWait submits, waits for the turn to start, then to settle", async () => {
        const env = harness(undefined);
        const promise = env.hooks.submitAndWait("write me a haiku", 5000);
        expect(env.submitted).toEqual(["write me a haiku"]);
        await env.pump();
        env.setStatus(statusWith({ isStreaming: true }));
        await env.pump();
        env.setStatus(statusWith({}));
        await env.pump();
        await expect(promise).resolves.toBeUndefined();
        expect(env.submitted).toEqual(["write me a haiku"]);
    });

    it("submitAndWait rejects when the turn never starts", async () => {
        const env = harness(undefined);
        const promise = env.hooks.submitAndWait("hello", 100);
        expect(env.submitted).toEqual(["hello"]);
        await env.pump();
        env.scheduler.advance(200);
        await expect(promise).rejects.toThrow(/turn to start/);
    });

    it("uninstall rejects a pending wait", async () => {
        const env = harness(statusWith({ isStreaming: true }));
        const promise = env.hooks.waitForReady(60_000);
        await env.pump();
        env.uninstall();
        await drainMicrotasks();
        await expect(promise).rejects.toThrow(/uninstalled/);
    });
});
