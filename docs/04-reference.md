# 04 · Reference: import props, CLI commands, lint rules and `design_canvas`

## Import props

`<import name="Card" empty-text="No leads" count="{{total}}"></import>` mounts `design/Card.html`. The legacy `<dc-import>` works the same way.

### Attribute names and prop keys

`name` is the board to mount. Every other attribute is a prop of that board.

HTML lowercases attribute names, so write a camelCase prop key with hyphens. The runtime turns each `-x` into `X`.

| Attribute on `<import>` | Prop key in the imported board |
| --- | --- |
| `title="Leads"` | `title` |
| `empty-text="No leads"` | `emptyText` |
| `on-change="{{save}}"` | `onChange` |
| `emptyText="No leads"` | `emptytext`, which is not `emptyText` |

### Values

The imported board's `data-props` defaults apply first, and the attributes override them.

An attribute that is exactly one hole, such as `rows="{{leads}}"`, passes the value with its type. Any other attribute passes a string.

When the prop has a boolean default, `"true"` and an empty value become `true`, and `"false"` becomes `false`. When the prop has a number default, a numeric string becomes a number.

### Reserved prop keys

`<import>` reads these attributes itself. The imported board never receives them, and `irsim lint` reports `board-prop-reserved` as an error when `data-props` declares one.

| Attribute | Prop key that never arrives |
| --- | --- |
| `name` | `name` |
| `hint-size` | `hintSize` |
| `hint-placeholder-*` | `hintPlaceholder<Something>`, such as `hintPlaceholderVal` |

Every other key arrives. That includes keys that only start like a reserved one, such as `nameValue`, `hint`, `hintText` and `hintPlaceholder`.

### HTML attribute names

HTML attribute names are allowed as prop keys, with no lint warning: `title`, `id`, `class`, `style`, `dir`, `lang`, `hidden` and the rest. The runtime does not render the `<import>` tag, so none of them is applied to an element.

## CLI

`irsim <command> [options]`. `irsim --help`, `irsim -h` and `irsim help` print the list, and so does `irsim` with no command. A value option also accepts `--option=value`.

The project root is the nearest folder with `.irsim.json`, else the git work tree, else the current folder. The design folder is `--design-dir`, else `IRSIM_DESIGN_DIR` (or `CANVAS_DESIGN_DIR`), else `designDir` in `.irsim.json`, else `./design`.

### `irsim serve [--design-dir <path>] [--port <n>] [--host <addr>] [--fresh]`

Starts the canvas for this project, after adding the boards that `canvas.json` does not list. When a canvas already runs on the port, it prints the URL and starts no second one. A release install restarts that canvas when it runs another build.

| Option | Effect |
| --- | --- |
| `--design-dir <path>` | Serve the boards of this folder |
| `--port <n>` | Use this port instead of the one `irsim port` prints |
| `--host <addr>` | Bind address (overrides `IRSIM_HOST` and `.irsim.json` `host`; defaults to `127.0.0.1`) |
| `--fresh` | In a git checkout of irsim, clear the dev cache before the start |

| Variable | Effect |
| --- | --- |
| `IRSIM_HOST` | The address the canvas binds to (`127.0.0.1` by default, or `.irsim.json` `host` if set). Set `0.0.0.0` to reach the canvas from another device on a trusted network |
| `IRSIM_PUBLIC_HOST` | The host name in printed links, `localhost` without it. `auto` detects the SSH server address or the Tailscale name when the canvas does not bind to loopback |
| `IRSIM_PORT` (or `DESIGN_PORT`) | The port, when `--port` is not given |
| `IRSIM_BROWSER` | The Chromium-family browser for checks and thumbnails |

### `irsim port`

Prints the port `serve` uses for this project. Each project root gets its own port, recorded in `.irsim/port`.

### `irsim link [--page <id> [--board <name>]] [--design-dir <path>]`

Prints an address of this canvas that stays the same across restarts, for an Orca work item. [Canvas links on Orca work items](setup.md#canvas-links-on-orca-work-items) describes what answers it.

| Option | Meaning |
|---|---|
| `--page <id>`, `--board <name>` | Open this page, and this board on it |
| `--host <addr>` | Save the address links listen on: `127.0.0.1` (the default), `0.0.0.0` or `::`. A canvas with no host of its own uses it too |
| `--public-host <name>` | With `--host`, the name or IPv4 address in the links. Without it irsim takes `IRSIM_PUBLIC_HOST`, or detects the host |
| `--watch on`, `--watch off` | On the computer of an Orca bot: report the status of its items to the paired computers whose canvas they link. Off by default |
| `--at-login on`, `--at-login off` | Install or remove a login service that starts the links. Off by default |
| `--start` | Start the gateway when this computer has links. The login service runs this |
| `--forget` | Drop the link of this project. Its canvas is then no longer started or stopped for an item |

### `irsim build [--design-dir <path>]`

Creates or updates `canvas.json` from the board files. It keeps pages, sections, positions, overrides and bindings. It takes `title`, `width` and `height` from each board file, adds unlisted boards to the `unsorted` page, and drops boards whose file is gone. It computes `x` and `y` for boards that lack them. A new board in a section with a `row`, `column`, `grid`, `wrap` or `flow` layout goes where that layout puts it, in the order of `boards`, when the section holds no hand-placed board. A `grid` without `columns` keeps its number of columns until it has more than twice as many rows as columns, and then takes the number `irsim arrange` picks. This moves most of its boards, in the same order. When boards are added one at a time it happens at 9, 19 and 51 boards. Otherwise it goes to the best free spot beside the boards of the section. A board whose `section` changed while its `x` and `y` did not moves into the new section the same way. `build` finds that change in `.irsim/sections.json`, which records the section of each board at the last write. It does not move a board that git has committed in that section at that position, so a checkout keeps the committed layout, and without that file it moves no board to its new section. A board that has `x` and `y` otherwise moves only when a new or resized board, or the section it grows, runs into it, when a new board comes before it in the layout of its section, or when the grid of its section adds columns. A board with `"placed": "hand"`, which the canvas writes when a person moves it, is never moved. A running canvas does the same when `canvas.json` changes.

When a program writes back a copy of `canvas.json` that it read before a person moved, resized or arranged boards on the canvas, the running canvas takes the program's other changes and keeps the person's positions, sizes and sections. So a save that puts back the file from before an Arrange is refused too. The open canvas of that page says which boards it kept, and Move back in that message applies what the program asked for. The server log names up to ten of the boards. A file written by `git checkout`, `git restore`, `git reset` or `git stash` is taken as it is, and so are `irsim build` and `irsim arrange`.

### `irsim arrange --page <id> [--section <id>] [--design-dir <path>]`

Recomputes the positions of a page, or of one section, and writes `canvas.json`. It replaces positions set by hand in that scope, clears their `"placed": "hand"` mark and drops stored section areas, except the room for cluster names below. It reads the section nesting, the order of `boards` and `sections`, each section `layout` and the `<a href="Name.html">` links between boards. A section in `free` mode moves as one block. With `--section`, neighbours that the section now crowds are pushed away. The same input gives the same output.

Arrange page and Arrange section on the canvas give the same positions, with two differences. A board that is already in the right place keeps its `"placed": "hand"` mark. When no board moves, nothing is written, so a section keeps its stored area. `irsim arrange` clears both.

| Section `layout.mode` | Arrangement |
| --- | --- |
| none | In an arrange, clusters as below. In `irsim build`, `flow` when boards link to each other with at most 2 links per board on average, else `grid` for one size and `wrap` for mixed sizes. A variants section is a `row` |
| `grid` | Columns (`columns`, or a number that grows with the boards), reading order |
| `row`, `column` | One line |
| `wrap` | Rows that wrap; `gap` is required |
| `flow` | Left to right layers along the board links |
| `free` | Positions are kept |

An arrange groups the boards of each section without a `layout`, and the boards in no section, in clusters. No other command moves boards into clusters.

- `"cluster": "Checkout"` on a board in `canvas.json` names its cluster, with 1 to 60 characters. It overrides the name of the board. Names that differ only in case, spaces, `-` or `_` are the same cluster. A cluster never holds boards of two sections.
- The other boards are grouped by name when the section has more than 8 boards. A name is split into words at capitals, digits and other characters. Words for a state, theme, size or language do not count: Dark, Light, Phone, Mobile, Tablet, Desktop, Laptop, Landscape, Portrait, Responsive, Narrow, Wide, Compact, Tiny, Empty, None, Loading, Error, Failed, Success, Disabled, Selected, Hover, Collapsed, Expanded, Default, Long, Many, Several, Unknown, Rtl, Ltr and Variant. A frame with `board` counts with the name of that board.
- The words that all names start with are skipped. Boards with the same next word form a cluster. A cluster of more than twice the square root of the number of boards, and at least 8, is split again by the next word. A split is made only when it puts half of the boards, or as many as that limit, in groups.
- Boards that match nothing go to one last cluster, `Other`.
- Boards in a cluster are 80 apart. All clusters of a page have the same gap, 240 or more, which grows with the size of the clusters and of the page. Sub-sections have the same gap between their borders, and the sections of the page one 1.5 times as wide.
- The canvas shows the names of the clusters of a container that has more than one, each while its boards stand together and at least 240 from the others. An arrange adds room for a name above each cluster, and for the label above each section of the page, on top of these gaps. The room fits the text when the whole page is in view. In a section it is in the box: the arrange stores `x`, `y`, `width` and `height` of the top left of the section, and the box extends from there to the boards.
- In a cluster, boards that link to each other, with at most 2 links per board on average, go in a `flow`, unless it is more than 3 times larger than rows, else in a grid or rows in the order of `boards`. Clusters, and then sections, are packed in rows, in the order of their first board, in the area closest to a 16:10 screen.

`irsim arrange` prints the clusters of each section that has more than one.

### `irsim lint [--fix] [--json] [--design-dir <path>]`

Checks the board files and `canvas.json`. Each line is `<severity> <file> <path> <rule>: <message> (fix: <fix>)`. The exit code is 1 when there is an error.

| Option | Effect |
| --- | --- |
| `--fix` | Renames `Name.dc.html` to `Name.html` when `Name.html` does not exist, rewrites the legacy markup, runs `build`, then lints |
| `--json` | Prints `{"ok", "problems"}`, with `fixed` when `--fix` is given |
| `--design-dir <path>` | Lint this folder |

`--fix` rewrites a script type only when it is spelled `type="text/x-dc" data-dc-script`, in double or single quotes. It keeps any other spelling, because a rewrite would change the board hash and make its approval stale.

#### Rules for board files

| Rule | Severity | Reported when | Fix |
| --- | --- | --- | --- |
| `board-title-tag` | error | The board has no non-empty `<title>` | Add `<title>Board title</title>` to the head |
| `board-template` | error | The board has no `<board>` element | Wrap the markup in `<board>...</board>` |
| `board-script` | error | The file cannot be read, or `data-props` is not valid JSON | Fix the file permissions or the JSON |
| `board-prop-reserved` | error | `data-props` declares `name`, `hintSize` or `hintPlaceholder<Something>` | Rename the prop |
| `board-import-missing` | error | The board imports a board that has no file | Create the file or remove the import |
| `board-preview` | warning | `$preview.width` or `$preview.height` is missing, so 1440x900 is used | Add `$preview` to `data-props` |
| `board-root-lang` | warning | `.irsim.json` sets `boardLanguage` to `en` and `<html>` lacks `lang="en" dir="ltr"` | Write `<html lang="en" dir="ltr">` |
| `rtl-side` | warning | An RTL board uses physical left/right CSS (`margin-left`/`right`, `padding-left`/`right`, asymmetric `border-left*`/`right*`, `left`/`right`, `text-align: left`/`right`) or Tailwind classes (`ml-*`, `mr-*`, `pl-*`, `pr-*`, `text-left`, `text-right`), outside `dir="ltr"`, `<code>`, `<pre>`, `role="img"`, `<svg>`, `.map`, and `data-rtl-keep` | Use logical CSS properties (`inline-start`/`end`, `text-align: start`/`end`) or logical Tailwind classes (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`/`end`) |
| `board-legacy-name` | warning | The file is named `Name.dc.html` | `irsim lint --fix` |
| `board-both-forms` | warning | `Name.html` and `Name.dc.html` both exist | Delete `Name.dc.html` |
| `board-legacy-format` | warning | The board uses `dc-import`, `x-dc`, `text/x-dc`, `data-dc-script` or `DCLogic` | `irsim lint --fix`. For a script tag that `--fix` keeps, write `type="text/x-board"` by hand and approve the board again |

#### Rules for `canvas.json`

| Rule | Severity | Reported when | Fix |
| --- | --- | --- | --- |
| `canvas-json-missing` | warning | Boards exist and `canvas.json` does not | `irsim build` |
| `canvas-json-invalid` | error | The file is not valid JSON, is not an object, `pages` is not an array, or a page is not an object | Fix the JSON, or delete the file and run `irsim build` |
| `canvas-version` | warning | `version` is not 1 | Set `"version": 1` |
| `canvas-overrides` | error | `overrides` does not hold the `colors`, `radius` and `type` string maps | `irsim build` when `overrides` is absent, else set the three maps |
| `canvas-bindings` | error | `bindings` is not a string map | `irsim build` when `bindings` is absent, else set a string map |
| `page-id-duplicate` | error | A page id is empty or used twice | Give every page its own id |
| `page-title` | error | A page title is empty | Set a title |
| `page-icon` | warning | A page icon is not a kebab-case Lucide name | Use a name such as `layout-dashboard`, or remove `icon` |
| `page-boards` | error | `boards` is not an array | Set `"boards": []` or list the boards |
| `board-name` | error | A board entry is not an object, or its name does not match `^[A-Za-z][A-Za-z0-9]*$` | Use letters and digits, starting with a letter |
| `board-file-missing` | error | A listed board has no file | Create the file or remove the entry |
| `board-duplicate` | error | A board is listed twice | List each board once |
| `board-title` | error | A board entry has no title | `irsim build` |
| `board-rect` | error | `x`, `y`, `width` or `height` is not a finite number, or a size is 0 or less | `irsim build` |
| `board-rect` | warning | `width` is under 240 or `height` is under 160 | Enlarge the board, unless it is a small part |
| `board-cluster` | error | The `cluster` of a board is not a name of 1 to 60 characters | Set a name, or remove `cluster` |
| `board-overlap` | warning | Two boards of a page cover part of each other | Use the page's Arrange, or move one of them |
| `board-unlisted` | warning | A board file is on no page | `irsim build` |
| `section-id-duplicate` | error | `sections` is not an array, or a section id is empty or used twice | Give every section its own id |
| `section-title` | error | A section is not an object or has no title | Set a title |
| `section-color` | error | The color is not `gray`, `blue`, `green`, `amber`, `purple`, `red` or `null` | Use one of those, or remove `color` |
| `section-area` | error | Some but not all of `x`, `y`, `width` and `height` are numbers, or `width` or `height` is under 1. The canvas and the layout commands ignore such an area, and the next section edit on the page removes it | Correct the field, or remove all four so the section fits its boards |
| `section-layout` | error | `layout.mode` is not `wrap`, `grid`, `free`, `row`, `column` or `flow`; `layout.gap` is missing for `wrap` or is not a number from 0 to 400; or `layout.columns` is not an integer from 1 to 20. The canvas and the layout commands ignore such a layout, and the next section edit on the page removes it | Correct the field, or remove `layout` |
| `section-missing` | error | A board names a section its page does not have | Add the section or remove the board's `section` |
| `section-parent-missing` | error | `parent` is not a section of the page | Use an existing id or remove `parent` |
| `section-cycle` | error | A section is its own ancestor | Remove one parent link |
| `section-depth` | error | Sections nest more than 3 levels | Flatten the sections |
| `board-turn` | error | `turn` on a board entry in `canvas.json` is not `"landscape"` | Set `turn` to `"landscape"` or remove it |
| `board-scroll` | error | `scroll` on a board entry in `canvas.json` is negative or not a finite number | Set `scroll` to `0` or a positive whole number of pixels, or remove it |
| `device-height` | warning | A phone or tablet frame is taller than its device height (frames with `device: "none"` are left out) | Set `height` to the device height or less and scroll inside the board, or set `"device": "none"` if it is a part |
| `worst-data-missing` | note | A screen (at least 320x240, outside design system and components sections) has an `sc-for` list and no frame with `"data": "worst"` (grouped into one line when more than five) | Add a `data` prop (`demo`, `worst`, `empty`) and a frame with `"props": {"data": "worst"}` |

### `irsim init [--design-dir <path>] [--refresh-block]`

Sets up the current folder. It writes `.irsim.json` when it does not exist, adds `.irsim/` to `.gitignore`, and adds or updates the managed block in `AGENTS.md` and `CLAUDE.md` when those files exist.

| Option | Effect |
| --- | --- |
| `--design-dir <path>` | The `designDir` written to a new `.irsim.json`, `design` without it |
| `--refresh-block` | Only replace a managed block that already exists. No other file changes |

### `irsim doctor [--json]`

Checks the project and prints one line per check, with a fix under each check that has one. The exit code is 1 when a check fails. `--json` prints the report as JSON.

| Group | Checks |
| --- | --- |
| Config | `.irsim.json`, the design folder, `canvas.json`, the board files, `.gitignore` |
| Rules | The managed block in `AGENTS.md` and `CLAUDE.md`, collapsed board diffs in `.gitattributes`, the Copilot and CodeRabbit review settings |
| Git | `git`, the repository, the branch, the `origin` remote, `gh` authentication |
| Runtime | The running canvas and the browser |

### Other commands

| Command | Effect |
| --- | --- |
| `irsim export [--design-dir <path>] [--out <dir>] [--title <text>] [--base <git ref>] [--pictures \| --change-pictures] [--cache <dir>] [--jobs <n>] [--store <url>]` | Builds a static preview of the boards, in `dist/preview` without `--out`. `--base` adds `changes.json` and the old frames of what changed since that ref. `--pictures` renders the overview to images with an installed browser, `--jobs` boards at once, and reuses the images in `--cache`. `--change-pictures` renders only the boards that changed since `--base`. `--store` loads the files that many sites can share from another address. Serve it over HTTP, not from `file://`. See [03](03-preview-site.md) |
| `irsim thumbs [--page <id>] [--board <name>] [--force]` | Queues board thumbnails on the running canvas. `--force` renders them again |
| `irsim update [--check]` | Installs the latest release with `gh`. `--check` only reports whether one exists |
| `irsim connect antigravity [--uninstall]` | Installs or removes the Antigravity plugin. `agy` is accepted for `antigravity` |
| `irsim uninstall [--purge] [--yes] [--dry-run]` | Removes the install. `--purge` also removes the cache, `--yes` skips the question, `--dry-run` only lists the paths |
| `irsim version`, `irsim --version` | Prints the installed version |
| `irsim bridge <command>` | Connects an agent harness to the canvas, see below |

### `irsim bridge`

The agent connectors call these. `--cwd <dir>` selects the project.

| Command | Effect |
| --- | --- |
| `register --session <id> [--agent <id>]` | Registers a session. Without `--agent` a known session keeps its agent, and a new one counts as Claude Code |
| `claim --session <id> [--json]` | Takes the queued comments |
| `release --session <id> --claim <json>` | Returns comments that were not delivered |
| `turn --session <id> [--replied] [--finished]` | Reports that the agent works, or that its turn ended normally |
| `turn --session <id> --tried` | Lifts a limit that may be over, so the agent tries again |
| `turn --session <id> --failed <json>` | Reports a failed turn with `type` and `retryAfterMs`, or `message`. Prints `limited` when it is a usage limit |
| `leave --session <id>` | Unregisters a session |
| `tool --action <name> [--page] [--board] [--id] [--body] [--status]` | Runs a `design_canvas` action, plus `stop`, which stops listening for comments |
| `hook codex <Event>`, `hook antigravity <Event>` | Serves one harness hook, with JSON on stdin |
| `mcp [--agent <id>]` | Serves `design_canvas` over MCP on stdio |
| `doctor` | Prints the doctor report as JSON |
| `url` | Prints the canvas URL |

`register`, `claim`, `release`, `leave` and `url` need a running canvas. `--session` can come from `IRSIM_SESSION`.

## `design_canvas`

The tool an agent uses from its session. `action` is required.

| Action | Arguments | Effect |
| --- | --- | --- |
| `open` | `page`, `board`, `open` (optional) | Returns the canvas URL, starts the server when needed, and registers the session for comments. It opens no browser, unless `open` is `true` or `IRSIM_OPEN=1` is set |
| `page` | `page` | Lists the sections and boards of a page, with sizes, imports and variants |
| `comments` | `status`, `page` (optional) | Lists comments. Without `status` it leaves out resolved ones. `status` is `draft`, `queued`, `delivered` or `resolved` |
| `reply` | `id`, `body` | Replies to a comment |
| `ask` | `id`, `questions`, `body` (optional) | Sends a batch of structured questions (`[{ id, prompt, options: [{ id, label, recommended? }], allowFreeText? }]`) to a comment or prompt thread |
| `resolve` | `id`, `body` (optional) | Resolves a comment, after replying with `body` when given |
| `check` | `board` or `page`, not both. `rest` (optional, with `page`) | Renders the boards in headless Chromium and reports errors, warnings and a screenshot path. The lint problems of the design folder come first |
| `lint` | none | Lists the same problems as `irsim lint` |
| `doctor` | none | Runs the same checks as `irsim doctor` |

There is no `irsim check` command. From a shell, use `irsim bridge tool --action check --board <name>` with the canvas running, or `--page <id>` with an optional `--rest`.

A board passes `check` with no error and no warning. Errors are board runtime errors, page errors, console errors and failed requests. The warnings are an empty board, `layout: the content is ... px are cut off`, which means the board renders larger than its frame, and what the page checks find.

The page checks measure the rendered board: `text-contrast`, `disabled-not-marked`, `control-name`, `aria-valid`, `tap-size`, `focus-visible`, `text-cut`, `font-count`, `text-spill`, `text-overlap`, `squashed`, `broken-value`, `crowded-item`, `group-spacing`, `uneven-cards`, `highlight-padding`, `squeezed-text`, `crushed-bar`, `rounded-sticky`, `nested-radius`, `input-zoom`, `sideways-scroll`, `wrapped-label`, `covered-content`, `tight-targets`, `phone-table`, `motion-reduced`, `rtl-text` (warnings by default), and `line-end`, `crowded-area`, `accent-count`, `ragged-inset`, `label-beside-tall-box`, `live-state-name`, `motion-tempo`, `motion-sync`, `tabular-numbers`, `tiny-text`, `line-measure` (notes by default).

- `aria-valid` reads the ARIA of the rendered board with axe-core: roles that do not exist, states a role needs or does not support, values that are not valid, children and parents a role needs, and `aria-hidden` on a control that takes focus.
- `control-name` also covers ARIA controls such as `role="switch"`, `role="tab"` and `role="textbox"`, pictures with `role="img"`, `<summary>`, image buttons and image map areas.
- `aria-valid` and the extra `control-name` rules run in the first theme only, because the markup is the same in each theme.
- A check that covers a WCAG 2.2 criterion names it, such as `WCAG 1.4.3 AA`, on the Rules tab and in `irsim rules`. A finding names the criteria that its problem breaks, so a `tap-size` finding for a limit over 24 px names none. A board with no findings has no automated findings. That does not prove conformance, because most criteria need a person.
- `text-contrast` measures text at its faintest. Text faded by its own opacity or a parent's is a warning, except in a disabled control or its label (`disabled`, `aria-disabled="true"`, `data-disabled` or `inert`). A faded control without one of those is `disabled-not-marked`. For text with an endless opacity animation it measures the lowest opacity of the loop. For `background-clip: text` it measures every color stop of the gradient, and the faintest one counts.
- `motion-reduced` renders the board with `prefers-reduced-motion: reduce`. It flags a CSS or Web Animations animation that changes more than opacity, and an element that a script keeps moving or resizing. It reads the boxes every 100 ms for 300 ms, and for 600 ms when one changed. A single jump, and boxes that move only because text changed, such as beside a timer, pass. Drawing inside a `canvas` is not measured.
- `live-state-name` flags visible live regions (`role="status"`, `role="alert"`, `role="progressbar"`, `aria-live`) and non-hidden infinite animated indicators that lack an accessible name or status label (including screen-reader text). Decorative motion marked `aria-hidden="true"` and spinners inside named buttons or live regions pass.
- `motion-tempo` flags running infinite animations that loop too fast: under 500 ms for rotation spinners, and under 800 ms for pulse, twinkle, or other non-spinner loops (aim for 0.7–1 s for spinners and 1.2–3 s for live agent loops).
- `motion-sync` flags two or more non-hidden sibling elements running the same infinite animation in one container when their durations differ by more than 100 ms, or their delays differ by more than 50 ms without a uniform stagger step.
- `tabular-numbers` flags live/clock timers and numeric table columns (2+ numeric cells) that do not use `font-variant-numeric: tabular-nums`, `font-feature-settings: "tnum"`, or a monospace font.
- `nested-radius` compares a box with the nearest drawn box around it when the box has the same space to both sides of a corner. The outer radius is the inner radius plus that space, with 2 px of tolerance. It skips spaces over 24 px, spaces that leave under 4 px of expected radius, square boxes and pills.
- `line-measure` reads paragraphs of at least 120 characters and three lines. It notes more than 90 characters per line, and a line height under 1.3 or over 1.9.
- `input-zoom` runs on boards 430 px wide or less. It flags an input, select, text area or `contenteditable` element with text under 16 px, except disabled and read-only fields.
- `phone-table` runs on boards 480 px wide or less (outside an `overflow-x: auto|scroll` container). It flags a table or ARIA `role="table"`/`role="grid"` whose column headers (4+) are detached from numeric values by a name/rowheader row, or that packs 6+ unlabeled numeric figures per row on one line without inline labels, units, or visual priority. Compact tables (2–3 key figures with adjacent headers) and labelled cards pass.
- A save bar or footer with rounded corners should not stick to the viewport. Keep a rounded bar in the page flow and give it a shadow, or make a sticky bar full-width and flush with no outer radius. `rounded-sticky` flags a rounded sticky/fixed bar.
- On a narrow screen, never put a text block beside a wide button in one row; stack the button below the text at full width.
- On a narrow screen (430 px or less), keep navigation bars, tab bars, and toolbars readable without wrapped, truncated, overlapping, or squeezed controls; use fewer items, a "More" menu, icons with accessible names, or a scrolling tab row.
- On a phone (430 px or less), avoid sideways page scroll (use a marked horizontal scroller for wide strips), keep 1 to 3 word badges/chips/pills/tabs/buttons on one line, pad scrollable content past fixed or sticky bars, separate small controls (< 44 px) by at least 8 px (except segmented controls and joined button groups), and keep readable text at least 12 px.
- Rows inside one card or list start on the same leading edge unless an icon, avatar, checkbox, or indent shifts them.
- On right-to-left boards, `rtl-side` (lint warning) and `rtl-text` (page check warning) flag physical left/right styles and classes, positive `letter-spacing` on Arabic text, `text-align: left` on Arabic text blocks, and missing `dir="rtl"` or `lang="ar"`. Both skip `dir="ltr"`, `<code>`, `<pre>`, `role="img"`, `<svg>`, `.map`, and `data-rtl-keep`, plus centered `left: 50%` and symmetric pairs.
- Any screen used on a phone needs a phone-sized board.

- `checks` in `design/rules.json` sets the level of each one, `warning` by default, and `exceptions` leaves out a finding with a reason.
- They run apart from the board's own code, so a board cannot replace the functions they use, and its content security policy does not stop them. They measure what the board shows, and the board decides that. A warning that starts with `page checks: not finished` gives the reason when they stop early.
- A board that does not answer in 45 s is an error, and the check goes on with the others. A board that is not ready after 15 s is loaded once more before it is an error.
- A page check ends after 110 s. It returns the boards that are done, and a warning on the page says how many are `not checked` and which call checks them: the same `check` with `rest: true`. Repeat it until the warning is gone.
- With `rest: true` a page check skips each board that has a check of its current version. A board is checked again when its file, a board it imports, a shared file, its size or props, or the checks and exceptions in `design/rules.json` changed since. The answer names the skipped boards that had errors or warnings. The server keeps this in memory, so after a restart `rest: true` checks every board. A check of the page without `rest` starts again from the first board.
- A page check also warns about an exception for a page check in `design/rules.json` that matches nothing. It does so when every board the exception can apply to has a finished check. For a `match` such as `Dialog:12` those are `Dialog` and the boards that import it.
- A board with a `theme` option is measured in light and dark. A board that only imports other boards, with `theme` as its one option, shows one fixed state and is measured in its default theme.
- When a page is checked, a problem that several boards share is listed once, on the first of them, with the number of boards.
