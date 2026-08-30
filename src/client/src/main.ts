import { readSessionFocusRoute } from "./route";

const mount = document.getElementById("app");
if (mount === null) throw new Error("missing #app mount element");

// The focused-session page is a deliberately small bundle: it loads only the
// chat column and its controller, never the full app shell.
if (readSessionFocusRoute() !== undefined) {
    void import("./components/SessionFocusApp").then(() => { mount.replaceChildren(document.createElement("session-focus-app")); });
} else {
    void import("./components/PiWebApp").then(() => { mount.replaceChildren(document.createElement("pi-web-app")); });
}
