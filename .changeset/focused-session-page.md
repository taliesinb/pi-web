---
"@jmfederico/pi-web": minor
---

Add a focused-session page at `/session/<session id>` that renders only the chat: the status tongue, the conversation, and the prompt editor, with no navigation panel, workspace panels, or menus. It also loads only the code those three pieces need, and drives one new small controller instead of the full app state, so it stays usable in background tabs and browser-automation tools. The status bar now shows its model and thinking-effort selectors only when a handler is attached.
