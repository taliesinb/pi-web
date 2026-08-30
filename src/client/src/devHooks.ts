import type { SessionStatus } from "./api";
import type { AppState } from "./appState";
import { statusBusy } from "./sessionBusy";

/** Default ceiling for a full agent turn; long turns are legitimate. */
const DEFAULT_TIMEOUT_MS = 120_000;
/** A submitted prompt is expected to make the session busy within this window. */
const READY_START_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_INTERVAL_MS = 150;

/** Schedules `callback` after `ms` milliseconds and returns a cancel function. */
export type DevHookScheduler = (callback: () => void, ms: number) => () => void;

export interface PiWebDevHookDependencies {
    /** Live application state; polled while waiting. */
    readonly getState: () => Pick<AppState, "status" | "selectedSession">;
    /** Submits text exactly as the composer's send button does. */
    readonly submit: (text: string) => void;
}

export interface PiWebDevHookOptions {
    readonly pollIntervalMs?: number;
    readonly scheduler?: DevHookScheduler;
    readonly now?: () => number;
}

/** Flat view of the selected session's work state, for assertions and diagnostics. */
export interface DevSessionStatusSnapshot {
    readonly sessionId: string | undefined;
    readonly ready: boolean;
    readonly isStreaming: boolean;
    readonly isBashRunning: boolean;
    readonly isCompacting: boolean;
    readonly pendingMessageCount: number;
    readonly modelId: string | undefined;
}

/**
 * Browser automation hooks, installed as `window.piWebDevHooks` by dev builds.
 * They let a driving tool submit prompts and await completion through the real
 * send path, without synthesizing pointer or keyboard events in the
 * shadow-DOM editor (which steals focus and is fragile).
 */
export interface PiWebDevHooks {
    /** Whether the selected session accepts a new prompt right now. */
    readonly ready: () => boolean;
    /** Flat snapshot of the selected session's work state; undefined with no session selected. */
    readonly status: () => DevSessionStatusSnapshot | undefined;
    /** Submits text through the composer's send path. Returns immediately. */
    readonly submit: (text: string) => void;
    /** Resolves once the session is ready for a new prompt; immediate when already ready. */
    readonly waitForReady: (timeoutMs?: number) => Promise<void>;
    /**
     * Submits text and resolves once the turn settles and the session is ready
     * again. Rejects if the turn never starts or never settles in time.
     */
    readonly submitAndWait: (text: string, timeoutMs?: number) => Promise<void>;
}

declare global {
    interface Window {
        piWebDevHooks?: PiWebDevHooks;
    }
}

/**
 * Installs the hooks and returns an uninstall function. A later install
 * replaces an earlier one; an earlier uninstall never removes a later install.
 */
export function installPiWebDevHooks(dependencies: PiWebDevHookDependencies, options: PiWebDevHookOptions = {}): () => void {
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const scheduler = options.scheduler ?? defaultScheduler;
    const now = options.now ?? Date.now;
    let uninstalled = false;
    const pendingDelays = new Set<() => void>();

    const selectedStatus = (): SessionStatus | undefined => dependencies.getState().status;
    const snapshot = (): DevSessionStatusSnapshot | undefined => {
        const status = selectedStatus();
        if (status === undefined) return undefined;
        return {
            sessionId: dependencies.getState().selectedSession?.id,
            ready: !statusBusy(status),
            isStreaming: status.isStreaming,
            isBashRunning: status.isBashRunning,
            isCompacting: status.isCompacting,
            pendingMessageCount: status.pendingMessageCount,
            modelId: status.model?.id,
        };
    };

    function delay(ms: number): Promise<void> {
        return new Promise((resolve) => {
            const wake = () => {
                pendingDelays.delete(wake);
                resolve();
            };
            pendingDelays.add(wake);
            scheduler(() => {
                pendingDelays.delete(wake);
                resolve();
            }, ms);
        });
    }

    async function waitFor(predicate: () => boolean, timeoutMs: number, description: string): Promise<void> {
        const deadline = now() + timeoutMs;
        for (;;) {
            if (uninstalled) throw new Error("piWebDevHooks was uninstalled while waiting");
            if (predicate()) return;
            if (now() >= deadline) throw new Error(`piWebDevHooks: gave up after ${String(timeoutMs)}ms waiting for ${description}`);
            await delay(Math.min(pollIntervalMs, Math.max(1, deadline - now())));
        }
    }

    const hooks: PiWebDevHooks = {
        ready: () => !statusBusy(selectedStatus()),
        status: snapshot,
        submit: (text) => { dependencies.submit(text); },
        waitForReady: (timeoutMs = DEFAULT_TIMEOUT_MS) => waitFor(() => !statusBusy(selectedStatus()), timeoutMs, "the session to become ready"),
        submitAndWait: async (text: string, timeoutMs = DEFAULT_TIMEOUT_MS) => {
            hooks.submit(text);
            await waitFor(() => statusBusy(selectedStatus()), Math.min(timeoutMs, READY_START_TIMEOUT_MS), "the turn to start");
            await waitFor(() => !statusBusy(selectedStatus()), timeoutMs, "the turn to settle");
        },
    };

    window.piWebDevHooks = hooks;
    return () => {
        uninstalled = true;
        if (window.piWebDevHooks === hooks) delete window.piWebDevHooks;
        for (const wake of [...pendingDelays]) wake();
        pendingDelays.clear();
    };
}

function defaultScheduler(callback: () => void, ms: number): () => void {
    const handle = setTimeout(callback, ms);
    return () => { clearTimeout(handle); };
}
