import { describe, expect, it } from "vitest";
import { focusStatusWith, sessionFocusHarness } from "./sessionFocusController.testSupport";

describe("SessionFocusController", () => {
    it("resolves the id by walking projects and workspaces, then joins", async () => {
        const env = sessionFocusHarness();
        await env.open();
        const state = env.controller.getState();
        expect(state.phase).toBe("ready");
        expect(state.session?.id).toBe("s1");
        expect(env.socket.connected).toEqual([{ id: "s1", cwd: "/tmp/project" }]);
        expect(env.messageRequests).toEqual([{ before: undefined, limit: 100 }]);
    });

    it("reports an error phase when the id matches no session", async () => {
        const env = sessionFocusHarness({ sessions: [] });
        await env.open();
        const state = env.controller.getState();
        expect(state.phase).toBe("error");
        expect(state.error).toContain("session not found");
        expect(env.socket.closed).toBe(true);
    });

    it("drops buffered events at or below the join watermark and applies later ones", async () => {
        const env = sessionFocusHarness();
        await env.open();
        env.socket.emit({ type: "status.update", status: focusStatusWith({ model: { id: "old", provider: "x" } }), seq: 5 });
        env.socket.emit({ type: "status.update", status: focusStatusWith({ model: { id: "new", provider: "x" } }), seq: 6 });
        expect(env.controller.getState().status?.model?.id).toBe("new");
    });

    it("streams transcript deltas onto the messages", async () => {
        const env = sessionFocusHarness();
        await env.open();
        env.socket.emit({ type: "assistant.delta", text: "Hello", seq: 6 });
        const messages = env.controller.getState().messages;
        expect(messages).toHaveLength(1);
        expect(messages[0]?.parts.some((part) => part.type === "text" && part.text.includes("Hello"))).toBe(true);
    });

    it("sends prompts through the api with the resolved session ref", async () => {
        const env = sessionFocusHarness();
        await env.open();
        await env.controller.send("hello", "steer");
        expect(env.prompts).toEqual([{ ref: { id: "s1", cwd: "/tmp/project" }, text: "hello", streamingBehavior: "steer" }]);
    });

    it("loads earlier pages before the current start", async () => {
        const env = sessionFocusHarness({ page: { messages: [], start: 40, total: 100 } });
        await env.open();
        expect(env.controller.getState().messagePageStart).toBe(40);
        await env.controller.loadEarlier();
        expect(env.messageRequests[1]).toEqual({ before: 40, limit: 100 });
    });

    it("notifies subscribers of state changes", async () => {
        const env = sessionFocusHarness();
        let notifications = 0;
        const unsubscribe = env.controller.subscribe(() => { notifications += 1; });
        await env.open();
        expect(notifications).toBeGreaterThan(0);
        unsubscribe();
    });
});
