# irsim agent rules

## The canvas app has boards

`design/` holds boards that draw the irsim canvas app itself, on three pages.
The page `canvas-app` (`/p/canvas-app`) holds the app screens and their parts.
The page `canvas-system` (`/p/canvas-system`) holds the `UpdateNotice*` and `CanvasSettings*` state boards, except `CanvasAppSettings`, which stays on `canvas-app`.
The page `council` (`/p/council`) holds the `CanvasCouncil*` boards.
The boards and the app in `app/src/canvas/` must show the same thing.
A change to one updates the other in the same pull request.
The page `cloud` (`/p/cloud`) holds the `Cloud*` boards, the design of the hosted cloud workspace.
That product has no app code in this repository yet, so those boards have no row in the table below and no app file to match.
The page `hosted-review` (`/p/hosted-review`) holds the `HostedReview*` boards, the review of a pull request in the site that `irsim export --base` writes.
Its source is `bin/lib/preview/`, not `app/src/canvas/`, and the rules for boards and code are the same.
The page `devices` (`/p/devices`) holds the `CanvasDevice*` boards, a proposal for device sizes and mockups on the canvas.
It has no app code yet, so those boards have no row in the table below.
The page `clusters` (`/p/clusters`) holds the `CanvasClusters*` boards, the names of clusters on the canvas after an arrange.
The page `redesign` (`/p/redesign`) holds the `CanvasNext*` boards, a proposal for the tokens, the editor layout and the state of a frame while an agent works.
It has no app code yet, so those boards have no row in the table below.
The boards of the app stay as they are until the app code changes.
The proposed font is in `design/shared/`, with its licence.

List the boards of a folder with its prefix, for example `ls design/CanvasChange*`.
To find the boards of one file, search for its path below `app/src/`, for example `rg -l 'canvas/minimap.tsx' design`.
A comment under the `<title>` of a board names its source files and describes its props and its state.

| Code folder | Boards in `design/` |
|---|---|
| `app/src/canvas/` | `Canvas*`, `UpdateNotice*` |
| `app/src/canvas/approvals/` | `CanvasInspector*` |
| `app/src/canvas/changes/` | `CanvasChange*` |
| `app/src/canvas/comments/` | `CanvasThread*`, `CanvasCommentForm*`, `CanvasSession*`, `CanvasAppMobileThread*`, `CanvasToastWorksAgain*`, `CanvasComposerLimit*`, and `CanvasPromptThread`, `CanvasTopBar` |
| `app/src/canvas/council/` | `CanvasCouncil*`, and `CanvasAgentMark`, `CanvasChangeSample` |
| `app/src/canvas/design-system/` | `CanvasDesignSystem*` |
| `app/src/canvas/variants/` | `CanvasInspector*`, and `CanvasComposerOptions` |
| `app/src/lib/` (`json-problem.ts`, `council/`) | `CanvasLoadError*`, `CanvasCouncil*` |
| `app/src/ui/` | `Canvas*IconPicker*`, `CanvasSession*`, and `CanvasAgentMark` |
| `app/src/app/` (`ui-tokens.css`, `globals.css`) | the token block in every `Canvas*` and `UpdateNotice*` board |
| `bin/lib/preview/` | `HostedReview*`, and `CanvasChanges` |

## When you change the canvas app

1. Load the `irsim-workflow` skill before changing what a screen shows.
2. Change the board first, check it with `design_canvas {action: "check", page: "canvas-app"}` or `design_canvas {action: "check", page: "canvas-system"}`, and look at the screenshots.
A page check stops at its time limit on a large page.
Then make the call it names, `design_canvas {action: "check", page: "canvas-app", rest: true}`, until no board is left, and check both pages.
3. Stop and wait for the user's confirmation before writing app code, as the skill says.
4. After the code change, compare the board and the running canvas at the same width with Playwright screenshots, light and dark.
5. A new part, state or prop gets a board or a prop on the existing board, a comment in the board that names its source files and describes the prop or state, and a position on its page and its section in `design/canvas.json` that no other board covers.
A new code folder, or a board outside the prefixes of its folder, also gets an entry in the table above.
6. A removed or renamed part removes or renames its boards, and updates their comments and the table above.
7. Use the tools already installed on the machine. Playwright launches the installed Chrome, Chromium, Brave or Edge (`channel` or `executablePath`); do not download Playwright's Chromium or add a heavy dependency where a lighter path exists.

## Layout checks

On top of the format rules, `irsim lint` checks the geometry of a page and `design_canvas {action: "check"}` measures each rendered board.

- A drag on the canvas moves the frames in it and nothing else: a frame dropped on top of another stays there, and the frame under it does not move. Auto layout is an explicit action, the page's Arrange. An undo or a redo restores positions exactly, and only when another board has taken the place since does it place boards clear of each other (`clearCovered` in `app/src/lib/canvas-layout.ts`); a hand-placed board goes back exactly and the computed boards under it move. An agent that writes `design/canvas.json` states structure (section, order, section `layout` mode, board links) and omits `x` and `y`: `irsim build` and `syncFromDisk` compute them with `layoutPage` in `app/src/lib/layout-engine.mjs`. A new board in a section with a `row`, `column`, `grid`, `wrap` or `flow` layout goes where that layout puts it, and a board whose `section` changes moves into the new section; a hand-placed board stays, and in a section that holds one the new board takes the best free spot. Any other board that already has a position moves only when a new, moved or resized board, or the section it grows, runs into it, when a new board comes before it in the layout of its section, or when a `grid` without `columns` has more than twice as many rows as columns and adds columns. A drag on the canvas stores `"placed": "hand"` on the board, and then only an arrange moves it. `irsim arrange --page <id> [--section <id>]` recomputes placed boards on request. Only an arrange groups related boards in clusters, by the `cluster` of a board or the first words of its name (`clustersOf` in `clusters.mjs`), and a section with a `layout` has none. The arrange leaves room for the name of a cluster above it, and stores an area for a section whose clusters have names, so that the names are in its box. `layout-engine.mjs`, `clusters.mjs` and `board-placement.mjs` exist in `app/src/lib` and `bin/lib` with identical bytes.
- `board-overlap` (warning): two boards of a page cover part of each other, so the board under them cannot be seen or approved. A person may have put them there, so it warns instead of failing the folder. Arrange the page, or drag one of them, before a review. `irsim lint --json` gives the board path and the shared area.
- `board-rect` (error, warning): a board missing `x`, `y`, `width` or `height`, or with a size of 0, is an error; a width under 240 or a height under 160 warns, because a resize on the canvas cannot make it that small unless it is a deliberate small part.
- `layout: the content is 1520 px wide, the frame is 1440 px, and 80 px are cut off` (warning): the board renders bigger than its frame, so the canvas and the thumbnail clip it. Make the frame in `design/canvas.json` fit the board, or shorten the board. A board that scrolls on purpose is the only case that keeps the warning.
- `board-raw-value` (warning): the board writes a color or radius that a token declared in `design/` holds. A value with no token, SVG artwork, a token fallback and white or black text are not reported.
- `board-theme` (warning): the board has no theme option, does not pass it to an import, or declares a color token without its dark value. Both checks live in `design-rules.mjs`, in `app/src/lib` and `bin/lib` with identical bytes, and both stop when their rule is off or deleted on the Rules tab.
- `board-dead-link` (warning): a link in the board opens no board in Play mode, such as `<a href="/admin/settings">` or a link to a board that does not exist. Link to `BoardName.html`, or handle the click in the board. A link whose click the board handles, or with a `{{value}}` in its `href`, is not reported. The check is in `link-rules.mjs`. It reads links with `board-href.mjs`, which Play and the layout engine use too, so `app/public/runtime/board-href.js` holds the same bytes.
- Frames close but clear of each other are fine: a page groups related boards with 40 to 60 px gaps on purpose. Only shared area is a problem.
- A section stores all four of `x`, `y`, `width` and `height` or none of them (`section-area`), and a board cannot name a section the page does not have (`section-missing`). The area the canvas draws for a section comes from its boards and its stored area, so fix board positions rather than section numbers.

## Board conventions

- English only: `<html lang="en" dir="ltr">` and `dir="ltr" lang="en"` on the root div, because the irsim runtime previews boards right to left by default.
- Every board has a `theme` prop (`light` or `dark`). A board that imports another passes `theme="{{theme}}"` down.
- Tokens come from `app/src/app/ui-tokens.css` and `app/src/app/globals.css`. Use `var(--token)` only, never a close color.
- State boards (`CanvasFramePending`, `CanvasAppPlaying`, and the others) are `import` wrappers with fixed props, so they follow the base board without a second copy of the markup.

## Public repository

irsim is public and open source, and any team can use it. Follow "Keep private details out of public repositories" in the `engineering-discipline` skill from [kafbit/skills](https://github.com/kafbit/skills) (`npx skills add kafbit/skills --skill engineering-discipline`).

- Describe a feature by the general case it serves: "a remote box on a private network", not the name of a team's server.
- Kafbit, the publisher, is the only company name the repository uses: in the license, the package scope and the plugin manifests.

## Pull request description

- Use `.github/pull_request_template.md` and fill in every section.
- Check every checkbox. An unchecked box means the work is not done.
- A box that does not apply is also checked, with the text struck through and a note that says why: `- [x] ~~Text of the item.~~ Not applicable: reason.`
- Never delete an item and never leave it unchecked without a reason.
- A screenshot never goes into the repository, `.agents/plans/` included. GitHub hosts it as user content.
- Attach images with `gh pr create`, `gh pr edit` or `gh pr comment` and `--attach <file>`, once per image. The body keeps `![alt](./file.png)`, and `gh` replaces that path with the uploaded `https://github.com/user-attachments/assets/<id>` URL. With `--body-file`, the path is relative to the directory of that file. An older `gh` has no `--attach`: check `gh pr comment --help` and update `gh`.
- After the upload, read the URLs back with `gh pr view --json body,comments`, keep them in the plan's `PR.md`, and delete the local image files.

## Reviewing a pull request

The user accepts a board by looking at it in irsim (the Approve button or a reply in chat). A review, by a person, a review tool or an AI agent, does not review board files.

- Do not comment on the markup, styles, copy, structure or layout numbers of `design/*.html` and `design/canvas.json`. `.gitattributes` collapses them on GitHub and GitLab for this reason.
- Do check that the boards and the app agree, using the table above:
  - a change to what a person sees in `app/src/canvas/` has its board changed in the same pull request,
  - the board shows the same states, labels, controls and layout as the code,
  - a board change has the app change it describes,
  - a new part, state or prop has a board or prop, a comment in the board and a position in `design/canvas.json`,
  - a token change in `app/ui-tokens.css` or `app/globals.css` is copied into every board token block.
- Report a mismatch as a finding on the app file, and name the board.
- Check the diff, the commit messages and the pull request text for private details, as the `engineering-discipline` rule in "Public repository" lists. Report each one as a finding with its file and line.

## Before you finish

- `design_canvas {action: "check", page: "canvas-app"}` and `design_canvas {action: "check", page: "canvas-system"}` report no errors and no warnings.
- When a page check stops at its time limit, repeat it with `rest: true` until no board is `not checked`.
- An exception in `design/rules.json` that a page check reports as unused is removed or corrected. A new line in a board moves the lines that `match` names.
- `irsim lint` reports no `board-rect` error, no `board-overlap` warning is left on the boards you placed, and the boards you changed report no `layout:` cut-off warning.
- The pull request description has the board checklist from `.github/pull_request_template.md` filled in.
