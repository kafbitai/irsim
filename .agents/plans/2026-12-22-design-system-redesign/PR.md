# feat: add the Design System page for components, duplicates, rules and skills

https://github.com/kafbitai/irsim/pull/76

Closes #73

## What changed

**The `/design-system` page** has four tabs, each with one task. It opens from the Pages header and from the canvas sidebar.

- **Components**: a gallery of the component boards, grouped by section, with a live preview of each in the theme of the page. A side panel shows the selected component: Copy import tag, Open board, the boards that use it and its options. Search, a Not used filter, New component, and Choose sections, which stores the library sections in `design/design-system.json`. Until a person chooses, a page or section named "Design system" or "Components" is the library.
- **Duplicates**: elements drawn by hand in two or more boards, each rendered on its own. The selected ones go to the agent as one request, or to the clipboard when no session is listening. Ignore has Undo, and Show ignored brings a row back.
- **Rules**: the rules agents follow, from `design/rules.json`, with a switch, one strictness word and Edit. Delete is in the Edit dialog and has Undo.
- **Skills**: installed and suggested skills. Read shows the text before an install. Import takes a GitHub link, an https link, a folder of the project or pasted text, and shows the text before it is saved. Remove has Undo.

Every tab has loading placeholders, a load error with its reason and Try again, and an empty state with a next step. Under 900 px the component panel opens as a dialog, and under 640 px as a bottom sheet.

**Keyboard**: arrow keys move between tabs and between cards. A dialog keeps the focus, closes on Escape and gives the focus back. When a focused control goes away, as after Ignore or Remove, the focus moves to the control that takes its place.

**Safety**: a skill link must be https, and private addresses are refused, mapped IPv6 included. Redirects, size and time are limited. A malformed `rules.json`, `design-system.json` or `canvas.json` is reported and not overwritten. Skill paths refuse symlinks.

**Elsewhere**: the inspector shows `Used by (N)` next to `Imports (N)`. The irsim-workflow skill and the agents template tell agents to reuse components and to read the rules.

Not in this pull request: irsim checking the token rule and the light and dark rule itself.

## Canvas boards

The boards in `design/` (page `canvas-app`) must match the canvas app in `app/src/canvas/`. See `AGENTS.md` for the source to board table.

- [x] ~~This pull request changes nothing a person sees, so no board changes.~~ Not applicable: it adds the Design System page.
- [x] Every changed screen, part or state has its board changed in this pull request. Boards: `CanvasDesignSystem` and its state boards (45 boards), `CanvasPages`, `CanvasSidebar`, `CanvasInspector`.
- [x] A new part, state or prop has a board or a board prop, a row in the `AGENTS.md` table, and a position in `design/canvas.json`.
- [x] `design_canvas check` on `canvas-app` reports no errors and no warnings. Run board by board on the 48 boards of this pull request, as `AGENTS.md` allows for a large page: no errors and no warnings.
- [x] I compared the board and the running canvas at the same width, light and dark, and listed the differences I fixed. 44 boards at 1280, 820 and 390 px, against a sample project with the same content. Fixed: the rows of Used in were 1 px too high, and the board wrote the ignored message in another way than the app. Nine frames were too short with wider system fonts. What still differs is sample data.
- [x] ~~A removed or renamed part has its boards and table row removed or renamed.~~ Not applicable: no part that is on `main` was removed or renamed.

## Screenshots

Board on the left, running canvas on the right. The round mark at the bottom left is the Next.js dev indicator.

![Components, light](https://github.com/user-attachments/assets/720c9c30-8244-474a-8237-73f8f9c6334e)
![Components, dark](https://github.com/user-attachments/assets/9b880455-29a2-49a2-903c-7c7ff16005dd)
![Duplicates](https://github.com/user-attachments/assets/a969d638-c8f6-4871-b1c1-7019101877f2)
![Rules, dark](https://github.com/user-attachments/assets/4e421ec2-203f-4474-959e-3221e8394c82)
![Skills](https://github.com/user-attachments/assets/d5b47687-0189-418f-9072-63ed8eb4ada0)
![Import skill](https://github.com/user-attachments/assets/caccd00c-8bf3-4d42-8ecf-e7857e549755)
![Components on a phone](https://github.com/user-attachments/assets/d98496ea-c07e-4953-a87f-a8caabb25c09)
![Component detail on a phone](https://github.com/user-attachments/assets/95aa1e96-e34c-41da-8649-066f62a97060)

## Checks

- [x] Affected tests pass: 50 tests in the four design system files, and the full suite in CI.
- [x] New tests that only catch a regression or prevent a bug, no testing for constants or how the UI should look like, this is a visual test and review not a code test.
- [x] Lint and typecheck pass

Search, filter, copy import tag, open board, choose sections, new component, request to the agent, ignore, restore, the rule and skill actions with Undo, Try again, and the focus after each were run in Chromium.

