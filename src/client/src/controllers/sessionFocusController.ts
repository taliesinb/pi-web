import type { AskUserSubmission, MessagePage, PendingAskUser, PendingExtensionDialog, PromptAttachment, Project, SessionActivity, SessionInfo, SessionRef, SessionStatus, Workspace } from "../../../shared/apiTypes";
import { api } from "../api";
import type { ChatLine } from "../components/shared";
import { ChatTranscriptStore } from "../chatTranscriptStore";
import { SessionSocket, type SessionUiEvent } from "../sessionSocket";

const MESSAGE_PAGE_SIZE = 100;

/** Browser API surface the focus page needs; structural so tests can fake it. */
export type SessionFocusApi = Pick<typeof api, "projects" | "workspaces" | "sessions" | "messages" | "status" | "streamSnapshot" | "prompt" | "abort" | "clearQueue" | "submitAsk">;

export interface SessionFocusSocket {
    connect(session: SessionRef, onEvent: (event: SessionUiEvent) => void, onReconnect?: () => void, machineId?: string, onInitialOpen?: () => void): void;
    setHandler(onEvent: (event: SessionUiEvent) => void): void;
    close(): void;
}

export interface SessionFocusState {
    /** `resolving` until the id has been located and the join snapshot applied. */
    readonly phase: "resolving" | "ready" | "error";
    readonly session: SessionInfo | undefined;
    readonly messages: ChatLine[];
    readonly messagePageStart: number;
    readonly messagePageEnd: number;
    readonly messagePageTotal: number;
    readonly loadingEarlier: boolean;
    readonly status: SessionStatus | undefined;
    readonly activity: SessionActivity | undefined;
    /** Daemon-owned projection, mirrored from the latest status. */
    readonly pendingAsk: PendingAskUser | undefined;
    readonly pendingDialogs: readonly PendingExtensionDialog[];
    readonly sending: boolean;
    readonly error: string;
}

export interface SessionFocusControllerOptions {
    readonly api?: SessionFocusApi;
    readonly socket?: SessionFocusSocket;
    /** Machine the session lives on; the focus page does not switch machines. */
    readonly machineId?: string;
    /** Batches high-frequency stream updates; defaults to one render per frame. */
    readonly scheduleNotify?: (notify: () => void) => () => void;
}

const initialState: SessionFocusState = {
    phase: "resolving",
    session: undefined,
    messages: [],
    messagePageStart: 0,
    messagePageEnd: 0,
    messagePageTotal: 0,
    loadingEarlier: false,
    status: undefined,
    activity: undefined,
    pendingAsk: undefined,
    pendingDialogs: [],
    sending: false,
    error: "",
};

/**
 * A minimal session controller for the focused-session page: one session, its
 * transcript, status, prompts, and asks. It follows the same join protocol as
 * the main SessionController (buffer socket events, apply a join snapshot of
 * page + status + stream partial, drop buffered events at or below the
 * snapshot's sequence watermark) without the project, machine, notification,
 * and navigation machinery the full app needs.
 */
export class SessionFocusController {
    private state: SessionFocusState = initialState;
    private readonly listeners = new Set<() => void>();
    private readonly transcripts = new ChatTranscriptStore();
    private readonly apiClient: SessionFocusApi;
    private readonly socket: SessionFocusSocket;
    private readonly machineId: string;
    private readonly scheduleNotify: (notify: () => void) => () => void;
    private notifyCancel: (() => void) | undefined;
    private notifyScheduled = false;
    private openToken = 0;
    private streamWatermark: { sessionId: string; seq: number } | undefined;
    private disposed = false;

    constructor(options: SessionFocusControllerOptions = {}) {
        this.apiClient = options.api ?? api;
        this.socket = options.socket ?? new SessionSocket();
        this.machineId = options.machineId ?? "local";
        this.scheduleNotify = options.scheduleNotify ?? defaultScheduleNotify;
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    getState(): SessionFocusState {
        return this.state;
    }

    /** Resolves the id, joins the session's live channel, and loads the transcript. */
    async open(sessionId: string): Promise<void> {
        const token = ++this.openToken;
        this.set({ phase: "resolving", error: "" });
        try {
            const session = await this.resolveSession(sessionId);
            if (!this.isCurrent(token)) return;
            const ref = sessionRef(session);
            const buffered: SessionUiEvent[] = [];
            this.socket.connect(
                ref,
                (event) => { buffered.push(event); },
                () => { void this.refresh(session, token); },
                this.machineId,
            );
            await this.refresh(session, token, buffered);
            if (!this.isCurrent(token)) return;
            this.set({ phase: "ready" });
        } catch (error) {
            if (!this.isCurrent(token)) return;
            this.socket.close();
            this.set({ phase: "error", error: errorMessage(error) });
        }
    }

    async loadEarlier(): Promise<void> {
        const { session, messagePageStart, loadingEarlier } = this.state;
        if (session === undefined || loadingEarlier || messagePageStart <= 0) return;
        this.set({ loadingEarlier: true });
        try {
            const page = await this.apiClient.messages(sessionRef(session), { before: messagePageStart, limit: MESSAGE_PAGE_SIZE }, this.machineId);
            this.applyTranscriptView(session.id, page);
        } catch (error) {
            this.set({ error: errorMessage(error) });
        } finally {
            this.set({ loadingEarlier: false });
        }
    }

    async send(text: string, streamingBehavior?: "steer" | "followUp", attachments?: PromptAttachment[]): Promise<void> {
        const { session } = this.state;
        if (session === undefined) return;
        this.set({ sending: true });
        try {
            await this.apiClient.prompt(sessionRef(session), text, streamingBehavior, this.machineId, attachments);
        } catch (error) {
            this.set({ error: errorMessage(error) });
        } finally {
            this.set({ sending: false });
        }
    }

    async stop(): Promise<void> {
        const { session } = this.state;
        if (session === undefined) return;
        try {
            await this.apiClient.abort(sessionRef(session), this.machineId);
        } catch (error) {
            this.set({ error: errorMessage(error) });
        }
    }

    async clearServerQueue(): Promise<void> {
        const { session } = this.state;
        if (session === undefined) return;
        try {
            const status = await this.apiClient.clearQueue(sessionRef(session), this.machineId);
            this.applyStatus(status);
        } catch (error) {
            this.set({ error: errorMessage(error) });
        }
    }

    async submitAsk(askId: string, submission: AskUserSubmission): Promise<void> {
        const { session } = this.state;
        if (session === undefined) return;
        try {
            await this.apiClient.submitAsk(sessionRef(session), askId, submission, this.machineId);
        } catch (error) {
            this.set({ error: errorMessage(error) });
        }
    }

    dispose(): void {
        this.disposed = true;
        this.openToken += 1;
        this.notifyCancel?.();
        this.notifyCancel = undefined;
        this.socket.close();
        this.listeners.clear();
    }

    /**
     * The focus route knows only a session id, but every per-session endpoint
     * needs the session's working directory, so the id is located by walking
     * the machine's projects, workspaces, and session lists once.
     */
    private async resolveSession(sessionId: string): Promise<SessionInfo> {
        const projects: Project[] = await this.apiClient.projects(this.machineId);
        for (const project of projects) {
            const workspaces: Workspace[] = await this.apiClient.workspaces(project.id, this.machineId);
            for (const workspace of workspaces) {
                const sessions = await this.apiClient.sessions(workspace.path, this.machineId);
                const found = sessions.find((session) => session.id === sessionId);
                if (found !== undefined) return found;
            }
        }
        throw new Error(`session not found: ${sessionId}`);
    }

    private async refresh(session: SessionInfo, token: number, buffered?: SessionUiEvent[]): Promise<void> {
        const ref = sessionRef(session);
        const [page, status, snapshot] = await Promise.all([
            this.apiClient.messages(ref, { limit: MESSAGE_PAGE_SIZE }, this.machineId),
            this.apiClient.status(ref, this.machineId),
            this.apiClient.streamSnapshot(ref, this.machineId),
        ]);
        if (!this.isCurrent(token)) return;
        // Seed the in-flight partial assistant message on top of committed
        // history and record the snapshot's sequence as the watermark: buffered
        // and live events at or below it are already reflected here.
        const view = this.transcripts.mergeHistory(session.id, page);
        const messages = this.transcripts.seedStreamingPartial(view.messages, snapshot.partial);
        this.streamWatermark = { sessionId: session.id, seq: snapshot.seq };
        this.applyStatus(status);
        this.set({
            session,
            messages,
            messagePageStart: view.messagePageStart,
            messagePageEnd: view.messagePageEnd,
            messagePageTotal: view.messagePageTotal,
        });
        if (buffered !== undefined) {
            for (const event of buffered.splice(0)) this.applyEvent(event);
            this.socket.setHandler((event) => { this.applyEvent(event); });
        }
    }

    private applyEvent(event: SessionUiEvent): void {
        if (this.disposed) return;
        const watermark = this.streamWatermark;
        if (watermark !== undefined && watermark.sessionId === this.state.session?.id && event.seq !== undefined && event.seq <= watermark.seq) return;
        if (event.type === "status.update") {
            this.applyStatus(event.status);
            return;
        }
        if (event.type === "activity.update") {
            this.set({ activity: event.activity });
            return;
        }
        // Ask, dialog, naming, and notification frames are carried by the
        // status projection or deliberately out of scope for the focus page.
        const messages = this.transcripts.applyLiveEvent(this.state.messages, event);
        if (messages !== undefined) this.set({ messages });
    }

    private applyStatus(status: SessionStatus): void {
        this.set({
            status,
            pendingAsk: status.pendingAsk,
            pendingDialogs: status.pendingDialogs ?? [],
        });
    }

    private applyTranscriptView(sessionId: string, page: MessagePage): void {
        const view = this.transcripts.mergeHistory(sessionId, page);
        this.set({
            messages: view.messages,
            messagePageStart: view.messagePageStart,
            messagePageEnd: view.messagePageEnd,
            messagePageTotal: view.messagePageTotal,
        });
    }

    private isCurrent(token: number): boolean {
        return !this.disposed && token === this.openToken;
    }

    private set(patch: Partial<SessionFocusState>): void {
        this.state = { ...this.state, ...patch };
        if (this.notifyScheduled) return;
        this.notifyScheduled = true;
        this.notifyCancel = this.scheduleNotify(() => {
            this.notifyScheduled = false;
            for (const listener of [...this.listeners]) listener();
        });
    }
}

function sessionRef(session: SessionInfo): SessionRef {
    return { id: session.id, cwd: session.cwd };
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function defaultScheduleNotify(notify: () => void): () => void {
    // setTimeout rather than requestAnimationFrame: rAF is suspended for hidden
    // tabs, so a page left in the background would never hear state changes.
    // Throttled background tabs still fire timers, just less often.
    const handle = setTimeout(notify, 16);
    return () => { clearTimeout(handle); };
}
