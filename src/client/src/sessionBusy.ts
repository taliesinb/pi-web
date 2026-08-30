import type { SessionStatus } from "./api";

/**
 * Whether the selected session still has work in flight: a streaming response,
 * a running bash tool, a compaction, or queued messages waiting to run.
 * Single owner of the "busy" definition shared by the prompt editor and the
 * browser automation hooks.
 */
export function statusBusy(status: SessionStatus | undefined): boolean {
    return status !== undefined && (status.isStreaming || status.isBashRunning || status.isCompacting || status.pendingMessageCount > 0);
}
