<!-- IRSIM_START -->
## Design boards (irsim)

The boards in `design/` are the design, shown by irsim (`irsim serve`). Load the `irsim-workflow` skill before any change to what a screen shows.

- Do not choose board positions. In `design/canvas.json` state each board's section and order and omit `x` and `y`: `irsim build` computes them. `irsim arrange --page <id>` recomputes placed boards; run it only when the user asks.
- The board changes first. Plan it as its own step, draw the new states, check it with `design_canvas {action: "check"}` until it reports ok, and look at the picture with the `irsim-review` skill.
- The canvas has no prop switcher. Draw each state the user must see as its own state board (an `import` wrapper with fixed props), group a screen's states in a section of `design/canvas.json`, and report each state board's clickable full irsim URL, never a prop value to set.
- Stop after the board change. Report each board with a clickable full irsim URL (`[BoardName](http://localhost:<port>/p/<page>?board=<Board>)`, using the active server origin/port from `design_canvas open`) or an inline screenshot — never raw `design/*.html` or `design/canvas.json` file names or `file://` links — along with the plan and the open choices, then wait for the user's separate confirmation before writing app code. An approval from the irsim Approve button is that confirmation for its board.
- After confirmation, read the board again and implement from it. Compare the board and the running screen with Playwright screenshots, not by reading code.
- Keep the boards in step with the app: a later screen change updates its board in the same change.
- Follow the active question mode (`auto` or `interview`, default `auto`): in `auto`, research codebase first then online, pick the best tradeoff, and state choices briefly; in `interview`, research first and batch short questions with recommended options preselected via `design_canvas {action: "ask", id, questions}` (or your own question tool / numbered list in a terminal with no canvas open).
- A pull request that changes UI source must change a board, or state that nothing visible changed.
- A review does not review board files. It checks that the boards and the app in the pull request show the same thing; the user accepts a board by looking at it in irsim.
- Styles that many boards share go in `design/shared/*.css`, helpers in `design/shared/*.js` (the exports reach a board script as `shared.<name>`, for example `design/shared/table-sort.js` as `shared.tableSort`), and images and fonts in `design/shared/`, referenced as `./shared/<path>`. Keep components as `import` boards.
- Reusable components: draw repeated UI elements (pills, badges, nav bars, dialogs, cards) once as component boards in a `design-system` or `components` page/section (or a section listed in `design/design-system.json`, when that file exists) and `<import>` them across screens instead of duplicating markup. Follow active design system rules in `design/rules.json` and installed design skills in `.agents/skills/`.
<!-- IRSIM_END -->
