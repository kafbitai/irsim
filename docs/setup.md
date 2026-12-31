# Setup

This page holds the long material behind the [install line](../README.md#install): what a machine needs, how the install script and the agent connectors work, and what to check when one of them does not.

## Prerequisites

- Node 22 or newer. `bin/irsim`, the canvas server and the connectors run on it. `install.sh` needs any `node` to run and prints a warning when the major version is below 22.
- `bun` for `install.sh --local`, which builds a checkout with `scripts/build-release.sh`, and for the app in `app/`.
- `curl`, or `gh` installed and authenticated. The install script downloads the release with `gh` when it can, else with `curl`.
- A Chromium-family browser for `design_canvas check` and the board thumbnails. See [Browsers](#browsers).
- `git`, for the `irsim doctor` git checks and `irsim update`.
- The agent harness you use, with its connector from [Agent connectors](#agent-connectors).

## Set up with your agent

Paste this into a coding agent session in the project you want to set up. It asks before it installs a toolchain and it never downloads a browser.

```text
Set up irsim in this project and report back. Do not commit, push, tag or merge anything.

1. Check the machine. Report and stop, without installing anything yourself, when one of these is missing or too old:
   - node 22 or newer (node --version)
   - curl, or gh installed and authenticated
   - git
2. Install the release:
   curl -fsSL https://raw.githubusercontent.com/kafbitai/irsim/main/install.sh | bash
   Read the whole output. The lines after "next:" are the first commands to run below. A warning that starts with "install:" at the end is not a failure; keep going and include it in your report.
3. Make sure irsim is on PATH: run `irsim --version`. When the command is not found, add ~/.local/bin to PATH in the shell profile this machine uses, then open a new shell and check again.
4. Install the connector for the agent harness you are running in, and only that one. The commands per harness are listed at https://github.com/kafbitai/irsim/blob/main/docs/setup.md#agent-connectors. Ask before installing anything that is not listed there.
5. Run `irsim init` in the project root. It writes .irsim.json, adds .irsim/ to .gitignore, and adds a managed block to AGENTS.md and CLAUDE.md. Report the files it created or changed.
6. Check for a browser: run `irsim doctor` and read the Runtime group. When it reports no browser, report that `design_canvas check` and the thumbnails will not work, and ask the person to install Chrome, Chromium, Brave or Edge, or to set IRSIM_BROWSER to the executable of one that is already installed. Do not download a browser.
7. Start the canvas with `irsim serve` in the background, and report the URL it prints.

Report what you ran, what it changed, the irsim version, the canvas URL, and anything from steps 2, 5 and 6 that needs a decision. Never run git commit, git push, git tag or a merge.
```

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/kafbitai/irsim/main/install.sh | bash
```

The script downloads the release with `curl`, or with `gh` when it is installed and authenticated.

Pass flags through `bash -s --`:

```bash
curl -fsSL https://raw.githubusercontent.com/kafbitai/irsim/main/install.sh | bash -s -- --version 0.2.1
```

Flags:

- `--version <v>`: release to install (`0.2.1` or `v0.2.1`), default the latest.
- `--local [<dir>]`: build and install a checkout of this repository, default the folder of `install.sh` or the current folder. It needs `bun`, always builds, and installs into a new folder, `$IRSIM_PREFIX/<version>+local.<UTC time>-<pid>`. See [Local builds and running servers](#local-builds-and-running-servers).
- `--force`: download and install a release again that is already installed. The new copy goes into `$IRSIM_PREFIX/<version>+release.<UTC time>-<pid>`.
- `-h`, `--help`: print the usage.

Variables:

- `IRSIM_VERSION`: release to install, default the latest. `--version` overrides it.
- `IRSIM_PREFIX`: install folder, default `~/.local/share/irsim`.
- `IRSIM_BIN_DIR`: folder of the `irsim` link, default `~/.local/bin`.
- `IRSIM_BROWSER`: the browser executable to use, default one found on the machine. See [Browsers](#browsers).

The script installs into `$IRSIM_PREFIX/<version>`, points `$IRSIM_PREFIX/current` at it and links `~/.local/bin/irsim` to `current/bin/irsim`. A release that is already installed is not downloaded again: the script makes it current. Every path that ends in a working install prints the next commands, and the browser warning from [Browsers](#browsers) after them.

### Local builds and running servers

A running server reads its pages and scripts from the folder it was started from. An install never writes to a folder that exists: it extracts the build next to the others, runs it once, and then switches `current` in one rename. A server that was started before the install keeps its files.

After the switch the script prints each running server on an older build, with the command that moves it to the new one. The script does not restart any server. A running canvas still restarts itself when the new build has a newer version number than its own, see [Update and uninstall](#update-and-uninstall). A local build of the same version does not trigger that. `irsim serve` in a project whose server runs an older build restarts that server on its port, and the canvas offers the same restart in its sidebar. A server started from a build that still used the `<version>-local` folder does not offer that restart for a local build of the same version, because it compares `<version>+local.<UTC time>-<pid>` with its own version, so restart it with the command the installer prints.

An install with `--local` or `--force` then removes the builds that nothing uses. It keeps:

- the current build and the build that was current before it,
- each build that a running server or a connected `irsim bridge mcp` process uses,
- releases installed as `$IRSIM_PREFIX/<version>`, which `irsim update` cleans up.

One build takes about 110 MB. A build that a server still used is removed by the first install after that server stops.

To go back to the previous build, point `current` at its folder and run `irsim serve` again in the project:

```bash
ls ~/.local/share/irsim
ln -sfn '<folder>' ~/.local/share/irsim/current
```

An install that fails or is stopped before the switch leaves `current` as it was. When it is stopped during the build, it stops the build too. Two installs at the same time run one after the other, and an install also waits for a build that outlived its killed installer. A `<version>-local` folder from an older installer stays until nothing uses it. The old installer still replaces that folder in place, so run `install.sh` from a checkout that has this change.

Install the Claude Code plugin:

```bash
claude plugin marketplace add kafbitai/irsim && claude plugin install irsim@kafbit
```

## Browsers

`design_canvas {action: "check"}`, `POST /api/boards/<Board>/check` and the board thumbnails below 25% zoom need a Chromium-family browser. irsim runs the one that is on the machine and never downloads one.

The app takes the first candidate that is an executable file, in this order:

1. `IRSIM_BROWSER`, when it is set and not empty. A set `IRSIM_BROWSER` that is not an executable file is not replaced by another browser: `launchChromium` throws `IRSIM_BROWSER is not an executable file: <path>`.
2. The browser names on `PATH`, in `PATH` order, and within one folder in this order: `google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser`, `brave`, `brave-browser`, `microsoft-edge`, `microsoft-edge-stable`.
3. On macOS, `/Applications` and `~/Applications`: Google Chrome, Chromium, Brave Browser and Microsoft Edge.

When the rule finds no browser and Playwright has no downloaded Chromium, `irsim serve` prints a warning at start, and the canvas shows a notice under the top bar. Restart `irsim serve` after you install a browser or set `IRSIM_BROWSER`.

`app/src/lib/browser-path.ts` holds that rule, and `browserOf` in `bin/lib/doctor.mjs` follows it, so the **browser** line of `irsim doctor` reports the file the canvas would run.

An executable file is all the app tests. It hands the path to Playwright and never runs the file itself, so a browser that is present but broken (a partial upgrade, a snap revision that is gone) is still the one chosen, and it fails at the first check.

`scripts/lib/browser.sh` picks the path by the same rule, then runs that one path with `--version` under a five second limit, only to warn. The limit uses `timeout`, then a `sleep` watchdog, and the probe is skipped when neither is on `PATH`, so an executable file counts as found. So `install.sh` and `scripts/install-agents.sh` warn, and still finish with exit 0, in two cases: no candidate at all, and a candidate that would be chosen but does not answer:

```
install: no Chrome, Chromium, Brave or Edge on PATH or in the macOS application folders
install: check and thumbnails need a browser that runs, see https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers
install: the install finished, this is a warning only
```

```
install: irsim uses /usr/bin/google-chrome, which is executable but did not answer --version (non-zero exit or over 5s)
install: check and thumbnails need a browser that runs, see https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers
install: the install finished, this is a warning only
```

Set `IRSIM_BROWSER` to an absolute path. A relative path is resolved against the working directory of the process that reads it, which can differ between the install script, `irsim doctor` and the canvas server.

Install Chrome, Chromium, Brave or Edge, or point `IRSIM_BROWSER` at the executable:

```bash
IRSIM_BROWSER=/usr/bin/chromium irsim serve
```

Every process that renders a board reads the variable, so set it where the canvas server starts.

## Agent connectors

Claude Code:

```bash
claude plugin marketplace add kafbitai/irsim && claude plugin install irsim@kafbit
```

Codex, OpenCode, Pi, Command Code and Antigravity CLI get the same canvas: the `design_canvas` tool, the comments delivered to the session, and the `irsim-workflow`, `irsim-design` and `irsim-review` skills. The connectors call `irsim bridge`; the installer points `irsim` at this checkout, so the command exists even when the installed release predates it. `--uninstall` restores the previous `irsim` link.

```bash
scripts/install-agents.sh                # point irsim here, link OpenCode, Pi and Command Code
scripts/install-agents.sh --codex        # also add the Codex plugin marketplace and plugin
scripts/install-agents.sh --antigravity  # also install the Antigravity CLI plugin
scripts/install-agents.sh --uninstall
```

By hand:

| Agent | Install | Update | Connector |
|---|---|---|---|
| Claude Code | `claude plugin marketplace add kafbitai/irsim && claude plugin install irsim@kafbit` | `claude plugin update irsim@kafbit` | `plugin/` |
| Codex | `codex plugin marketplace add kafbitai/irsim && codex plugin add irsim-codex@kafbit` | `codex plugin marketplace upgrade kafbit` | `plugin/harnesses/codex` (hooks, MCP server, `/irsim` prompt, skill) |
| Pi | `pi install npm:@kafbit/irsim-connectors` | Pi shows an update notice at startup, then `pi update --extensions` | `plugin/harnesses/pi/irsim.ts`, one extension, plus the skill |
| OpenCode | `opencode plugin add @kafbit/irsim-connectors`, then link `plugin/skills/irsim-workflow`, `plugin/skills/irsim-design` and `plugin/skills/irsim-review` into `~/.config/opencode/skills/` | OpenCode checks at startup, then `opencode plugin update` | `plugin/harnesses/opencode/irsim.js`, one v2 plugin |
| Command Code | `commandcode mods add @kafbit/irsim-connectors` | no update notice, run `commandcode mods update` | `plugin/harnesses/command-code/irsim.ts`, one mod, plus the skill |
| Antigravity CLI (`agy`) | `irsim connect antigravity` (or `npx -y @kafbit/irsim-connectors antigravity`) | `irsim update` reinstalls it | `plugin/harnesses/antigravity` (hooks, MCP server, `/irsim*` commands, skills) |

The Antigravity, Pi, OpenCode and Command Code connectors are also published in one npm package, `@kafbit/irsim-connectors`, versioned with each irsim release. To work on a checkout instead, use `scripts/install-agents.sh` above.

Codex registers on `SessionStart`, receives comments as context on a user prompt, and the `Stop` hook gives it the comments sent while it works. An idle Codex stays on the canvas for 24 hours after its last hook, or until it closes. When a comment, a prompt, a reply, an approval or a variant request is queued for it, irsim runs `codex queue` on the machine of the irsim server, which starts a turn in the open session within about 10 seconds. A turn that finds nothing left to take is dropped before it reaches the model. Without a `codex` that has this command and knows the session, the comment waits for the next prompt. Its `/irsim` comes from `~/.codex/prompts/irsim.md`, which the installer links; the plugin also ships the same prompt. Antigravity CLI uses the same hook lifecycle (`SessionStart`, `PreInvocation`, `Stop`) through `plugin/harnesses/antigravity` and ships `/irsim`, `/irsim-stop`, `/irsim-doctor`, `/irsim-comments`, `irsim-workflow`, `irsim-design` and `irsim-review` as plugin skills plus `design_canvas` over MCP. The other connectors poll while listening. In OpenCode, Pi and Command Code, `/irsim [page or board]` opens the canvas and starts listening, `/irsim-stop` stops, and `/irsim-comments [page]` counts the open comments. The canvas labels each session with its agent.

When Claude Code, Codex, OpenCode, Pi or Antigravity reaches its plan usage limit, the canvas shows the limit and keeps new comments queued. A comment the agent already has is not sent again. The Claude Code texts come from its docs and from the program itself. The signals of the other agents come from their source code, docs or program and are not confirmed with a real limit. Command Code and other agents do not report a limit, so nothing changes for them.

The limit ends at the reset time, or earlier when the agent shows that it works: a turn or a tool call works, or it calls irsim. A prompt alone does not end it, because its turn can still fail. An idle Claude Code also tries again when you sign in to another account, change the model after a limit of one model, or its usage window reads as reset. An idle OpenCode tries again when you switch the credential or the model, and an idle Pi when you switch to another provider. The open canvas shows a short message when the agent works again.

**Try now** on the limit note of a comment lifts the limit at once, for example after a manual reset. The agent then takes the queued comments. If it is still at its limit, the turn fails, the limit comes back, and nothing is sent twice. For Codex, irsim runs `codex queue` on the machine of the irsim server, which starts a turn in the open session. When that is not possible, the note says that the comments go with your next prompt in Codex.

### Antigravity CLI (`agy`)

Install the bundled Antigravity plugin (includes the `design_canvas` MCP server, `SessionStart` / `PreInvocation` / `Stop` hooks, and the `/irsim`, `/irsim-stop`, `/irsim-doctor`, `/irsim-comments`, `irsim-workflow`, `irsim-design` and `irsim-review` skills):

1. Install `irsim` (via `install.sh` above, or `scripts/install-agents.sh --antigravity` from a checkout).
2. Install the plugin into Antigravity CLI:

   ```bash
   irsim connect antigravity

   # Or via npm:
   npx -y @kafbit/irsim-connectors antigravity

   # Or from a local checkout of this repository:
   agy plugin install ./plugin/harnesses/antigravity
   ```

3. Run `irsim init` in your project so `AGENTS.md` includes the managed irsim rules block (`agy` loads `AGENTS.md` automatically), and verify with `agy plugin list`.
4. Start `agy` in the project and run `/irsim` (or `/irsim-comments`, `/irsim-doctor`, `/irsim-stop`).

## Running the canvas

In the project root:

```bash
irsim init [--design-dir <path>]
irsim serve [--design-dir <path>] [--port <n>]
irsim export [--design-dir <path>] [--out <dir>] [--title <text>] [--base <git ref>]
irsim connect antigravity [--uninstall]
```

`irsim init` writes `.irsim.json` (`{ "designDir": "design" }`), adds `.irsim/` to `.gitignore`, and adds the managed block (`<!-- IRSIM_START -->` to `<!-- IRSIM_END -->`) to `AGENTS.md` and `CLAUDE.md` when they exist. A second run changes nothing.

`irsim export` builds a standalone static preview (`dist/preview` by default) with an `index.html`, a frame per board under `b/`, the runtime and the viewer assets, all with relative URLs. Serve that folder (`npx serve dist/preview`, not `file://`, because the frames are modules) to review every board without an irsim server. `.github/workflows/preview.yml` builds it on each pull request and uploads it as an artifact. `--base <git ref>` also writes the boards that changed since the branch left that ref. The layout and limits are in [03-preview-site.md](03-preview-site.md), and [05-host-preview.md](05-host-preview.md) shows how to host it with a link on every pull request.

In the canvas, a board with working controls or links between boards gets a Play button. Play runs it on the canvas or full screen (a web page board fills the window), and `<a href="Other.html">` in a played board moves to that board. Details are in [01-runtime.md](01-runtime.md#play).

`design_canvas {action: "check"}` renders a board (or every board of a page) in headless Chromium and returns errors, an empty-render warning and a screenshot in `.irsim/checks/`. It needs an installed Chrome, Chromium, Brave or Edge, or the executable in `IRSIM_BROWSER`. The same check is at `POST /api/boards/<Board>/check` and `POST /api/pages/<page>/check`.

A selected board has an Approve button (in the inspector). It sends the chosen Claude session a turn that confirms the board, with an optional note. The board's label then shows Approved, or Changed once the content of the board or of a board it imports changes. Approve needs a running Claude session, and it is refused when the board changed while you were looking at it. irsim keeps the files of the last approved version of each board in `.irsim/approved/`, which git ignores, so you can compare with it later. A version over 50 MB is not kept.

**Show changes** in the right click menu of a board opens it at `/p/<page>/changes/<Board>`, where the old and the new version lie in the same place. Before / After switches between them (press `B`), and Fade blends them with a slider or blinks between the two. The old version is the commit where the branch left `main` (or `master`, or the default branch of the remote), with the imports and the shared files of that commit. On `main` itself it is the last commit. The list on the left holds the other changed, renamed, new and removed boards of the page. Heat map colors the 16 px squares that changed, stronger where more pixels changed, and lists the changed areas: the element, and whether it is new, removed, moved, or has another text or color. It renders both versions with the browser that makes the thumbnails, so it needs that browser. **Compare with** at the top right picks another old side: the last version you approved (`?with=approval`, also behind **Show changes** beside the Changed badge in the inspector), the original or another variant of the board, or any other board of the page. Two boards selected on the canvas have **Compare the two boards** in their right click menu, and each variant in Compare has **Show differences**. The address is `/p/<page>/changes/<Board>?with=board:<Other>`. A round of a [council climb](#full-climb) opens at `?with=council:<id>:<round>`. It needs git and at least one commit that holds boards.

`irsim serve` prints `irsim: http://localhost:<port>`. The port is stable per project, in 3200 to 3299. `irsim port` prints it without starting the server.

- `IRSIM_HOST`: the address the canvas server binds (`127.0.0.1` by default). Opt in to LAN sharing with `--host 0.0.0.0`, `IRSIM_HOST=0.0.0.0`, or `"host": "0.0.0.0"` in `.irsim.json` (which also applies when the canvas is auto-started). Internal calls (health checks, the plugin and the bridge talking to the canvas) use `http://localhost:<port>`, so the value must include loopback: `0.0.0.0`, `::` or `127.0.0.1`.
- `IRSIM_PUBLIC_HOST`: the host in every URL `irsim serve`, `irsim bridge url`, the plugin and `irsim doctor` show, as `http://<IRSIM_PUBLIC_HOST>:<port>`. Default `localhost`. An empty value counts as unset. The value `auto` detects the host instead, and falls back to `localhost`: first the server address in `SSH_CONNECTION`, then the Tailscale name from `tailscale status --json`. Detection runs only when the canvas binds a non-loopback address, so a loopback bind stays on `localhost`.
- `IRSIM_OPEN`: set it to `1` to open the canvas in a browser each time an agent opens it with `/irsim` or `design_canvas {action: "open"}`. By default irsim opens no browser and only gives the URL. For one time, ask the agent to open it in the browser (`design_canvas {action: "open", open: true}`), or run `irsim bridge tool --action open --open`. `irsim serve` prints the URL and never opens a browser.

To open the canvas from other devices on a private network such as a tailnet or LAN, opt in with `irsim serve --host 0.0.0.0` (or `IRSIM_HOST=0.0.0.0 IRSIM_PUBLIC_HOST=my-box irsim serve`, or `"host": "0.0.0.0"` in `.irsim.json`). Binding `0.0.0.0` exposes the canvas server on the network; use it only on a trusted LAN or private network.

Below 25% zoom the canvas shows a thumbnail of each board instead of a live frame. The server renders a missing thumbnail the first time it is shown, with an installed Chrome, Chromium, Brave or Edge run headless, or the executable in `IRSIM_BROWSER`. `irsim thumbs [--page <id>] [--board <name>] [--force]` renders them ahead of time on the running server. Thumbnails are cached in `~/.cache/irsim/thumbs`, named by the content of the board and its imports, so every checkout and worktree with the same boards reuses them. While a changed board renders, its previous thumbnail shows with an Outdated label. A thumbnail no checkout has shown for 14 days is pruned by `irsim thumbs`.

The plugin ships the `irsim-workflow`, `irsim-design` and `irsim-review` skills. `irsim-design` holds the file formats of a board and `design/canvas.json`. `irsim-workflow` makes a change to what a screen shows start in the board: change the board, report its route, stop, then build the app after the user's confirmation. `irsim-review` walks through looking at the picture to catch problems a script cannot measure.

## Canvas links on Orca work items

An Orca work item can carry a link to the canvas of its work, next to its pull request and issue links:

```bash
orca bot item link 12 "$(irsim link --page checkout)"
```

`irsim link` prints an address such as `http://localhost:3199/c/<id>/p/checkout`. The first link on a computer starts the link gateway, one small process per user that answers these addresses:

- When the canvas runs, the gateway redirects to it. When it is down, the gateway starts it first.
- When the workspace folder or its design folder is gone, the page says that the workspace was removed.
- Every 5 minutes the gateway reads the open items with `orca bot item list`. It finds its links on them by the `<id>` in the address. While an item is Planned, In progress, Needs you, Waiting or snoozed, it starts a canvas that is down. To stop such a canvas yourself, run `irsim link --forget` first.
- When every item with the link is Done or Canceled, it stops the canvas, but only one that irsim or an agent plugin started, that no open tab shows and that no agent session uses. A canvas you started with `irsim serve` is left alone.

Each project with an open item has its own canvas server, so many open items use more memory.

The link needs the gateway. It starts again with the next `irsim serve`, `irsim link` or canvas that an agent opens. After a restart of the computer the links do not answer until then, unless you turn on the [login service](#start-the-links-at-login). The gateway stops when no project has a link and `--watch` is off. Without Orca, `irsim link` still gives a stable address, and nothing starts or stops because of an item. A computer where nobody runs `irsim link` has no gateway.

The gateway listens on `127.0.0.1`. It answers only its own host names. A link that another website opens does not start a canvas: the page shows a button, and only a click on that page starts it.

**A workspace on another computer.** The link must name that computer. Run this once there, on a private network you trust:

```bash
irsim link --host 0.0.0.0 --public-host my-box
```

New links then start with `http://my-box:3199`, and a canvas on that computer with no host of its own listens on `0.0.0.0` too. Links made before keep the old host name, so attach them again. On a plain `http` address the browser does not tell the gateway where a click came from, so a canvas that is down shows the button first.

**A bot on another computer.** The gateway reads the items of the bots on its own computer. When the canvas is on an Orca server that is paired with the computer of the bot, install irsim on both, and run this once on the computer of the bot, in an Orca terminal:

```bash
irsim link --watch on
```

- The gateway there reads the items of its bots every 5 minutes. For a link that another computer made, it runs `irsim link --item-status` on the paired server, in a background terminal that Orca opens and closes. This uses the connection and the login of the Orca pairing. irsim opens no port for it.
- It sends the id from the link, `open`, `closed` or `none`, and a code for the sending computer. It does not send the title, the text or the number of an item.
- It sends a report when the status changes, and once a day while an item is open. It looks for the right computer by asking its paired servers whether they made the link.
- When the other computer does not answer, it tries again after 15 minutes, and the canvas stays as it is. A canvas stops only after a report that every item is closed, never because reports are missing. When the bot's computer is gone for good, run `irsim link --forget` in the project. It also drops the reports for that link. A new link in the project gets the status with the next report, which can take a day.

`irsim link --watch off` turns it off. The last reports stay in force.

### Start the links at login

```bash
irsim link --at-login on
irsim link --at-login off
```

It is off until you turn it on. On Linux it writes a systemd user service, `~/.config/systemd/user/irsim-links.service`, and on macOS a launch agent, `~/Library/LaunchAgents/com.kafbit.irsim.links.plist`. At login the service runs `irsim link --start`, which starts the gateway when there are links, and the gateway starts the canvases of open items. The service keeps the `PATH` of the terminal where you turned it on, so turn it on again after you move node or Orca. On a server, `loginctl enable-linger` starts it with the computer, before a login. Turning it off removes the files and stops nothing that runs now. `irsim uninstall` removes it too.

The settings are in `~/.local/state/irsim` (`IRSIM_STATE_DIR` moves it), with the log in `link-gateway.log`. The log of a canvas it starts is `.irsim/canvas.log` in the project.

## Sections and variants

A section is a named group of boards on a page. The canvas draws it as a tinted area with a label behind its boards.
To make one, select the boards and press Shift+S, or use Create section in the inspector. The inspector also has a Section field for one board.
Double-click the label to rename the section. Drag the label to move every board in it. Click the label to select its boards.
A section is a field in `canvas.json`, so Claude can place a board in one with `design_canvas`.

The Move tool selects. A drag on empty canvas draws a selection rectangle, and every board it touches is selected. Shift+click adds or removes a board, and Ctrl/Cmd+A selects the whole page.
Pan with Space and drag, the middle mouse button, the wheel or trackpad, or the Hand tool (H).
Dragging a selected title moves all selected boards. The arrow keys nudge them.

Arrange page (Shift+A, the right click menu of the canvas, the More menu or search) lays out the page with the same engine as `irsim arrange` and needs no agent session. It puts related boards close together, with a wider gap between groups and the name of each group above it. The name has the same size at any zoom. A click on it selects the boards of the group, and Shift adds them to the selection. A name shows only while the boards of the group stand together and apart from the others. When a group is wrong, ask your agent to group the page: it sets `cluster` on the boards in `canvas.json` and arranges again. Arrange section, in the section menu and on the section row of the sidebar, does the same for one section. Arrange as… in the section menu opens the dialog with the layout modes. An arrange also moves boards placed by hand. The message says how many, and its Undo button puts every board back in one step. When someone else deleted a board since, Undo skips it and puts the others back, and a section that someone else renamed keeps its new name.

Ctrl/Cmd+Z undoes a canvas edit (move, resize, rename, delete, section change, arrange). Ctrl/Cmd+Shift+Z and Ctrl+Y redo it. The history is per page and lives in the tab. Edits that Claude makes are not in it.

An undo or a redo puts a board back where it was. When another board has taken that place since, a board with a computed position goes to its place in the layout of its section or to the nearest free spot. A board that a person placed goes back exactly, and the computed boards in its place move away.

Ctrl/Cmd+K opens search on every page, also while a live board has focus. It finds boards, components (boards that other boards import), sections, pages and actions. Enter opens the result, Shift+Enter plays a board full screen, and Esc closes the dialog. With an empty query it lists the last items you opened.

A variant is a copy of a board that Claude edits in a chosen direction. Select a board that is not itself a variant, pick one or more presets under Variants in the inspector, add an optional note, and press Generate:

- Better: improve layout, hierarchy and polish, keep the content.
- Clearer: make the purpose, labels and hierarchy easier to read and scan.
- Simpler: remove or merge elements to reduce noise.
- Responsive: work from 390 px to the full width.
- UI/UX pass: fix affordances, states, feedback, spacing and accessibility.
- Research: look up current patterns for this kind of screen first, then apply the best fit.

irsim copies the board once per preset into `design/<Board>Variant<Preset>.html`, puts the copies in a section named `<Board> variants`, and sends the chosen Claude session one turn that names each file and its direction. A copy shows Not changed yet until Claude writes it.
Open Compare on the section or in the inspector, at `/p/<page>/compare/<Board>`. It shows the original and each variant side by side at the same width, with a width selector and a theme toggle.
Choose on a column writes that content to `<Board>.html`, keeps the original title, deletes every variant file and removes the section. Keep original and Discard variants delete the variants only.
Choose is refused, and nothing changes, when a board outside the variants imports one of them. Change that board first. Choosing does not notify Claude, and you approve the result as any other change.

## Council review

A council is a few coding agents that look at pictures of a board and score it. Right-click a frame and choose Council review…, or open `/p/<page>/council/<Board>`.
Pick an agent for each seat, a model and an effort if you want another one than the agent uses by default, and 3 to 5 criteria. Three agents from different makers work best.
irsim takes up to 4 pictures of the board, at its own width and at 390 px, light and dark. It then starts each agent once, with only the pictures and the criteria. No judge sees the code or the verdict of another judge, and none may change a file.
Each verdict has a sentence, a whole score from 0 to 10 for each criterion and overall, and findings with a fix. Click a seat to read it. Send the findings you agree with to an agent session.

- **Agents.** Codex, OpenCode, Pi and Command Code, installed and signed in on the machine that runs irsim.
- **Cost.** One run for each seat, from the plan or key you have for that agent. The pictures go to its model provider. A seat you run again is one more run.
- **Limits.** A seat at its usage limit runs again by itself after the reset time, while irsim runs. Try now runs it at once. The other verdicts stay.
- **Where.** Only a browser on the machine that runs irsim can start or stop a council. Everyone who can open the canvas can read it.
- **Files.** `.irsim/council/<id>/` holds the pictures, the verdicts and the output of each agent. Delete the folder to remove a council.

### Full climb

In the setup, Full climb lets an open agent session improve a copy of the board in 1 to 4 rounds. The copy is a variant on the canvas, and your board stays as it is until you choose a round.

1. Each seat scores the board twice. The largest movement between the two scores is what a score may fall later, at least 1.
2. The session gets the findings as a prompt, changes the copy and answers with its changes. irsim takes new pictures.
3. Each seat scores the new version, then sees it and the last kept version as A and B in random order and picks one, or neither.
4. The round is kept when more than half of all seats pick the new version and no score of any seat falls by more than step 1 allows. Otherwise irsim puts the last kept version back into the copy.

The climb ends when every seat gives 9 or more overall with no high finding, or when the rounds are used. It pauses after 2 rounds in a row that keep nothing. A seat without an answer holds the round open and does not count as lost.
At the end, Use round N replaces your board and Keep the original leaves it. Both remove the copy. If the board changed in the meantime, irsim replaces nothing and says so.
The Climb tab shows each version, its scores and why it was kept or reverted. Click a round to compare it with the version it was judged against, also after the copy is gone.

- **Cost.** With 3 seats, 6 runs for the baseline and 6 for each round, so at most 30 for 4 rounds, and one turn of the session for each round. A run you repeat is extra. A seat that you give another agent or model scores the kept version twice again.
- **What it can change.** Only the file of the copy goes back after a lost round. The prompt tells the session to change nothing else, but irsim does not undo a change to another file.
- **Who judges.** Give no seat the model of the session that makes the changes. irsim does not know the model of a session, so it can only warn when both use the same agent.

## Review boards in pull requests

A board is accepted by looking at it in irsim, with the Approve button or a reply to the agent. A code review then has one job for the boards: check that the boards and the app in the pull request show the same thing. It does not review the markup of board files.

We recommend this setup in every project that keeps its screens as boards. It is the setup irsim uses for its own canvas app. Replace `design/` with your `designDir` and `app/src/` with your UI source.

Board files stay tracked. Git keeps their history and still stops a merge or rebase on a conflict in them, because none of the settings below use `-diff`, `binary` or `merge=ours`.

### 1. Collapse board diffs on GitHub and GitLab

`.gitattributes`:

```gitattributes
design/*.html linguist-generated=true gitlab-generated
design/canvas.json linguist-generated=true gitlab-generated
```

`design/*.html` also covers the legacy `.dc.html` board files. A `design/*.dc.html` pattern covers only the legacy name, and `irsim doctor` warns when the boards use the `.dc.html` name. The legacy forms `dc-import`, `x-dc`, `text/x-dc`, `DCLogic` and `.dc.html` are still read and `irsim lint --fix` rewrites them.

GitHub collapses these files in "Files changed" behind "Load diff" and leaves them out of the language stats. GitLab 16.11 and later collapses them in merge requests once the file is on the default branch. A reviewer can still open them.

### 2. Tell review tools what to check

Keep a table in `AGENTS.md` that maps each UI source file to its boards, then add a review section under it:

```markdown
## Reviewing a pull request

The user accepts a board by looking at it in irsim. A review does not review board files.

- Do not comment on the markup, styles, copy, structure or layout numbers of `design/*.html` and `design/canvas.json`.
- Do check, with the table above, that:
  - a change to what a person sees has its board changed in the same pull request,
  - the board shows the same states, labels, controls and layout as the code,
  - a board change has the app change it describes,
  - a new part, state or prop has a board or prop, a table row and a position in `design/canvas.json`,
  - a token change is copied into every board token block.
- Report a mismatch as a finding on the app file, and name the board.
```

Claude Code and other agents read `AGENTS.md` (or `CLAUDE.md` that imports it). For GitHub Copilot review, `.github/copilot-instructions.md`:

```markdown
Follow the "Reviewing a pull request" section of `AGENTS.md`.
Do not review the contents of `design/*.html` or `design/canvas.json`. Review only whether the boards and the app code in the pull request show the same thing.
```

For CodeRabbit, `.coderabbit.yaml`:

```yaml
# yaml-language-server: $schema=https://coderabbit.ai/integrations/schema.v2.json
reviews:
  path_instructions:
    - path: "design/**"
      instructions: |
        These are irsim boards. The user accepts them visually in irsim, so do not review their markup, styles, copy, structure or layout values, and post no comments on lines of these files.
        Report only a pairing problem: a board changed with no matching app change in this pull request, or a board that shows something the app code in this pull request does not do. Use the source to board table in AGENTS.md.
    - path: "app/src/**"
      instructions: |
        Use the source to board table in AGENTS.md. When this change alters what a person sees, the matching board in design/ must change in the same pull request and show the same thing.
        Report a visible change with no board change, a board that contradicts the code, and a new part, state or prop with no board, table row or canvas.json position.
```

Do not exclude `design/**` with CodeRabbit `path_filters`: the reviewer then cannot see which boards changed, so it cannot report a missing or wrong one.

These are instructions to the tools, not enforcement. A tool may still comment on a board line, and whether a board looks like the screen is still the user's call in irsim.

### 3. Ask for it in the pull request template

Add a board checklist to `.github/pull_request_template.md`: every changed screen has its board changed, `design_canvas check` reports no errors, and the board and the running screen were compared at the same width in light and dark. See this repository's [template](../.github/pull_request_template.md).

## Doctor and settings

`irsim doctor` checks the project in four groups and exits 1 when a check fails:

- **Config**: `.irsim.json`, the design folder, `canvas.json`, a file for every board it lists, and `.irsim/` in `.gitignore`.
- **Rules**: the managed block in `AGENTS.md` and `CLAUDE.md` matches `templates/agents-block.md`, and the review setup from [Review boards in pull requests](#review-boards-in-pull-requests) (`.gitattributes`, `.github/copilot-instructions.md`, `.coderabbit.yaml`).
- **Git**: `git`, the work tree, the branch (a detached HEAD is a warning), `origin`, and whether `gh` is authenticated for `irsim update`.
- **Runtime**: whether this project's canvas answers on its port, and the browser `check` and thumbnails would use, found by the rule in [Browsers](#browsers), including the macOS application folders.

```bash
irsim doctor          # one line per check, with the command that fixes it
irsim doctor --json   # the report as JSON, for a tool
```

A warning never fails the exit code: a missing CodeRabbit config or a dirty tree is not a broken install. The doctor never writes; each fix is a command it prints. `--json` is the same report the canvas and the plugin read.

The same check runs from two more places:

- In the canvas, under **Settings** in the zoom menu, the **Settings** button on the page index, or the Settings action in Ctrl/Cmd+K. The dialog shows the running version with a manual update check, the light/dark switch for the canvas, the project context (directory, design folder, repository, branch, commit and uncommitted files, canvas URL) and **Run doctor** with the report. The canvas runs it through the launcher, so this needs `irsim serve`; a `bun run dev` server says so instead.
- In the plugin: `/irsim-doctor`, or `design_canvas {action: "doctor"}`. It runs in the session's worktree, so an agent sees the same checks as the terminal.

`GET /api/doctor` answers the canvas with the report, and 409 when the server was not started by the launcher.

## Update and uninstall

```bash
irsim update --check
irsim update
irsim uninstall [--purge] [--yes] [--dry-run]
```

`update` downloads the release asset for this platform with `gh`, switches `current` to it and refreshes the managed block in the current project. `uninstall --purge` also removes `~/.cache/irsim`.

The canvas shows a card in the sidebar and on the page index when a newer release exists. The check runs `gh release view` and is cached for 15 minutes in `~/.cache/irsim/latest-release.json`, shared by every running canvas. An open canvas repeats the check every 15 minutes and when the tab becomes visible. **Check for updates** in Settings skips the cache and writes the answer to it. A `--local` install compares as the version it was built from, so a local build of `0.3.0` is not offered `0.3.0`. Set `IRSIM_CACHE_DIR` to move that directory. "Update and restart" runs `irsim update` and restarts the canvas on the same port. A canvas that still runs an older version than the installed one offers a restart. A running canvas restarts itself within about 30 seconds after `current` points at a new version, and an open tab reloads. Set `IRSIM_AUTO_RESTART=0` to turn this off. A source checkout shows no card. `irsim update` keeps a version directory while a canvas or an `irsim bridge mcp` process runs from it.

## Troubleshooting

- `design_canvas check` or a thumbnail fails with no browser: install Chrome, Chromium, Brave or Edge, or set `IRSIM_BROWSER` to the executable. [Browsers](#browsers) lists the order irsim tries, and `irsim doctor` prints the **browser** line for the file the canvas would use.
- `IRSIM_BROWSER` is set and the check still fails: the value must be an executable file, and the app uses it instead of another browser, so a file that is present but broken fails at the first check. `install.sh` runs `--version` on the chosen path and says so at install time.
- `irsim` is not found after the install: add `~/.local/bin` to `PATH`, or set `IRSIM_BIN_DIR` and install again.
- `install.sh` prints `waiting for another install or update`: it continues when the process it names ends. After 15 minutes it stops and names the lock folder.
- `install.sh --local` stops on `bun is required`: install bun, see <https://bun.sh>.
- `irsim serve` says the port is held: the port is stable per project. `irsim port` prints it, and `make reload` stops the canvas this checkout started.
- A page reloads in a loop and the server logs "HMR hash mismatch": a source checkout's `next dev` kept its old cache. Run `irsim serve --fresh`.
- A pull does not show on an open canvas in a source checkout: the dev server restarts only when `HEAD` moves, which a pull does and a new commit does not. Stop and start `irsim serve`.
- A remote browser cannot reach the canvas: opt in with `--host 0.0.0.0`, `IRSIM_HOST=0.0.0.0`, or `"host": "0.0.0.0"` in `.irsim.json`, check firewall rules, and give `IRSIM_PUBLIC_HOST` the host the other devices resolve. The value must include loopback for internal calls. See [Running the canvas](#running-the-canvas).
- `irsim doctor` exits 1: read the failing group, listed in [Doctor and settings](#doctor-and-settings). A warning alone never fails it.
- The static preview shows nothing: serve `dist/preview` over HTTP, not `file://`, because the frames are modules.
