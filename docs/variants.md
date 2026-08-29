# Variants

A variant is a second PI WEB, running from the same checkout, with state of its own. It opens on the projects and transcripts you already have, and writes to none of them. Use one to try a change, to drive the UI from a browser automation tool, or to keep a second instance open while production stays as it is.

Variants are a development facility: `npm run` scripts in a checkout, not part of `pi-web` itself. `pi-web install`, `start`, `stop`, `status` and `logs` continue to mean production's installed services and nothing else.

## Creating and running one

```sh
npm run variant:create preview                            # writes variants/preview.json
npm run variant:serve preview -- --copy-from prod         # first run: copy production's state
npm run variant:serve preview                             # later runs: use the state as it is
```

`variant:create` picks the first free even port pair at or above 8506, skipping ports other variant files already claim, derives a colour from the name, and writes the settings. Edit that file afterwards to change any of it:

```json
{
  "port": 8506,
  "appColor": "#006a8e",
  "hotReload": true
}
```

| Key | Meaning |
| --- | --- |
| `port` | The port a browser talks to. Even, because a hot-reloading variant also uses `port + 1` for its API. |
| `appColor` | The icon tile, as `#rrggbb`. Derived from the name when absent. |
| `appName` | The name before the variant suffix, defaulting to `pi web`. |
| `hotReload` | Run the client through vite, with the API on `port + 1`. Needs a checkout. |

`variant:serve` runs in the foreground and stops when you stop it. The settings file is mandatory: a variant with no settings is an error naming `variant:create`, so a mistyped name cannot quietly bring up an empty instance.

## State

Each variant keeps everything under one directory, `~/.pi-web-variants/<name>/` (or `$PI_WEB_VARIANTS_DIR/<name>/`):

| Directory | Stands in for |
| --- | --- |
| `pi-web-config/config.json` | `$PI_WEB_CONFIG`, usually `~/.config/pi-web/config.json` |
| `pi-web-data/` | `$PI_WEB_DATA_DIR`, usually `~/.pi-web` |
| `pi-coding-agent/` | `$PI_CODING_AGENT_DIR`, usually `~/.pi/agent` |

Where a source is given, the copy uses the filesystem's own cloning, so on APFS and on reflink filesystems it is near-instant and costs no space until something is written.

Four entries are left behind, because copying them would tie the variant to the instance it came from: the session daemon's socket, `sessiond-owner.json`, `logs/`, and the archived sessions. One is rewritten: pi's `settings.json` loses an absolute `sessionDir`, which would otherwise send the variant's own sessions back into the source's session directory.

Sources are `prod`, `blank`, or another variant's name:

```sh
npm run variant:serve preview -- --copy-from blank        # create empty if it does not exist
npm run variant:serve preview -- --overwrite-from prod    # discard it and copy production again
npm run variant:serve second -- --copy-from preview       # branch one variant from another
```

`--copy-from` creates the state only when it is missing; `--overwrite-from` deletes what is there first. Deleting is confined to one variant's own directory inside the variants directory: the path is checked to be exactly that, and refused if it is or contains `~/.pi`, the data directory, the agent directory or the config file. `prod` is not a name a variant may take.

Project-local state under `<project>/.pi-web/`, such as uploads and attachments, is not redirected: a variant writes those into the project itself, as production does.

## Production alongside variants

A variant runs the checkout live, so anything you edit while working on one restarts that variant. Production should therefore run a build rather than the sources, or every edit restarts it too.

`pi-web install` writes service definitions pointing at the package that invoked it, which is normally the globally installed one, and `pi-web install --dev` runs the checkout's `dev:web` and `dev:client`, both of which watch. To run your own checkout as production services instead:

```sh
npm run prod:install
```

That builds, then installs the services from the build, so they run `dist/` with no watcher: `node <checkout>/dist/server/index.js`. Editing sources after that changes nothing until you run it again. Rebuilding while those services are up does replace the files they read, so rebuild deliberately rather than in a loop.

## Telling instances apart

A variant serves its own manifest, icons and favicons, so a browser installs it as an app of its own. The name in the Dock is the mark plus the variant name, the tile colour comes from the variant's settings, and the browser tab carries the variant too. See [Installable app identity](config#installable-app-identity) for the underlying config keys.

Because each instance listens on its own port, and a browser keys an installed app by origin, production and every variant stay separate applications with separate windows and separate cookies.
