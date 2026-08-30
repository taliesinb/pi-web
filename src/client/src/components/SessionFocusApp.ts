import { LitElement, css, html } from "lit";
import { customElement } from "lit/decorators.js";
import type { AskUserSubmission, PromptAttachment } from "../../../shared/apiTypes";
import { installPiWebDevHooks } from "../devHooks";
import { readSessionFocusRoute } from "../route";
import { SessionFocusController } from "../controllers/sessionFocusController";
import "./StatusBar";
import "./ChatView";
import "./PromptEditor";

/**
 * The focused-session page (`/session/<id>`): one session's chat, its status
 * tongue, and the editor, with none of the full app's panels, menus, or
 * dialogs. Layout is a plain three-row flex column; the conversation's overlay
 * paddings are tightened through the chat-view custom properties.
 */
@customElement("session-focus-app")
export class SessionFocusApp extends LitElement {
    private readonly controller: SessionFocusController;
    private unsubscribe: (() => void) | undefined;
    private devHooksUninstall: (() => void) | undefined;

    constructor(controller: SessionFocusController = new SessionFocusController()) {
        super();
        this.controller = controller;
    }

    override connectedCallback(): void {
        super.connectedCallback();
        this.unsubscribe = this.controller.subscribe(() => { this.requestUpdate(); });
        if (import.meta.env.DEV) {
            this.devHooksUninstall = installPiWebDevHooks({
                getState: () => {
                    const state = this.controller.getState();
                    return { status: state.status, selectedSession: state.session };
                },
                submit: (text) => { void this.controller.send(text); },
            });
        }
        const route = readSessionFocusRoute();
        if (route !== undefined) void this.controller.open(route);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.unsubscribe?.();
        this.unsubscribe = undefined;
        this.devHooksUninstall?.();
        this.devHooksUninstall = undefined;
        this.controller.dispose();
    }

    override render() {
        const state = this.controller.getState();
        if (state.phase === "error") {
            return html`<div class="notice" role="alert">${state.error === "" ? "This session could not be opened." : state.error}</div>`;
        }
        if (state.phase === "resolving" || state.session === undefined) {
            return html`<div class="notice">Opening session…</div>`;
        }
        const session = state.session;
        return html`
            <status-bar
                .status=${state.status}
                .activity=${state.activity}
                .isSendingPrompt=${state.sending}
            ></status-bar>
            <chat-view
                class="conversation"
                .sessionId=${session.id}
                .messages=${state.messages}
                .messageStart=${state.messagePageStart}
                .messageEnd=${state.messagePageEnd}
                .messageTotal=${state.messagePageTotal}
                .hasMore=${state.messagePageStart > 0}
                .loadingMore=${state.loadingEarlier}
                .isSendingPrompt=${state.sending}
                .status=${state.status}
                .activity=${state.activity}
                .pendingAsk=${state.pendingAsk}
                .pendingDialogs=${[...state.pendingDialogs]}
                .onSubmitAsk=${(askId: string, submission: AskUserSubmission) => { void this.controller.submitAsk(askId, submission); }}
                .onLoadMore=${() => { void this.controller.loadEarlier(); }}
                .onClearServerQueue=${() => { void this.controller.clearServerQueue(); }}
            ></chat-view>
            <prompt-editor
                .sessionId=${session.id}
                .cwd=${session.cwd}
                machineId="local"
                .canSteer=${state.status?.isStreaming === true}
                .isCompacting=${state.status?.isCompacting === true}
                .canStop=${state.status?.isStreaming === true || state.status?.isBashRunning === true || state.status?.isCompacting === true || (state.status?.pendingMessageCount ?? 0) > 0}
                .status=${state.status}
                .sending=${state.sending}
                .onSend=${(text: string, streamingBehavior?: "steer" | "followUp", attachments?: PromptAttachment[]) => { void this.controller.send(text, streamingBehavior, attachments); }}
                .onStop=${() => { void this.controller.stop(); }}
            ></prompt-editor>
        `;
    }

    static override styles = css`
        :host { display: flex; flex-direction: column; height: 100dvh; min-height: 0; background: var(--pi-bg); color: var(--pi-text); font: 13px system-ui, sans-serif; }
        .notice { margin: auto; color: var(--pi-muted); }
        status-bar { flex: 0 0 auto; }
        .conversation { flex: 1 1 auto; min-height: 0; overflow: hidden; --chat-top-pad: 12px; --chat-bottom-pad: 28px; }
        prompt-editor { flex: 0 0 auto; margin: 0 12px 12px; }
    `;
}

declare global {
    interface HTMLElementTagNameMap {
        "session-focus-app": SessionFocusApp;
    }
}
