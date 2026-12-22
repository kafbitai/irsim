# Design system page redesign

Issue #73, PR #76. This step changes boards only. App code follows after the owner approves.

## Problems in the current page

| Principle | Problem |
|---|---|
| Main task | The Components tab has no main task. The page opens with a blue explanation, a filter row and cards with two equal buttons each. The previews, which let a person recognise a component, are 96 px high. |
| Main task | The duplicate audit opens as a panel above the library and pushes it down. It lists raw markup such as `<span style="color: var(--muted-foreground);">`, most of it plain text spans, with a filled button on every row. A person cannot see what the element is. |
| Truthful status | All five default rules are `agent-only`, so `Run check` cannot find anything and the page shows a green `0 passing`. The rule dialog offers `Auto-lint` and `Agent + lint`, but no rule made there gets a `lintCode`, so nothing is checked. |
| Truthful status | A section named "Design system" counts as a component library. In this repository the page lists its own eight screens as components and marks seven as `Unused`. |
| Feedback | While data loads, and after a load error, the page says "No reusable components yet" and shows 0 in every tab. Three load errors overwrite each other in one banner, and there is no retry. |
| Hierarchy | Each rule row has up to five badges. `Agent rule` appears twice in one row. `Active` appears on every installed skill. |
| Plain labels | `Audit duplicates`, `Enforcement`, `Agent + lint`, `slug`, `PascalCase`, `curated`, `anti-slop`. |
| Mistakes | Delete rule and Remove skill run on one click with no undo. Delete sits beside Edit. A skill is installed without a way to read it, although an agent follows it. |
| Keyboard and focus | The tabs have no arrow keys and no linked panel. The dialogs do not trap or return focus. Labels are not linked to their fields. |
| Target size and contrast | The switch is 32 by 18 px and most row buttons are 28 px high. Field borders use `--border-strong`, which is under 3:1. The app's own field uses `--input`. |
| Narrow windows | At 390 px the session picker and the actions run off the right edge, and the explanation takes a 216 px high column. |
| Consistency | The page draws its own buttons, fields and dialogs where irsim has `ui/` parts. Pages links to it twice, from the header and from a card among the pages. |

## Design

Four tabs, each with one task:

1. **Components**: find a component and use it. Cards show the preview, the name and where it is used, grouped by section. The panel on the right shows the selected component: Copy import tag, Open board, the boards that use it and its options. A card is one control, so the arrow keys can move the selection.
2. **Duplicates**: choose what becomes a component. Rows show the rendered element and its boards. One action sends the selected elements to the agent. Ignore hides a row, and Show ignored brings it back.
3. **Rules**: set what agents follow. Rows are grouped by subject and have a switch, one strictness word and Edit. Delete is inside Edit. A count shows only for a rule irsim checks.
4. **Skills**: choose what the agent loads. Installed and Suggested use the same row. Read shows the text before an install. Import finds the file and shows it before it is saved.

In every tab: loading placeholders, a load error with its reason and Try again, an empty state with a next step, and Undo in the message after a delete, a remove or an ignore.

Under 900 px the component panel opens as a dialog. Under 640 px it is a bottom sheet, rows wrap and buttons are 40 px high.

Keyboard: arrow keys move between tabs and between cards. A dialog takes focus on its first field, keeps it, closes on Escape and returns it. The whole duplicate row toggles its checkbox. Every control shows the focus ring.

Pages keeps the header link and loses the card.

## Direction B

`CanvasDesignSystemTable` draws the components as a table with the board names in each row. It compares usage faster. Its previews are small and it repeats two buttons on every row. Direction A is recommended, because recognising a component by sight is the main task.

## App work after approval

- `lib/design-system.ts`: chosen library sections stored in the project instead of the name match, ignored duplicates, a readable label for a duplicate, no plain text elements in the audit, skill text for Read and for the import preview, restore for Undo, and no check choice on rules.
- `canvas/design-system/`: one component per tab, built from `ui/` parts and the shared dialog.
- `canvas/page-index.tsx`: remove the card.
- Tests for the changed library functions. Playwright comparison of board and app in light and dark.
