# Design checks and design rules

Status on 2026-12-27: pieces 1 and 2 are merged. Pieces 3 to 7 are below, in the order of their value. The first version of this plan, with the full research, is in the git history of this file (commit 07c5aa2).

Related: issue #12 (visual identity checker and brand rules).

## Goal

An agent that draws a board in irsim ends with a design that a senior product designer would accept. Checks measure what a script can measure. Written rules and a review step cover what needs judgement. A project can change or turn off each one.

## Done

| Piece | Pull request | What works now |
|---|---|---|
| 1. Rules that reach the agent | #155 | `irsim rules` and `design_canvas {action: "rules"}` print the active rules, levels and exceptions. `design/rules.json` holds `checks` and `exceptions`. The levels are `error`, `warning`, `note` and `off`. A check that the file does not name uses its default. |
| 2. Checks that measure the page | #156 | `text-contrast`, `disabled-not-marked`, `control-name`, `tap-size`, `focus-visible`, `text-cut` and `font-count`, in light and dark. Sample boards in English and Arabic. A CI job that checks two boards in the production build. |

### What the first plan got wrong

| The plan said | What is true |
|---|---|
| Axe adds about 30 s for each theme on 353 boards | The first version took 256 s on `canvas-app`. After the speed work it takes 84 to 118 s, and a page check stops at 110 s. On a busy machine 134 and 194 boards were not checked. Each new check must be cheap. |
| Axe measures contrast | Axe skips Arabic text. irsim has its own measurement for that text. |
| Measuring a state board in one theme is enough | It hid one real problem: the phone More menu has no background in dark. The review of #156 recommends to keep it, because it was the only one. |
| An exception names a board and a text | An exception can also match a source line, and then it stops matching when the line moves. Lint reports an unused exception for its own checks, and not for the page checks. |
| Findings in boards that the branch did not change are one line | Not built, and cut. Grouping by source line and exceptions already keep the list short: this repository has 22 exceptions and no other warning from these checks, except on boards that a check did not reach. |
| 20 checks, nine of them notes in one piece | Cut to the ones below. See "Cut". |

## Limits measured on real boards

On 2026-12-27 a throwaway script, not in this repository, measured the 495 boards of `design/` and three invented pages: a crowded card list, a calm version of it, and a weak landing page section. Miniature boards inside a board are left out, because their texts belong to a picture.

| Measure | Real boards | Invented pages | Result |
|---|---|---|---|
| Texts in one repeated card or row | 56 places. Half have 2, 98% have 6 or fewer. One has 21: three whole panels side by side | Crowded 25, calm 4 | A clear gap. Limit 12 |
| Height of a repeated card on a phone | None of 118 phone boards has one over half a screen | Crowded 451 px on an 844 px screen | A clear gap. Limit: half of the device |
| Texts in an area of 400 × 400 px | 98% have 32 or fewer, the most is 46 | Crowded 23 | No gap. This measure cannot find the crowded list |
| Boxes in the same area | 98% have 49 or fewer. All 9 boards over 60 are zoomed-out canvases or heat maps | Crowded 6 | No gap |
| Elements in one strong color | 95% have 8 or fewer. All 16 boards over 12 are canvases or heat maps | | Finds data colors, not mistakes |
| Space between groups is not larger than inside them | 26 places, 2 findings, both wrong: a line separates the groups. Without miniatures and groups with a line: 18 places, 0 findings | Not planted | Usable when groups with a line or a box are left out. A planted board has to prove it |
| Cards in one row with different heights | 0 | Weak section: 140, 167 and 221 px | Usable |
| Highlight with no space at its sides | 0 | Weak section: 1 | Usable |
| Line that ends in empty space | 7 boards have such lines, 0 findings | Weak section: 2 | Usable, tried on one kind of drawing only |
| Control with no sign that it can be clicked | 14 places on 106 boards, most of them rows and tabs that are clear in context | Weak section: 2 | Too many wrong findings. For the review |
| Phone or tablet board taller than its device | 15 of 70, the same 15 phone boards that #158 counts | | Usable |

How a limit is set, for these checks and for later ones:

1. Measure all real boards and the planted board.
2. Put the limit between the 98th percentile of the real boards and the planted value.
3. Read every finding over the limit, or 30 of them. When more than 1 in 10 is wrong, or there is no gap, the check is a `note` or it is left out.
4. A project sets its own limit with `max` in `design/rules.json`.

These numbers come from one project with a mature design. They are a start, and not a standard.

## Remaining pieces

Sizes count changed lines without sample boards: S is under 200, M is 200 to 800.

### 2b. Finish the page checks (S)

- Goal: a check of a large page always finishes, so the new checks have room.
- Work: one call checks the boards that are left after the time limit. An unused exception of a page check is a note. A board that is not ready loads once more before it is an error. The three app problems that are hidden by exceptions are fixed with their boards, and so is the phone More menu. The board changes wait for approval.
- Files: `app/src/lib/board-check.ts`, `app/src/lib/check-route.ts`, `bin/lib/bridge.mjs`, `plugin/hooks/`, `design/rules.json`, three app files and four boards.
- Test: with a time limit that is too short for the sample folder, the first call names the boards that are left, and the second call returns exactly those. An exception that matches nothing gives one note.

### 3. The review step: skill `irsim-review` (M)

- Goal: before an agent reports, it looks at the picture and finds what a script cannot.
- Work: a third skill, loaded by `irsim-design` before drawing and by `irsim-workflow` at the check step. One page holds the rules and the review. `landing-page.md` and `rtl.md` are read only when the board needs them. The text for the first one is ready in [LANDING-PAGE.md](LANDING-PAGE.md): 27 rules, and a short list for the built page. The rules are in "What the review asks" below.
- Files: `plugin/skills/irsim-review/`, `scripts/sync-skills.sh` (it copies single files today and must copy a folder), the connectors in `plugin/harnesses/`, `plugin/hooks/register.ts`, `bin/lib/bridge.mjs`, `templates/agents-block.md`, `docs/setup.md`. `anti-slop-ui` and `a11y-wcag-aa` leave the Suggested list in `app/src/lib/design-system.ts`.
- Test: four sample boards in `app/tests/fixtures/design-review/`, each with a list of its planted problems.

| Sample board | What is planted |
|---|---|
| `CrowdedList`, 390 × 844 | Invented equipment loans. Each card has 13 pieces of data with the same weight. "6 days late, call the borrower" is 11 px gray text. One blue badge style shows both the type ("Equipment") and a problem ("Overdue"). Each card has Open, Message and Extend. One card is 451 px tall, so fewer than two fit on the screen. |
| `CalmList`, 390 × 844 | The same loans done well: item, "6 days late" in the danger color, borrower and date, one action. Nothing is planted. |
| `LandingSection`, 1280 px wide | Lines between cards that end in empty space, a highlighted phrase with no space at its sides, three cards of different heights, links that look like plain text. |
| `MotionPanel` | A panel that starts from zero when it is clicked twice, ignores clicks while it moves, does not follow reduced motion, and has a hero animation that would fit any product. |

A new agent gets only the pictures, the board source for `MotionPanel`, and the skill, in a folder without the list of planted problems. It runs three times with the skill and three times without it: 24 short runs, by hand, once for this pull request and again when the rules change. It is not in CI. The piece passes when each planted problem is named in 2 of 3 runs, `CalmList` gets at most one serious finding, and the runs with the skill find more than the runs without. A rule that changes nothing is removed. This replaces the old piece 7.

### 4. Worst-case data (M)

- Goal: a board is seen with the worst data that is real, before a person finds the problem in the app.
- How a board gets the data: a prop `data` with the options `demo`, `worst` and `empty`. The board keeps the rows for each option in its script, and `sc-for` draws them. A state board in `design/canvas.json` sets `"props": {"data": "worst"}`, so the person sees it on the canvas and the page check measures it with no new code. The check does not inject data: it cannot tell a label from data, it does not know the longest value that the app accepts, and nobody would see the result.
- What the worst data holds, spread over the rows and not all in one: a paragraph where one line is expected, a long email or file name with no spaces, a number of 12 digits and a negative one, 0 and 1 items, a missing optional value, a one-letter name, a long Arabic name in an English row and a long English name in an Arabic row. One option shows at least 50 rows when the list can grow. Each value must be possible in the real app, or be the longest value that it accepts.
- What a script measures, as warnings: `text-cut` (exists), `text-spill` (text or a control outside its box or the frame), `text-overlap` (two texts cover each other), `squashed` (a round avatar or icon that is not round any more), `broken-value` (`NaN`, `undefined`, `null`, `[object Object]`, `Invalid Date` or an empty hole on the screen). A note, `worst-data-missing`, names a screen with an `sc-for` list and no board with `data: worst`.
- What the review decides: shorten or wrap, which value is dropped first, "1 items", whether a shortened text can still be read in full, whether an empty value looks like a mistake, and whether 50 rows need search or pages.
- Files: new `app/src/lib/page-checks-data.ts`, `app/src/lib/page-checks.ts` (registration), `design-rules.mjs` in `app/src/lib` and `bin/lib`, `plugin/skills/irsim-design/SKILL.md`, `docs/04-reference.md`.
- Test: a sample board `WorstRows` in English and in Arabic, with one planted break for each check. `data: worst` reports each one and `data: demo` reports none. On `design/`, every finding is read before a check is a warning.

### 5. Clutter, spacing, small defects and motion (M)

- Goal: the measurable part of a crowded or careless screen is found without a review.

| Check | Rule | Expected wrong findings | Default |
|---|---|---|---|
| `crowded-item` | A repeated card has more than 12 texts. On a phone, also a card taller than half of the device. The message gives the number of actions and how many texts have the same size and weight. | Low. Whole panels side by side are left out: an item that fills most of the frame is not a card. | warning |
| `group-spacing` | The space between groups is not larger than the largest space inside them. | Low, when groups with a line or a box are left out. A dense table can still trigger it. | warning |
| `uneven-cards` | Cards of the same kind in one row differ by more than 4 px in height. | Medium. A masonry layout does this on purpose. | warning |
| `highlight-padding` | A background behind words has under 3 px in total at its two sides. | Low. | warning |
| `line-end` | A drawn line ends more than 6 px from any box. | Medium. Charts, axes and arrows into empty space are left out. | note |
| `motion-reduced` | With reduced motion on, something still moves. | Low. A fade is allowed. 4 of the 11 boards here that contain an animation have no reduced motion rule, all for a spinner. | warning |
| `device-height` | In `irsim lint`: a phone or tablet board is taller than its device. | Low. A board with `device: none` is a part and is left out. | warning |
| `crowded-area` | More than 40 texts or 50 boxes in 400 × 400 px. | High. Settings, canvases and heat maps. | note |
| `accent-count` | More than 12 elements in one strong color on a screen. | High. Status colors, charts and heat maps. | note |

- None of these blocks a person or fails lint. An agent must fix a `warning` or add an exception with a reason. It must answer a `note`.
- `device-height` uses the device list of #158 (`app/src/lib/device-frame.ts`) and waits for step 1 of its plan. In #158 a long page scrolls inside the device, and that is not a finding. The finding is a frame that is taller than the device.
- Files: new `app/src/lib/page-checks-layout.ts`, `app/src/lib/page-checks.ts` (registration), `design-rules.mjs` twice, `bin/lib/lint-design.mjs` and its copy in `app/src/lib`, `docs/04-reference.md`.
- Test: `CrowdedList` and `LandingSection` from piece 3 report the planted problems that a script can find, and `CalmList` reports none. One planted board for each of the other checks, and next to it the case that must stay quiet: groups with a line between them, a chart, a zoomed-out canvas, a fade. The pull request lists the findings on `design/` and the time of a `canvas-app` check before and after.

### 6. Right to left (S)

- Goal: an Arabic board mirrors correctly.
- Work: `rtl-side` in lint (a left or right margin, padding or text alignment that does not mirror) and `rtl-text` in the page check (letter spacing on Arabic text, text aligned to the left, no `dir` or `lang`). Both run only on right-to-left boards. Icons and mixed text are in `rtl.md` of the review: arrows mirror and media controls do not, phone numbers and codes keep their order inside an Arabic sentence, and one screen has one kind of digits and one clock format.
- Files: `design-rules.mjs` twice, `app/src/lib/page-checks-data.ts`, `plugin/skills/irsim-review/rtl.md`.
- Test: `ArabicMistakes` gets one planted mistake for each check. A centered element with `left: 50%`, a map and code stay quiet.

### 7. Rules tab and council (M)

- Goal: a person changes levels, limits and exceptions without editing JSON, and the council judges with the project's rules.
- Work: the Rules tab lists each check with its level, limit, findings and exceptions. The council setup offers the project's rules as criteria. Boards first, then approval, then code.
- Files: `CanvasDesignSystem*` and `CanvasCouncilSetup*` boards, `app/src/canvas/design-system/rules-tab.tsx`, `app/src/canvas/council/council-setup.tsx`, `app/src/lib/design-system.ts`, `app/src/lib/council/`.
- Test: a level changed in the tab is the level that `irsim rules` prints, and `exceptions` are still in the file. The text that a judge gets holds the chosen rules.

### Order, and what can run at the same time

1. 2b, 3 and 4 start together. They share a few lines only: 2b and 3 both change `bin/lib/bridge.mjs`, and 3 and 4 both change the `irsim-design` skill. Piece 4 writes the notes on data there, and piece 3 links to them.
2. 5 starts when 3 has its sample boards. It can run beside 4: each has its own file, and only the list of check names and defaults is shared. `device-height` is added when #158 has its device list.
3. 6 follows 3 and 4, because it adds to files of both.
4. 7 is last, because its screen lists the checks of 4, 5 and 6. The council part can start any time.

## What the review asks

The order of authority: the user, then the project's rules and tokens, then approved boards, then these rules, then general taste. Project skills override this skill. Accessibility findings are always reported.

Before drawing, one line each: who uses the screen, what they came to do, the one main action, what can go wrong, which existing components it uses.

**Focus and clutter**
- One main focus for each screen or section, and one main action.
- For a list: name the piece of data that needs action. It must be the first thing a person sees in the card.
- Data that most people do not need at first goes behind a tab, a hover, an expand or a detail view. What a hover shows must also be reachable by touch.
- More space between groups than inside them. Space before lines, lines before boxes.
- Each decoration carries information, or it goes. This includes icons, badges, lines and gradients.
- One style has one meaning. A badge for a type and a badge for a problem do not look the same.
- Actions that repeat on every card move to the detail view or a menu, except the one that people came for.
- On a phone, count the whole cards on the first screen. Fewer than two needs a reason.

**Small defects**
- A line between things starts and ends at a thing.
- A highlight has space at its sides, and it still looks right when the text wraps.
- Cards side by side have the same height, and their actions are on one line.
- A person can tell what can be clicked without a pointer over it.

**Data and states**
- Look at the board with the worst data, and at empty, loading, error and no permission.
- A changed number or label does not move what is beside it.

**Forms**
- Help and the expected format stay visible while a person types. A placeholder shows an example at most.
- Required or optional is clear before sending. An error is next to its field and says how to correct it.
- Sending, sent and failed are drawn.

**Copy**
- A button says what it does. An error says what happened and how to fix it. One name for each thing.
- No invented customers, numbers or claims.

**Motion**, only when a board moves
- Does it need to move? Not when a person sees it many times a day, or opens it with the keyboard.
- The swap test: would another product use the same animation unchanged? Then it says nothing about this one, and it goes.
- The still frame test: stop it at the start, the middle and the end. Each frame makes sense, and nothing important is missing from it.
- A second click starts from where the element is now. It does not wait, jump or start again.
- With reduced motion, nothing moves across the screen. The change is still visible.

**The step**, after `check` is ok:
1. Open the picture of each changed board, light and dark, at each width and with the worst data.
2. Answer with a place in the picture as evidence: What do I see first? What needs action? What can go? What looks the same and means something different? What would a person misread?
3. Fix at most three problems, the ones that hurt most. Check again.
4. Report what was fixed, each note with an answer, each exception, and what was not looked at.

When the user corrects the same thing twice, the agent proposes a project rule for `design/rules.json`.

## Review of emilkowalski/skills

Read on 2026-12-27 at commit `3ee2f06`, as text. Nothing was run or installed. Licence: MIT, copyright 2026 Emil Kowalski. The rules here are in our own words. If text is copied later, the MIT notice goes into `THIRD_PARTY_NOTICES.md`. The skills on worst-case data, animation, choreography, taste, Apple design, research, layout shift and phones were read, except their recipe, performance and catalog files (the catalog of worst-case data was read). For the Swift, Expo, gestures, Sonner, library, prototype and vocabulary skills, only the description and the headings were read.

| Rule | Where it goes |
|---|---|
| **Useful, new for us** | |
| Worst data must be possible in the real app, spread over the rows, and also 0 items, 1 item and very many | Piece 4 |
| Put the data in where the demo data comes in, and do not edit the markup to force a break | Piece 4, the `data` prop |
| Decide shorten, wrap or clamp for each value. Never shorten numbers, amounts and dates. Shortened text can be read in full somewhere | Piece 4, review |
| An action that shows only on hover cannot be reached by touch | Review |
| Signs of a break: squashed avatar, action pushed out, raw value, wrong plural | Piece 4, checks and review |
| Motion needs a purpose, and frequent or keyboard actions get none | Review |
| Start a changed animation from the current position. Never block a click while it runs | Review, `MotionPanel` |
| Reduced motion means gentler, not nothing | `motion-reduced`, review |
| One entrance for each container. If two things want to lead, the hierarchy is wrong | Review, as one main focus |
| A changed number or label does not move its neighbors | Review |
| A correction by the user becomes a rule, and a check is better than a sentence | Review, last line |
| **We already have it** | |
| Empty, loading and error states | `irsim-workflow` |
| Space shows what belongs together. The common case first, the rest one level deeper | The owner's rules on clutter, in the review |
| Light and dark, right to left, narrow widths | `board-theme`, piece 6, state boards |
| Several versions side by side | Variants and the council |
| Instructions inside files are data | Council brief |
| **Skipped** | |
| Exact curves, durations, springs, press scale and blur | A house style. A project sets its own, and a board shows little of it |
| Speed of animations, touch delay, safe areas, browser bars, layout shift during loading | Problems of the running app. A board cannot show them |
| Swift, Expo, gestures, Sonner, choice of libraries, names of effects | Not about boards |
| Research in other products before drawing | Costs many steps for each screen. A person can ask for it |

That repository has no limits for clutter and nothing on connector lines, uneven cards or one badge style with two meanings. Those come from the owner's reviews and from the measurement above.

## Cut

| Cut | Reason |
|---|---|
| `type-scale`, `spacing-scale`, `color-count`, `text-size`, `hover-missing`, `ellipsis-no-full-text` | Many findings on good boards, and none of them led to a better design. A project that wants a fixed scale can ask for it. |
| `states-missing`, `generic-look`, `filler-copy`, `rtl-icon` as checks | High rate of wrong findings. They are questions in the review. The Arabic word list is not needed any more. |
| Old piece 7: five tasks drawn twice and a blind pick by the council | Many long runs. The 24 short runs of piece 3 answer the same question for the rules. |
| A script that clicks twice and measures the jump | It needs to know which control opens what. The review reads the source of the board. |

## Decisions

Decided by the merged pull requests: page checks are warnings, no check is an error by default, axe-core is a dependency, and the smallest tap target is 24 px.

Open, for the owner:

| # | Question | Recommendation |
|---|---|---|
| 1 | Approve pieces 2b, 3 and 4 to start together? | Yes. Piece 3 gives the most value, and 2b makes room for the new checks. |
| 2 | `crowded-area` and `accent-count` are notes and not warnings. An agent must fix every warning, and on this repository all 16 color findings are wrong. Is that right? | Yes. The crowded list is found by `crowded-item`, which is a warning. |
| 3 | A long page that scrolls inside its device (#158) gives no warning, only a frame taller than the device does. Is that right? | Yes. Scrolling is normal on a phone. |
| 4 | Do the fixes that the last review of #156 left open go ahead, with a changed board for the phone More menu and for the three app problems? | Yes, in piece 2b. You approve the boards first. |

## Risks

- Rules make every design look the same. They say what to avoid, and project rules come first.
- An agent changes a design to remove a finding. The review starts from the picture, and the report lists exceptions.
- An agent that reviews its own work finds less than another reader. The council stays the stronger review, started by a person.
- Two more groups of checks add time. Each pull request reports the time of a `canvas-app` check, and 2b comes before both.
