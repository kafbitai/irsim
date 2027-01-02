---
name: irsim-design
description: "The file formats of an irsim design folder: board files and design/canvas.json. Load it before you create or edit a board file or design/canvas.json, or when a project has a design folder of boards."
---

# irsim design files

Load this before you write a board file or `design/canvas.json`. For the order of work on a screen change (board first, user confirms, then code) follow the `irsim-workflow` skill.

## Where things live

- `.irsim.json` at the project root names the design folder: `{ "designDir": "design" }`. The default is `design`.
- `<designDir>/<Name>.html` is one board.
- `<designDir>/canvas.json` places boards on pages and in sections.
- `<designDir>/shared/` holds `*.css` (injected into every board), `*.js` and `*.mjs` (modules, reached as `shared.<name>`), and images and fonts (referenced as `./shared/<path>`). Names that start with `.` are ignored.
- `.irsim/` holds generated files (checks, screenshots, port). Never edit or commit it.

## A board file

Load the `irsim-review` skill before you draw a board.

- The file name is `<Name>.html`. `Name` matches `^[A-Za-z][A-Za-z0-9]*$`, for example `LeadsTable`.
- A legacy `<Name>.dc.html` is still read. Do not create new ones. When both exist, `<Name>.html` wins.
- A `.html` file is a board only when it contains `<board>` or a `<script type="text/x-board">`. Any other `.html` file in the folder is ignored. The legacy forms `dc-import`, `x-dc`, `text/x-dc`, `DCLogic` and `.dc.html` are still read and `irsim lint --fix` rewrites them. `--fix` rewrites a script type only when it is spelled `type="text/x-dc" data-dc-script`, and keeps any other spelling, because a rewrite would change the board hash.
- Parts of a board file:
  - `<title>`: the board title shown on the canvas.
  - `<script src="./support.js">` in the head. Leave it as written, the canvas serves the runtime under that name.
  - `<board>`: the template. Its children are rendered as written. `<helmet>` inside it holds the `<link>` and `<style>` elements that belong in the head.
  - `<script type="text/x-board" data-props='...'>`: the props as JSON in single quotes, then `class Component extends BoardLogic` with `renderVals()` returning the values the template uses.
  - `$preview` inside `data-props` is the board size `{ "width": n, "height": n }`. It is not a prop. Without it the size is 1440 by 900.
- A hole is `{{a.b.c}}`, a dotted lookup in what `renderVals()` returns. There are no operators or calls. `<sc-if value="{{x}}">` and `<sc-for list="{{xs}}" as="item">` are the only control tags.
- `<import name="Other" prop="value" ...>` mounts the board `Other` of the same folder. Every other attribute is a prop of it, and hyphens become camelCase: `empty-text` is the prop `emptyText`. `hint-size` and `hint-placeholder-*` are dropped. Write it as a pair with no content.
- `data-props` entries are `{ "editor": "text", "enum" or "number", "default": ..., "options": [...] }`, or `{ "editor": null }` for a prop only a parent passes. Do not name a prop `name`, `hintSize` or `hintPlaceholder<Something>`: `<import>` reads those attributes itself, and `irsim lint` reports `board-prop-reserved` as an error. Every other name works, HTML attribute names such as `title`, `style`, `class`, `id`, `dir` and `lang` included.

A complete minimal board:

```html
<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<title>Greeting: dark</title>
<script src="./support.js"></script>
</head>
<body>
<board>
<helmet>
<style>body{margin:0}</style>
</helmet>
<import name="Greeting" theme="{{theme}}" hint-size="480px,240px"></import>
</board>
<script type="text/x-board" data-props='{"theme":{"editor":"enum","default":"dark","options":["light","dark"]},"$preview":{"width":480,"height":240}}'>
class Component extends BoardLogic {
  renderVals() {
    return { theme: this.props.theme }
  }
}
</script>
</body>
</html>
```

## Props and state frames

- To render multiple states or data variants of the same board without duplicating `.html` wrapper files, add entries in `design/canvas.json` that set `board` to the base board name and `props` to the prop overrides (with a unique `name` and optional `title`).
- You can also pass `props` on a regular board entry (without `board`) to override its default props on the canvas.
- A wrapper `.html` file (`<import>` with fixed props) still works for backward compatibility or when a state needs a different `$preview` size or custom markup.
- Do not copy the base markup into a state board.
- Every board has a `theme` prop, `light` or `dark`, when the project has both themes.
- Use the native element first: `<button>`, `<a href>`, `<input type="checkbox">`, `<select>`. Add a `role` only when no native element fits, with the states and child roles that role needs.
- Write ARIA states as `true` or `false`, for example `aria-expanded="{{open}}"` with a boolean. Give every control a name: visible text, a `<label>` or `aria-label`. A `<label>` names a native field only, so a `<span role="checkbox">` or a `<span role="switch">` needs `aria-label`.
- A save bar or footer with rounded corners must not stick to the viewport. Keep a rounded bar in the page flow and give it a shadow, or make a sticky bar full-width and flush with no outer radius.
- On a narrow screen, never place a text block beside a wide button in the same row; stack the button below the text at full width.
- On a narrow screen (430 px or less), keep navigation bars, tab bars, and toolbars uncongested: use fewer items, a "More" menu, icons with accessible names, or a scrolling tab row so labels do not wrap, truncate, or overlap.
- On a phone (430 px or less), keep the page from scrolling sideways (wrap wide strips in an `overflow-x: auto` scroller), keep 1 to 3 word badge, chip, pill, tab, and button labels on one line, give scrollable content padding past fixed or sticky bars, keep at least 8 px between controls when either is under 44 px (except segmented controls and joined button groups), and keep readable text at least 12 px.
- Give inputs, selects and text areas at least 16 px text on a phone board, so iOS does not zoom on focus.
- On a phone or narrow board (480 px or less), do not squeeze a wide table into cards with detached column headers and rows of unlabeled numbers; keep headers adjacent to their values, show 2–3 key figures per card with inline labels and clear visual priority, or wrap wide tables in an `overflow-x: auto` scroller.
- A box near a rounded corner has the outer radius minus the space between them, when that space is 24 px or less.
- Keep body text about 60 to 75 characters per line with a line height of 1.5 to 1.6.
- Rows in one card start on the same leading edge unless an icon, avatar, checkbox, or indent shifts them.
- Never put a short single-line label inline beside a visibly taller multi-line box; stack the label above the full-width box so it keeps the container's shared leading edge and avoids awkward vertical centering.
- A screen used on a phone needs a phone-sized board.

## Live agent states

Read this when a board shows work that an agent does, waits for or has finished.

- Use one indicator for all live agent work, and a label that says what the agent does, such as "Reading 3 files". The label carries the meaning, so it stays when the motion stops.
- Animate only what runs now, in a loop of about 1.2 to 3 s that rests for part of each cycle. A spinner takes 0.7 to 1 s. Queued and finished items stand still, or use a dim form of the same indicator.
- Use fixed or seeded delays, never a random value at render, so two pictures of a board are the same.
- Keep the resting parts of an indicator faintly visible, and a little stronger in dark, for example 0.14 opacity in light and 0.20 in dark. This is for shapes, never for text.
- Keep text at 4.5:1 or more where it is faintest, also inside a faded parent. Dim text with the dim text token, not with opacity.
- A shimmer label is allowed when the project wants one. Its faintest color stop is at least 4.5:1, and it stops under `prefers-reduced-motion: reduce`.
- With reduced motion, show a complete still indicator and the same label. Stop movement made by a script too, not only CSS animations.
- Write a percentage, a count or a time only when the product measures it. Otherwise name the step. Write "Sent" or "Done" only after it happened, and draw the failed state too.
- A label, number or button that changes keeps its size and does not move what is beside it. Timers, prices and counts use `font-variant-numeric: tabular-nums`.
- Fold finished steps to one line with the result. Keep a step that failed or needs an answer open.

## Data

Give any screen with an `<sc-for>` list a `data` prop (`demo`, `worst`, `empty`) and keep each option's rows in `renderVals()`, then add a state frame in `design/canvas.json`:

```json
{ "name": "LoansWorst", "board": "Loans", "props": { "data": "worst" } }
```

```js
const rowsByData = { demo: [...], worst: [...], empty: [] }
return { rows: rowsByData[this.props.data] ?? rowsByData.demo }
```

Spread worst data across rows: a paragraph in a one-line slot, a long email or filename with no spaces, a 12-digit and a negative number, 0 and 1 items, a missing optional value, a one-letter name, a long Arabic name in an English row and English in an Arabic row, and 50+ rows when a list can grow. Each value must be possible in the real app, or be the longest value it accepts.

## Links in Play mode

Play mode opens the design folder only, so a route of the real app such as `href="/admin/settings"` is a 404 there. Wire tabs, nav items and the main flow of a screen:

- To another board or state frame: `<a href="BoardName.html">`.
- Inside the same frame, such as tabs: keep the value in `this.state` and change it with `onClick="{{handler}}"`. On an `<a>`, call `event.preventDefault()` in the handler.

## Tokens

- Colors, radius and type come from the project's token files (this repo: `app/src/app/ui-tokens.css` and `globals.css`). Write `var(--token)` and never a close value. If a value is missing, ask.
- Put styles that many boards share in `<designDir>/shared/*.css`.
- English boards set `<html lang="en" dir="ltr">` and the same on the root element. A project in another language sets its own `lang` and `dir`.

## design/canvas.json

Top level: `{ "version": 1, "pages": [...], "overrides": {...}, "bindings": {...} }`. `overrides` and `bindings` are required. The canvas writes them, so leave their content as it is. A new file starts with `"overrides": {"colors": {}, "radius": {}, "type": {}}` and `"bindings": {}`. `irsim lint` reports an error when either is missing or malformed.

Page:

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | yes | Used in the route `/p/<id>`. Lowercase kebab-case. |
| `title` | string | yes | Shown in the sidebar. At most 120 characters. |
| `icon` | string | no | A Lucide icon name in kebab-case. Give every page one. |
| `sections` | array | no | Section entries, below. |
| `boards` | array | yes | Board entries, below. |

Board entry:

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | Unique frame identifier (`^[A-Za-z][A-Za-z0-9]*$`). When `board` is omitted, matches `<name>.html`; a name with no file is dropped. |
| `board` | string | no | Source board file name without `.html`. Lets multiple frames render the same `.html` file with different `props` without duplicate wrapper files. |
| `props` | object | no | Prop overrides passed to the board component when rendering this frame (coerced according to `data-props`). |
| `title` | string | filled | Read from `<title>`. Never write it by hand for regular boards; for a frame with `board`, a custom `title` is kept by `irsim build`. |
| `width`, `height` | number | filled | Read from `$preview`. Never write them by hand. A size under 240 x 160 gets a lint warning and is fine for a small part. |
| `x`, `y` | number | filled | Canvas position. Leave out for a new board: irsim computes it. Write it only when the user names a position. |
| `placed` | `"hand"` | filled | Written by the canvas when a person moves the board. Only an arrange moves such a board. Never add or remove it. |
| `section` | string | no | The `id` of the innermost section of the same page. |
| `cluster` | string | no | The name of the group an arrange puts the board in, 1 to 60 characters. Boards of one section with the same `cluster` stand together. Without it the first words of the board name decide. |
| `interactive` | boolean | no | Overrides the guess whether the board is a prototype. |
| `expand` | string | no | `"fill"` makes it a web page in full screen play. |
| `device` | string | no | `"phone"`, `"tablet"` or `"none"`. Draws a device body outside the board size; guessed from size when omitted. |
| `scroll` | number | no | Default vertical scroll position in px (whole number >= 0; `0` or omitted means the top). Applies to the canvas, Play, thumbnails, pictures and export. |
| `variantOf`, `variantLabel` | string | no | Names the base board and the variant's label. Set when generating variants of a board so they are comparable in irsim. |
| `baseHash` | string | no | Written by the canvas. Do not write it. |

Section entry:

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | yes | Unique on the page. |
| `title` | string | yes | Shown as the section label. |
| `parent` | string | no | The `id` of another section of the page. At most 3 levels, no cycle. |
| `color` | string | no | `gray` (default), `blue`, `green`, `amber`, `purple` or `red`. |
| `x`, `y`, `width`, `height` | number | no | A stored area. All four or none. Written by the canvas and by an arrange. |
| `layout` | object | no | `{ "mode": "grid" \| "row" \| "column" \| "wrap" \| "flow" \| "free", "gap": 0 to 400, "columns": 1 to 20 }`. `wrap` needs `gap`. A `grid` without `columns` adds columns as it grows. Without `layout`, the engine picks `flow` when the boards link to each other, else `grid` for one size and `wrap` for mixed sizes, and a variants section is a row. `free` keeps the positions of its boards. |
| `variantOf`, `baseSection` | string | no | `variantOf` names the base board when this section holds variants; `baseSection` preserves the base board's previous section. |

A complete 2-page example (the fields marked filled are left out on purpose):

```json
{
  "version": 1,
  "pages": [
    {
      "id": "onboarding",
      "title": "Onboarding",
      "icon": "hand",
      "sections": [
        { "id": "greeting", "title": "Greeting" },
        { "id": "greeting-states", "title": "States", "parent": "greeting", "color": "red" }
      ],
      "boards": [
        { "name": "Greeting", "section": "greeting" },
        { "name": "GreetingDark", "section": "greeting-states" }
      ]
    },
    {
      "id": "settings",
      "title": "Settings",
      "icon": "settings",
      "boards": [{ "name": "SettingsForm" }]
    }
  ],
  "overrides": { "colors": {}, "radius": {}, "type": {} },
  "bindings": {}
}
```

`irsim build` fills `title`, `width`, `height`, `x` and `y` from the board files, computes `x` and `y` for boards that lack them (a new section is laid out as a block, a board joining a section with boards goes where the section's `layout` puts it, or beside them, a board whose `section` changed moves into the new section, and neighbours the section grows into are pushed, except boards a person placed), adds boards that no page lists to the `unsorted` page, and drops entries whose file is gone. A file that has no entry yet shows up on the `unsorted` page.

### Organizing sections and frames

- **State structure**: the engine computes positions from the `section` of each board, the order of the `boards` and `sections` lists, the section nesting, the `layout` of a section and the `<a href="Other.html">` links between boards. Set `layout` only when the automatic choice does not fit.
- **Arrange on request**: `irsim arrange --page <id> [--section <id>]` recomputes the positions of boards that are already placed. It replaces positions set by hand, so run it only when the user asks for an arrange or a tidy.
- **Clusters**: an arrange groups the boards of each section without a `layout`, and the boards in no section, in clusters. More than 8 boards are grouped by the first words of their names. State words such as Dark, Phone, Empty or Error do not count, and boards that match nothing go to the last cluster, Other. `irsim arrange` prints the clusters.
- **Group a page on request**: when the user asks to group a page or says a cluster is wrong, set `"cluster"` on the boards whose name puts them in the wrong group, then run `irsim arrange`. Tag only those boards. Never write `x` or `y` to form a group.
- **Never hand-place new boards**: Omit `x` and `y` on new board entries in `design/canvas.json` and run `irsim build` (or `irsim lint --fix`). Hand-guessing coordinates causes collisions and far-away outlier frames.
- **Keep sections and sub-sections cohesive**: When a section has sub-sections, put new frames in the right sub-section whenever possible. If a frame belongs directly to the parent section, omit `x` and `y` so it is placed beside the sub-sections.
- **Check for overlaps**: Run `irsim lint` after every `canvas.json` change and resolve any `board-overlap` warnings before finishing.

## Finish

1. Run `irsim lint`. Fix every error and read every warning. `board-legacy-format` warns when a board uses a legacy form and `board-prop-reserved` errors when a prop is named `name`, `hintSize` or `hintPlaceholder<Something>`. `board-raw-value` warns when a board writes a color or radius that a token of the design folder holds, and `board-theme` warns when a board does not follow light and dark. Both are off when their rule is off in `design/rules.json`. `board-dead-link` warns when a link opens no board in Play mode. `design_canvas {action: "lint"}` returns the same list.
2. Run `irsim build` to fill `canvas.json`. Never hand-write `title`, `width` or `height`. `irsim lint --fix` runs the build too, renames legacy `.dc.html` files to `.html`, and rewrites the legacy markup forms.
3. Run `design_canvas {action: "check", page: "<id>"}` and look at the screenshots. `check` also lists every lint error first, under `Format problems:`, and the warnings of the checked boards. It counts the other warnings, and `design_canvas {action: "lint"}` lists them.
4. Report each board as a clickable full irsim URL (`[BoardName](http://localhost:<port>/p/<page>?board=<Board>)`, using the active server origin/port from `design_canvas open`) or an inline screenshot — never raw `design/*.html` or `design/canvas.json` file names or `file://` links.
