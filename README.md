<p align="center"><img src="docs/logo/irsim-logo.svg" alt="irsim" width="96" height="96"></p>

# irsim

irsim is a local design canvas. It draws the boards of a repository (`design/*.html`) in sandboxed frames, lets you comment on a board, and delivers those comments to a coding agent session through a plugin.

A board is the screen a change starts from. You accept it on the canvas, and the agent writes the code behind it. The composer lets you switch between **Auto** mode (default: the agent researches first, picks the best tradeoff, and states its choices) and **Interview** mode (the agent researches first and sends a batch of short questions with recommended options preselected). The board file format is in [docs/01-runtime.md](docs/01-runtime.md).

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/kafbitai/irsim/main/install.sh | bash
```

Node 22 or newer is required. The script installs into `~/.local/share/irsim`, links `~/.local/bin/irsim` and prints the next commands. Versions, `--local`, `--force` and the variables are in [docs/setup.md](docs/setup.md#install).

Install the connector for your agent, Claude Code here:

```bash
claude plugin marketplace add kafbitai/irsim && claude plugin install irsim@kafbit
```

Codex, OpenCode, Pi, Command Code and Antigravity CLI are in [docs/setup.md](docs/setup.md#agent-connectors).

## Start

In the project root:

```bash
irsim init
irsim serve
```

`irsim init` writes `.irsim.json`, adds `.irsim/` to `.gitignore`, and adds the managed rules block to `AGENTS.md` and `CLAUDE.md`. `irsim serve` prints `irsim: http://localhost:<port>`. Open it, then run `/irsim` in your agent session.

## Read more

| Document | What it covers |
|---|---|
| [docs/setup.md](docs/setup.md) | prerequisites, browsers, agent connectors, a remote box, sections and variants, doctor and settings, update and uninstall, review setup, troubleshooting |
| [docs/01-runtime.md](docs/01-runtime.md) | the board file format, Play, device frames |
| [docs/03-preview-site.md](docs/03-preview-site.md) | `irsim export` and the static preview |
| [docs/05-host-preview.md](docs/05-host-preview.md) | Host the preview, with a link on every pull request |
| [docs/04-reference.md](docs/04-reference.md) | import props, CLI commands, lint rules, `design_canvas` |
| [AGENTS.md](AGENTS.md) | this repository's canvas app and its board table |

## Develop

```bash
cd app
bun install
bun run dev
bun run typecheck
bun test --isolate
```

`make serve` runs this checkout's canvas without installing it or updating the plugin. It installs `app/node_modules` on first use, then runs `bin/irsim serve` from `PROJECT` (default: this repo), for example `make serve PROJECT=~/my-project`. `PORT` and `DESIGN_DIR` are optional. `make reload` first stops the canvas that serves `PROJECT` (an installed release, for example) and this checkout's own `next dev`, because Next allows one per checkout, then runs `make serve`. It refuses to touch a port held by another project's canvas. `make port`, `make build`, `make preview` and `make thumbs` run the matching `irsim` commands the same way (`preview` takes `OUT`), and `make help` lists them.

`bin/irsim serve` in a source checkout runs `next dev` in `app/`. It watches the checkout: after a pull, checkout, merge, rebase or reset moves `HEAD`, it stops `next dev`, runs `bun install` when `app/bun.lock` is newer than `app/node_modules`, clears the dev cache `app/.next/dev`, and starts `next dev` again, and open tabs reload once. A new commit does not restart it. Without this, a running dev server keeps a cache of the old files and answers each page load with "HMR hash mismatch", so the page reloads in a loop. `irsim serve --fresh` clears the dev cache before it starts. `scripts/build-release.sh` builds `dist/irsim-<version>-<os>-<arch>.tar.gz` for the host platform. Pushing a tag `v<version>` builds all four platforms and attaches them to the release.

## Credits

Some of irsim's design rules start from ideas in [emilkowalski/skills](https://github.com/emilkowalski/skills) (MIT, Emil Kowalski) and in skills listed on [ui-skills.com](https://www.ui-skills.com/), among them `jakubkrehel/skills` and `ibelick/skills` for nested corners, line length, field text size, tabular numerals and field errors. The rules for live agent states start from a study of [kvnkld/aicss](https://github.com/kvnkld/aicss) (MIT). These are ideas rewritten in our own words. No text or code was copied.

## License

irsim is licensed under AGPL-3.0-only, see [LICENSE](LICENSE). Only the project protocol in `app/src/protocol/` is under MIT, see [its LICENSE](app/src/protocol/LICENSE).
