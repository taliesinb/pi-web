// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionFocusHarness } from "../controllers/sessionFocusController.testSupport";
import { ChatView } from "./ChatView";
import { SessionFocusApp } from "./SessionFocusApp";

afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
});

async function mountReadyElement(): Promise<SessionFocusApp> {
    const env = sessionFocusHarness();
    await env.controller.open("s1");
    const element = new SessionFocusApp(env.controller);
    document.body.append(element);
    await element.updateComplete;
    return element;
}

describe("SessionFocusApp", () => {
    it("renders status bar, chat view, and prompt editor for the opened session", async () => {
        const element = await mountReadyElement();
        const shadow = element.shadowRoot;
        if (shadow === null) throw new Error("missing shadow root");
        const chatView = shadow.querySelector("chat-view");
        expect(shadow.querySelector("status-bar")).not.toBeNull();
        expect(chatView).not.toBeNull();
        if (!(chatView instanceof ChatView)) throw new Error("chat-view is not a ChatView");
        expect(chatView.sessionId).toBe("s1");
        expect(shadow.querySelector("prompt-editor")).not.toBeNull();
    });

    it("shows the resolving notice before the session opens", async () => {
        const element = new SessionFocusApp(sessionFocusHarness().controller);
        document.body.append(element);
        await element.updateComplete;
        expect(element.shadowRoot?.textContent).toContain("Opening session");
        expect(element.shadowRoot?.querySelector("chat-view")).toBeNull();
    });

    it("shows the error notice when the session cannot be resolved", async () => {
        const env = sessionFocusHarness({ sessions: [] });
        await env.controller.open("s1");
        const element = new SessionFocusApp(env.controller);
        document.body.append(element);
        await element.updateComplete;
        expect(element.shadowRoot?.textContent).toContain("session not found");
    });

    it("drives the controller from the focused-session path", async () => {
        window.history.replaceState({}, "", "/session/s1");
        const env = sessionFocusHarness();
        const element = new SessionFocusApp(env.controller);
        document.body.append(element);
        await vi.waitFor(() => { expect(env.controller.getState().phase).toBe("ready"); });
        await element.updateComplete;
        expect(element.shadowRoot?.querySelector("chat-view")).not.toBeNull();
    });
});
