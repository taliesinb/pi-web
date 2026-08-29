---
"@jmfederico/pi-web": minor
---

Serve each instance's own web app manifest, icons and favicons, painted from the new `app.name`, `app.color` and `app.variant` config keys, so a browser installs PI WEB as an app named and coloured for the instance it came from. The browser tab now carries the instance too. Adds `npm run variant:create` and `npm run variant:serve` for running a second instance from a checkout with its own state, port and identity.
