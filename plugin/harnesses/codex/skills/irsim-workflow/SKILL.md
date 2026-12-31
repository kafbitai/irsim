---
name: irsim-workflow
description: The design-first process for any project that keeps its screens as boards in irsim. Use before planning or changing anything a person sees (a screen, popup, state, layout or shared component), when the user pastes a screenshot or asks to move, add, remove or restyle UI, and when implementing from a board. The board changes first, the user confirms it, then the code follows, and the board stays in step with the app.
---

# irsim workflow

Load the `irsim-design` skill before you create or edit a board file or `design/canvas.json`.

The boards in the design folder are the design. The app must match them, and they must match the app.

## When this applies

Any change to what a screen shows or lets the user do: moving, adding, removing, resizing or restyling anything visible, including a one-control move or a layout that differs at one breakpoint.

It does not apply to a change that alters nothing a person sees (a refactor, a server-only fix with no visible effect).

## The order

1. Plan. Name the boards that change, what changes in each, and the app files that would follow. Put the board change in the plan as its own step, before the implementation steps. Follow the active question mode (see Question modes below) for open choices.
2. Change the board. Edit the board file, `<Name>.html` (`.dc.html` is a legacy form that is still read, and `irsim lint --fix` rewrites legacy forms). Draw the new states: disabled and locked controls, confirmation dialogs, empty, loading and error states, and every language and width the screen has. The canvas has no prop switcher: the user sees only the boards placed on a page. Draw each state, and each option of a choice the user must make, as its own state board: an `import` wrapper of the base board with fixed props, named `<Board><State>`, with a title, placed on the page. Group the states of one screen in a section (see Sections). Link tabs, nav items and the main flow to boards (`<a href="BoardName.html">`) or switch them with frame state, never to app routes, so Play mode has no 404.
3. Check the board. Run `design_canvas {action: "check", board: "<Board>"}` (or `page` for every board of a page). Fix every error and warning it lists, then open the screenshot it returns and look at it. Check again until it reports `ok`. After the check is ok, do the review step of `irsim-review`, then report what it found.
4. Report and stop. Present each changed board and state board as a clickable full irsim URL (`[BoardName](http://localhost:<port>/p/<page>?board=<Board>)`, using the active server origin/port from `design_canvas open`) or an inline screenshot, along with the plan and open choices. Never link or list raw `design/*.html` or `design/canvas.json` files (or `file://` links to them) when presenting boards for review, and never ask the user to set a prop value to see a state. Write no app code until the user confirms in a separate message. A request is not a confirmation: "implement", "make it", "move X" and a pasted screenshot all ask for the board change. The user can also confirm with the Approve button in irsim: a turn that starts with "Design canvas: the user approved board X" is the confirmation for that board. If that turn says the board changed after the approval, it is not a confirmation; ask again. When the user approves a board or page in agent chat instead of clicking Approve in irsim, call `design_canvas {action: "approve", board: "<Board>"}` (or `page: "<page>"` for every board on a page) to mark the approved frame(s) as approved on the canvas.
5. Implement. Read the board file again first, because the user may have edited it. A board the user edited is the source of truth over your last copy and over the plan.
6. Compare by looking. Screenshot the board in irsim and the running screen at the same width with Playwright, list every difference (layout, spacing, alignment, icons, cell content, header, footer), fix them, and screenshot again. Reading the markup or the component code is not a comparison.
7. Keep them in step. Any later change to a screen in the app updates its board in the same change. Add, rename or remove a board and update the project's board index.

## Question modes

The user chooses the question mode in the canvas composer (`Auto` or `Interview`). It applies to both new features and reported issues, and is stored per project in `.irsim/settings.json`. The default is `auto`. Each claimed canvas turn names the active mode.

- **Auto mode (`auto`)**: Research the codebase first, then online sources when needed. Pick the best tradeoff without asking the user. Briefly state the choices and assumptions you made so the user can correct them.
- **Interview mode (`interview`)**: Still research the codebase and public sources first, and never ask what they already answer. Ask the remaining questions in one batch where possible. Give each question short options, and mark a recommended option when one exists so it is preselected for fast confirmation (never treat a preselected option as auto-submitted). Always allow a free-text answer or skipping.
  - On the canvas, send the batch with `design_canvas {action: "ask", id, body?, questions: [{id, prompt, options: [{id, label, recommended?}], allowFreeText?}]}`. Wait for the user's submitted answers before proceeding.
  - In a terminal with no canvas open, use your own question tool with the recommended option first, or write plain numbered questions with short options and mark the recommended one.

## The canvas link on an Orca work item

When the work is tracked as an Orca work item, the item carries a link to its canvas, next to the pull request and issue links. Do this once, as soon as the first board is ready to look at:

- Run `irsim link --page <page>` (add `--board <Board>` for one board) in the project. It prints an address that stays the same when the canvas restarts, and that starts the canvas when it is down. Do not put a `http://localhost:<port>/p/...` address on an item, because it stops working when the server stops.
- In the bot's own chat, run `orca bot item link <n> '<address>'`. A worker that has no item of its own gives the address to its coordinator in its final report, and the coordinator attaches it.
- A bot that attaches a link from another computer (a worker on a paired Orca server made it) runs `irsim link --watch on` once on its own computer. irsim then tells the paired computer when the item opens or closes, so the canvas stays up while the item is open.
- When the command says that the link opens only on this computer and the person or the coordinator is on another computer, say so in place of attaching it. Only a person chooses `irsim link --host`, because it opens the canvas to the network.

## Sections

- `design/canvas.json` groups a page's boards in sections: `"sections": [{ "id": "leads", "title": "Leads" }, { "id": "leads-incoming", "title": "Incoming", "parent": "leads", "color": "red" }]`. A board joins one with `"section": "leads-incoming"`.
- Put one screen in one section, and each group of its states in a sub-section. Sections nest at most 3 levels.
- `color` is one of `gray` (the default), `blue`, `green`, `amber`, `purple` and `red`. Use it to tell groups apart, for example `red` for error states.
- A page in `design/canvas.json` has an optional `"icon"`, a Lucide icon name in kebab-case. Give every new page an icon that fits its subject, and change it when the user asks.
- State structure, not coordinates: the section of each board, the order of boards and sections in their lists, and, only where the automatic choice does not fit, a section `"layout"` mode (`grid`, `row`, `column`, `flow`, `wrap` with a `"gap"`, or `free` to keep positions set by hand).
- To recompute the positions of boards that are already placed, run `irsim arrange --page <id>` (add `--section <id>` for one section). It replaces positions set by hand, so run it only when the user asks for an arrange or a tidy. It also groups related boards by name. When the user says a group is wrong, set `"cluster": "<name>"` on the boards it misplaces and run it again.
- Always omit `x` and `y` on new board entries and run `irsim build` (or `irsim lint --fix`): a new section is laid out as a block (a flow when its boards link to each other, else a grid for one size and rows for mixed sizes), a board joining a section that has boards goes where the section's `layout` puts it, or beside them, and loose boards go below the existing content. To move a board to another section, change its `section` and leave its `x` and `y` as they are: the build moves it there. Boards that already have positions stay, unless a section grows into them or a new board comes before them in a section layout; a board a person moved (`"placed": "hand"`) always stays. Do not place boards by hand; write `x` and `y` only when the user names a position. A drag on the canvas moves only the frames in it.
- Keep new sections and frames well organized: put related screens in the right sub-section rather than leaving stray frames outside sub-sections, and run `irsim lint` to verify there are no `board-overlap` warnings.

## Variants

When asked to generate variants of a board from the agent session, generate them in a comparable way, not as separate frames:

- A variant is an alternative version of a base board to compare side by side. Do not draw it as a state board (`dc-import` wrapper) or an isolated separate frame.
- Copy the base board file to `<Base>Variant<Label>.html` (for example `LeadsVariantSimpler.html` or `LeadsVariantOption1.html`). `<Label>` in the file name follows the board name rule: letters and digits only, starts with a letter, no spaces. `variantLabel` itself can be any text, such as `Option 1`. Edit each copy in its requested direction, keeping the board preview size and board conventions.
- Place the base board and its variants in a dedicated variants section on the page in `design/canvas.json`:
  - Section entry: `{ "id": "<base>-variants", "title": "<Base> variants", "variantOf": "<Base>" }`. Write `<base>` in lowercase because the app lowercases the section id (`Leads` gives `leads-variants`). If the base board was already in a section, include `"baseSection": "<previous-section>"` with that section's id.
  - Base board entry: `"section": "<base>-variants"` (the same lowercase id).
  - Each variant board entry: `"section": "<base>-variants"` (the same lowercase id), `"variantOf": "<Base>"`, `"variantLabel": "<Label>"`.
- Run `irsim build` (or `irsim lint --fix`) to place the boards and fill `canvas.json`.
- Run `design_canvas {action: "check", board: "<VariantBoard>"}` on each variant board.
- Report the clickable full compare URL (`[Compare <Base>](http://localhost:<port>/p/<page>/compare/<Base>)`, using the active server origin/port from `design_canvas open`) so the user can open Compare, view the base and variants side by side, and choose one or discard them.

## Rules

- A board that shrinks by more than 30% in `git diff --stat` needs the user's yes in chat before you keep it.
- Shared boards (table, sidebar, topbar, menu, nav) move many screens at once. Say which screens a change touches.
- Use only the project's design system values. Never pick a close enough color or radius. If a value is missing, ask.
- Read only the boards you change, with `rg` or `sed -n`, never a whole large board.
- A pull request that changes UI source without a board change is incomplete, unless the change alters nothing visible and says so.
- Replies to canvas comments: Reply in at most three short sentences. Put long detail in the board or a file and link to it, not in the reply.
- Styles that many boards share go in `design/shared/*.css`, helpers in `design/shared/*.js` (the exports reach a board script as `shared.<name>`, for example `design/shared/table-sort.js` as `shared.tableSort`), and images and fonts in `design/shared/`, referenced as `./shared/<path>`. Keep components as `import` boards.
- Extract repeated UI elements (such as status pills, integration badges, nav bars, or dialogs) into reusable component boards placed in a `design-system` or `components` page/section (or a section listed in `design/design-system.json`, when that file exists), and `<import>` them across boards so updates stay in sync. Check `design/rules.json` and `.agents/skills/` for active project design rules and skills.
