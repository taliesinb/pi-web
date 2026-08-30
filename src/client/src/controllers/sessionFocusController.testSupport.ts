import type { SessionInfo, SessionRef, SessionStatus } from "../../../shared/apiTypes";
import type { SessionUiEvent } from "../sessionSocket";
import { SessionFocusController, type SessionFocusApi, type SessionFocusSocket } from "./sessionFocusController";

/** Runs notifications synchronously so tests never wait for a frame. */
export const immediateSchedule = (notify: () => void): (() => void) => {
    notify();
    return () => undefined;
};

export function focusStatusWith(overrides: Partial<SessionStatus>): SessionStatus {
    return Object.assign({
        sessionId: "s1",
        isStreaming: false,
        isCompacting: false,
        isBashRunning: false,
        pendingMessageCount: 0,
        queuedMessages: [],
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        cost: 0,
    }, overrides);
}

export function focusSessionInfo(): SessionInfo {
    return {
        id: "s1",
        cwd: "/tmp/project",
        path: "/tmp/project/.pi/sessions/s1.jsonl",
        created: "2026-01-01T00:00:00Z",
        modified: "2026-01-01T00:00:00Z",
        messageCount: 0,
        firstMessage: "",
    };
}

export class RecordingFocusSocket implements SessionFocusSocket {
    readonly connected: SessionRef[] = [];
    closed = false;
    private handler: ((event: SessionUiEvent) => void) | undefined;

    connect(session: SessionRef, onEvent: (event: SessionUiEvent) => void): void {
        this.connected.push(session);
        this.handler = onEvent;
    }

    setHandler(onEvent: (event: SessionUiEvent) => void): void {
        this.handler = onEvent;
    }

    close(): void {
        this.closed = true;
    }

    emit(event: SessionUiEvent): void {
        this.handler?.(event);
    }
}

export interface SessionFocusHarness {
    readonly socket: RecordingFocusSocket;
    readonly prompts: { ref: SessionRef; text: string; streamingBehavior?: "steer" | "followUp" }[];
    readonly messageRequests: { before?: number | undefined; limit?: number | undefined }[];
    readonly controller: SessionFocusController;
    open(): Promise<void>;
}

export function sessionFocusHarness(overrides: { sessions?: SessionInfo[]; page?: { messages: unknown[]; start: number; total: number } } = {}): SessionFocusHarness {
    const socket = new RecordingFocusSocket();
    const prompts: SessionFocusHarness["prompts"] = [];
    const messageRequests: SessionFocusHarness["messageRequests"] = [];
    const page = overrides.page ?? { messages: [], start: 0, total: 0 };
    const api: SessionFocusApi = {
        projects: () => Promise.resolve([{ id: "p1", name: "project", path: "/tmp/project", createdAt: "2026-01-01T00:00:00Z" }]),
        workspaces: () => Promise.resolve([{ id: "w1", projectId: "p1", path: "/tmp/project", label: "project", isMain: true, effectiveConfig: {} }]),
        sessions: () => Promise.resolve(overrides.sessions ?? [focusSessionInfo()]),
        messages: (_ref, options) => {
            messageRequests.push({ before: options?.before, limit: options?.limit });
            return Promise.resolve(page);
        },
        status: () => Promise.resolve(focusStatusWith({})),
        streamSnapshot: () => Promise.resolve({ seq: 5, partial: null }),
        prompt: (ref, text, streamingBehavior?) => {
            prompts.push({ ref, text, ...(streamingBehavior === undefined ? {} : { streamingBehavior }) });
            return Promise.resolve({ accepted: true });
        },
        abort: () => Promise.resolve({ aborted: true }),
        clearQueue: () => Promise.resolve(focusStatusWith({})),
        submitAsk: () => Promise.resolve({ result: "closed", sessionStatus: focusStatusWith({}) }),
    };
    const controller = new SessionFocusController({ api, socket, scheduleNotify: immediateSchedule });
    return {
        socket,
        prompts,
        messageRequests,
        controller,
        open: () => controller.open("s1"),
    };
}
