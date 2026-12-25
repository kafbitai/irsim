# Design checks and design rules

Status: plan. Nothing is built. The owner approves it, or parts of it, before any product code.

Related: issue #12 (visual identity checker and brand rules).

## Goal

An agent that draws a board in irsim ends with a design that a senior product designer would accept. Two things push it there:

1. Checks that irsim runs, for what a script can measure.
2. Written rules and a review step, for what needs judgement.

A project can change or turn off every check and every rule, because a project has its own design system.

## Summary

- irsim already has the places this needs: `irsim lint`, `design_canvas check`, the Rules tab, two skills and the council. This plan extends them and adds no second system.
- The first piece gives agents the project's design rules in text and lets a project set the level of each check. Today an agent is told to read `design/rules.json`, and a new project does not have that file.
- The second piece measures contrast, names of controls, tap size and focus in the browser that `check` already opens.
- Every check is measured on real boards before it is on by default. A wrong warning makes a design worse, because the agent changes something that was right.

## What irsim has today

| Part | What it does | Gap |
|---|---|---|
| `irsim lint` (`bin/lib/lint-design.mjs`) | Reads files. Checks the format, sections, overlaps and dead links. | Only two of its rules are about design: `board-raw-value` and `board-theme` (`design-rules.mjs`). |
| `design_canvas check` (`app/src/lib/board-check.ts`) | Renders a board in a browser. Reports errors, content cut off by the frame, an empty board, and a screenshot path. | It measures nothing inside the page. It renders one theme only. |
| `irsim doctor` | Checks the project setup. | Not about design, and it stays that way. |
| Rules tab and `design/rules.json` | Five starter rules, each on or off. Two are checked, three are text for agents. | See the three problems below. |
| Skills tab | Four short skills to install, two of them on this subject: `anti-slop-ui` and `a11y-wcag-aa`. | A person has to find and install them. |
| `irsim-design` skill | The file formats. | Nothing about good design. |
| `irsim-workflow` skill | Board first, check, stop, wait for approval, then code. | It says "look at the screenshot" and not what to look for. |
| Council | Other agents judge pictures of a board on 3 to 5 criteria. A person starts it. | It does not know the project's rules. |

Three problems to fix first:

1. **The rules do not reach the agent.** The skill says "check `design/rules.json`". The file exists only after a person changes something in the Rules tab. Until then the starter rules live in the app code (`DEFAULT_DESIGN_RULES` in `app/src/lib/design-system.ts`) and no agent sees them. This repository has no such file either.
2. **The level of a rule changes nothing.** A person can choose Required, Recommended or Suggestion, and `lint` still reports every finding as a warning.
3. **A new check would be off without a word.** When `design/rules.json` exists, `activeChecks` runs only the checks listed in it. A check added later is missing from the file, and missing means off.

One rule of the current tool matters for everything below: `check` says `ok` only with no errors and no warnings, and the skill tells the agent to fix every warning. So a wrong warning is not noise that a person skips. The agent acts on it.

## What I measured

A throwaway script, not in this repository, rendered the 464 boards of `design/` at their own size in their default theme and ran candidate checks. It used axe-core 4.14.1 and some code of its own.

| Candidate check | Result | What it means |
|---|---|---|
| Text contrast | 255 findings on 92 boards, from 34 places in the source | Findings must be grouped by the source line. Board state files repeat one problem many times. |
| Contrast, by cause | 249 of 255 are text dimmed with `opacity` | About half are controls that look disabled and are not marked disabled. The fix is `disabled`, not a new color, so it is its own problem. Most of the rest are views that fade a whole board or a resolved thread on purpose. |
| Contrast, not dimmed | 6 findings, 3 problems, all real | Blue Play label at 4.48:1. A sample dialog that stays white in dark, with 2.41:1 and 2.21:1 text. |
| Contrast axe could not decide | 2,111 texts on 165 boards | Say "not measured", never "passed". |
| Target under 24 px, simple size test | 132 boards | Too many. The WCAG rule allows a small target with space around it. |
| Target under 24 px, with the WCAG spacing exception (axe) | 4 boards, 1 place, and wrong | A 40 px button lies partly under an open drawer. Leave out targets that another layer covers. Then this project has no finding. |
| Target under 44 px on phone-size boards | 48 of 59 | Not a default. A project turns it on. |
| Focus shows nothing | 2 boards, 1 cause, real | Color swatches set `outline: none` in their style, which removes the focus ring. |
| No `:hover` rule in a board with controls | 390 of 435 | Not usable for each board. |
| Text cut off without an ellipsis | 0 | Quiet on a clean project. |
| Spacing not on a 4 px grid | 43% of all values | A fixed 4 px grid is wrong for this project. The scale has to come from the project. |
| More than 7 text sizes on a board | 34 boards | A hint, not a warning. |
| A control in the browser's default font | 24 controls, not read by hand | Cheap to find. Needs a look before it is on. |
| Filler words, 11 English phrases | 0 | Quiet on this project. Not a test of a landing page. |

Time for each board: 14 ms for the own code, 246 ms for axe (medians). The slowest were 73 ms and 807 ms.

Limits: this is one project, English, with a mature design. It tells little about finding problems in a weak design, and nothing about Arabic. Piece 2 therefore adds a second sample project with planted mistakes, in English and in Arabic.

## Sources

I read the text of the repositories below on 2026-12-25, at the commit shown. I treated them as material to judge. I ran none of their code, except axe-core for the measurement.

| Source | Licence | What is good | What I leave out |
|---|---|---|---|
| [jakubkrehel/skills](https://github.com/jakubkrehel/skills) `2c72762` (`better-ui`, `better-writing`, `better-layout`, `better-interface`) | MIT | Evidence before taste. A project's own style is not a finding. A short list of defects that are always serious. Prefer deleting to adding. | Exact values such as a 0.1 image outline. That is a house style. |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) `82d613b` (`emil-design-eng`) | MIT | How often an action is used decides if it may animate. Short, interruptible motion. | Mostly about motion in code. A board shows little of it. |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) `dfc1d23`, [rule list](https://impeccable.style/slop) | Apache-2.0 | 63 rules without a model. Notes that do not fail the run. Exceptions with a report of unused ones. A purple brand color switches the purple rule off. | The tool itself: a separate binary, and rules for marketing pages that count Inter as a mistake. |
| [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) `434b7f9` | MIT | A full list for focus, forms and long content. 24 px targets, 44 px on a phone. | Title Case and "&" for "and". That is Vercel's voice. |
| [Teaching agents product design at Vercel](https://vercel.com/blog/teaching-agents-product-design-at-vercel) | Copyright Vercel, link only | The same split as this plan: linters for clear rules, a skill for judgement, a loop that adds rules from reviews. An order of authority. A list of what has no standard yet. | |
| [anthropics/skills `frontend-design`](https://github.com/anthropics/skills/tree/main/skills/frontend-design) `719bc4d` | Apache-2.0, in the skill's folder | Names the current generic looks. Compare the plan with what you would draw for any similar page. | "Take aesthetic risk" is wrong for a settings screen. |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) `bada7b7` | MIT | Plain copy rules. Never invent claims. | A stop hook, and style generators that would work against a project's design system. |
| [dequelabs/axe-core](https://github.com/dequelabs/axe-core) 4.14.1 | MPL-2.0 | Tested contrast, name, label and target rules. Says when it cannot decide. | Rules about whole documents, which do not fit a board. |
| WCAG 2.2: [contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) | [W3C document licence](https://www.w3.org/copyright/document-license-2023/), link only | The numbers, and the exceptions that prevent wrong findings. | |
| [Firefox RTL guidelines](https://firefox-source-docs.mozilla.org/code-quality/coding-style/rtl_guidelines.html) | Link only | What mirrors and what does not. | |
| [Nielsen's 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) | Copyright NN/g, link only | Status, error prevention, plain errors. | |

Listed in issue #12: the [GLiDE article](https://fastino.ai/blog/glide-multimodal-decisions-fine-tuning) describes a small model that answers yes or no questions on a screenshot against brand rules. It is an option after piece 7, not a base for this plan. The post there also names uizze and ThinkUI. I did not read those two, nor [ui-skills](https://github.com/ibelick/ui-skills), [ui-craft](https://github.com/educlopez/ui-craft), [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) and [hallmark](https://github.com/Nutlope/hallmark) beyond their descriptions, licences or file lists.

**Reuse.** irsim writes its rules in its own words and names the sources in `THIRD_PARTY_NOTICES.md`. If a later piece copies text, MIT and Apache-2.0 text can go into this AGPL-3.0 project with its notice. axe-core would ship as an unchanged file under MPL-2.0 with its notice. Pages marked "link only" are never copied.

## Part 1: automatic checks

### Levels

| Level | In the Rules tab | `check` says ok | `irsim lint` exit code |
|---|---|---|---|
| `error` | Required | no | 1 |
| `warning` | Recommended | no | 0 |
| `note` (new) | Suggestion | yes | 0 |
| `off` | off | | |

A note reaches the agent as a question, for example "7 text sizes. Is each one needed?" The agent answers it in its report or fixes the board. It does not have to change anything.

No new check is an `error` by default. An error would fail the lint of existing projects after an update, and on Claude Code it also sends the agent back to work when it stops. A project raises a check to `error` itself.

### The checks

"Rendered" runs in the browser of `design_canvas check`. "Source" runs in `irsim lint`.

| Check | How it is detected | Expected wrong findings | Default |
|---|---|---|---|
| `text-contrast` | Rendered, axe `color-contrast`, light and dark. 4.5:1, or 3:1 for large text. | Low for solid colors. Text on a picture or gradient is not decided, and is counted as "not measured". | warning |
| `disabled-not-marked` | Rendered. A control or its content has `opacity` under 1, low contrast, and no `disabled` or `aria-disabled`. | Low. Whole areas that are dimmed on purpose, such as a resolved thread, are not controls and give a note. | warning |
| `control-name` | Rendered, axe `button-name`, `link-name`, `label`, `select-name`, `image-alt`. | Low. | warning |
| `tap-size` | Rendered, axe `target-size`: under 24 px with too little space around it. Option `min: 44` for phone and tablet boards. | Low at 24 px, once targets under an open drawer or dialog are left out. High at 44 px on dense tools. | warning at 24, 44 off |
| `focus-visible` | Rendered. Focus each control with the keyboard flag and compare outline, shadow, border and background before and after. | Low. A ring drawn on a parent element is missed, so the parent is compared too. | warning |
| `text-cut` | Rendered. Text is larger than a box that hides overflow, with no ellipsis or line clamp. | Low. Carousels and hidden text for screen readers are skipped. | warning |
| `text-overlap` | Rendered. Two texts cover each other, or a solid element covers a text. | Medium. Badges and stacked avatars overlap on purpose. | note |
| `ellipsis-no-full-text` | Rendered. Text really is shortened and has no `title`, label or link to the full text. | High. 148 boards here shorten text, often on purpose. | off |
| `text-size` | Rendered. Text under 11 px. | Medium. 149 boards here have text under 11 px. | note |
| `type-scale` | Both. With size tokens: a size that is not a token. Without: more than 7 sizes in one source board, or two sizes 1 px apart. | Medium. | note |
| `spacing-scale` | Source. Learns the scale from the folder: the values that make up 95% of all uses, or the spacing tokens. Reports a value outside it. | Medium. Never compares with a fixed grid. | note |
| `color-count` | Source. A color with no token, and more than 3 strong hues outside the status colors. `board-raw-value` stays as it is. | Medium. Charts, logos and avatars need more hues, so SVG, images and chart boards are skipped. | note |
| `font-count` | Rendered. More than 2 font families, not counting monospace. A control in the browser's default font. | Low. | warning |
| `states-missing` | Source. A screen with a list, table, form or search has no board in its section that shows empty, loading or error. It reads names, titles and prop options. | High. Names differ between projects, and some screens load nothing. | note |
| `hover-missing` | Source. Once for the project, not for each board: no `:hover` in the shared styles or in any component board. | Low in this form. | note |
| `rtl-side` | Source, only when the project has right-to-left boards. `margin-left`, `padding-right`, `left`, `text-align: left` and similar, where `inline-start` or `inline-end` would mirror. | Medium. `left: 50%` for centering, maps, charts and code are skipped. | warning |
| `rtl-text` | Rendered, only on right-to-left boards. Letter spacing on Arabic text, which breaks the joined letters. Text aligned to the left. Missing `dir` or `lang`. | Low. | warning |
| `rtl-icon` | Rendered, only on right-to-left boards. An arrow or chevron with the same shape as on the left-to-right board. | High. Play, check and clock icons must not mirror. | note |
| `generic-look` | Both. Gradient text, colored glow, a color bar on one side of a rounded card, a small label above every heading, three equal cards with an icon tile, cards in cards, emoji as icons. | High by nature: each can be a real choice. Off for a pattern that the project's tokens or rules name. | note |
| `filler-copy` | Rendered text, by language. English first: "seamless", "supercharge", "Oops", "successfully", "Are you sure", "Click here", lorem ipsum. Arabic needs its own list from a native speaker. | Medium. Quoted text and sample content can hold these words. | note |

Not checked by a script, on purpose: hierarchy, grouping, whether a screen needs a control at all, whether copy is true. Those are in Part 2.

### How findings are reported

- **Grouped by source.** The runtime already marks each element with its board and line (`data-irsim-at`). One problem in `CanvasComposer:34` is one finding, with "seen on 69 boards", not 69 findings.
- **What to fix, with the measured value.** "`CanvasFrame:48` text Play is 4.48:1 on `#efefed`, needs 4.5:1."
- **Two themes.** A board with a theme option is measured in both.
- **Not measured is said.** "12 texts on a picture were not measured."
- **Your boards first.** Findings in boards that this branch did not change are counted in one line, so an old project does not start with a wall of text.

### When a check may be on by default

A check becomes a default `warning` only when both hold:

1. On this repository and on the sample project, a person or agent read every finding, or 30 of them when there are more. At most 1 in 10 is wrong.
2. It finds the planted mistake in the sample project.

Otherwise it ships as `note` or `off`. The pull request of each check lists the counts, as #103 did.

## Part 2: written rules and a review step

### Where they live

A third skill, `irsim-review`, next to `irsim-design` (file formats) and `irsim-workflow` (order of work). Both load it: `irsim-design` before a board is drawn, `irsim-workflow` at the check step.

- `SKILL.md`: about one page. The order of authority, the questions before drawing, the rules, the review step.
- `states.md`, `copy.md`, `rtl.md`, `landing-page.md`: read only when the board needs them.

It ships to every agent connector the way the two skills do today. `scripts/sync-skills.sh` copies one file for each skill and must learn to copy a folder.

### Who wins when two rules disagree

1. What the user said.
2. The project's rules and tokens.
3. Boards the user approved.
4. irsim's rules.
5. General taste.

Accessibility findings are reported even when a project rule causes them. The person decides.

### Before drawing

The agent answers in one line each, in its plan: who uses the screen, what they came to do, the one main action, what can go wrong, which existing components it uses. An answer it does not know is a question to the user, not a guess.

### The rules, first draft

**Hierarchy**
- One main action on a screen. If two buttons look equally strong, one is wrong.
- The thing the person came for is the largest or first thing they see.
- Group with space before lines, and with lines before boxes. No card inside a card.
- Remove before you add. A label that repeats the heading goes.

**Consistency**
- Use the component that exists. A new one needs a reason in the report.
- The same action has the same name, icon and place on every screen.
- Two sizes, radii or grays that are almost equal are one mistake.

**States**
- Draw the states a person can reach: empty, loading, error, no result, no permission, long content, disabled.
- An empty state says what belongs here and offers the next step.
- An error says what happened and how to fix it, next to where it happened.
- Prefer undo to a question. When a question is needed, name the object and what is lost.

**Copy**
- A button says what it does: "Save changes", not "Submit".
- Cut every sentence that a person can lose without losing information.
- Real words and plausible data. Never invent a customer, a number or a claim.
- One name for each thing, and one capital letter style.

**Generic look**
- Compare with the screen you would draw for any similar product. What is the same without a reason goes.
- Decoration needs a job. Gradients, glow, badges and icon tiles have none by default.
- In a tool, familiar beats original. In a landing page, one strong idea beats five effects.

**Right to left**
- Mirror the layout, back and next arrows. Do not mirror play, clocks, check marks, logos, code or phone numbers.
- Arabic text gets no letter spacing, and more line height than Latin text of the same size.
- Check mixed text: an English name or a number inside an Arabic sentence.

### The review step

After `check` is ok and before the agent reports:

1. Open the screenshot of each changed board, light and dark, at each width it has.
2. Answer six questions from the picture, each with a place as evidence: What do I see first? What is the main action? What can be removed? What differs from the other screens? What happens when it is empty, slow or broken? What would a person misread?
3. Fix at most three problems, the ones that hurt the person most. Check again.
4. Report what was fixed, each open note with a reason, and what was not looked at.

The agent reviews its own work, so this step finds less than another reader would. The council stays the stronger review. It is started by a person because it runs several agents. Piece 6 gives its judges the project's rules.

## Part 3: how a project overrides or turns off anything

One file, `design/rules.json`, that the Rules tab already writes. It gets two new lists:

```json
{
  "version": 1,
  "rules": [
    { "id": "sentence-case", "title": "Sentence case", "category": "Visual identity", "severity": "error", "enforcement": "agent-only", "enabled": true, "description": "Only the first word of a heading or a button has a capital letter." }
  ],
  "checks": {
    "tap-size": { "level": "error", "min": 44 },
    "spacing-scale": { "values": [4, 6, 8, 10, 12, 14, 16, 20, 24, 32] },
    "generic-look": "off"
  },
  "exceptions": [
    { "check": "tap-size", "board": "MapScreen", "match": "Map pin", "reason": "The map fixes the place of a pin." }
  ]
}
```

- **Missing means default.** A check that the file does not name uses irsim's default level. So a new check is announced and not lost. A rule that a person turned off or deleted stays off, as today.
- **An exception** names the check, the board and the text or selector. It needs a reason. It lives here and not in the board, because a change to a board makes its approval old. `lint` reports an exception that matches nothing any more.
- **Rules in text** are the same list as today. A project adds its own, turns irsim's off, or replaces one by using its `id`.
- **A project skill wins.** When a project has its own design skill in `.agents/skills`, the agent reads it after `irsim-review`, and it overrides.
- The Rules tab must keep `checks` and `exceptions` when it saves. Today `writeDesignRules` writes only `version` and `rules`. An older irsim would still drop the two lists, and git shows that in the diff.

**How it reaches the agent.** A new action, `design_canvas {action: "rules"}`, and `irsim rules` in a shell, print the rules and levels that are active now, with the defaults filled in. The skills call it instead of naming a file. `check` ends with one line: "Rules: 14 checks on, 2 off, 1 exception."

## Landing page checklist

A separate worker writes a clean-up checklist for landing pages, with sources. It goes into [LANDING-PAGE.md](LANDING-PAGE.md), which has the form ready. When it arrives, each item is sorted once:

- a script can measure it: a row in the table of Part 1,
- it needs judgement: `landing-page.md` in the `irsim-review` skill,
- it conflicts with a rule here: an open decision.

It applies only to landing pages. Its rules must not reach an app screen.

## Pieces, in delivery order

Each piece is its own pull request and is useful without the next one. A piece that changes a screen changes its boards first and waits for approval.

1. **Rules that reach the agent, and levels that work.** `design_canvas rules` and `irsim rules`. `checks` and `exceptions` in `design/rules.json`, the `note` level, and grouping by source. The two existing design checks use all of it. No new check and no new screen.
2. **Checks that measure the page, first group.** `text-contrast`, `disabled-not-marked`, `control-name`, `tap-size`, `focus-visible`, `text-cut`, `font-count`, in light and dark. The sample project with planted mistakes, English and Arabic. Fix or except what they find in this repository.
3. **The `irsim-review` skill.** The rules and the review step of Part 2, in all connectors. The landing page part when the checklist is there.
4. **Right to left.** `rtl-side`, `rtl-text`, `rtl-icon`, and `rtl.md`.
5. **Scale, states and generic look.** `type-scale`, `spacing-scale`, `color-count`, `states-missing`, `hover-missing`, `generic-look`, `filler-copy`, `text-size`, `text-overlap`, all as notes.
6. **The screens.** The Rules tab shows every check with its level, its findings and its exceptions. The council setup offers the project's rules as criteria. Boards first.
7. **Proof that it helps.** Five fixed tasks, each drawn with and without the rules by the same agent, then a blind pick by the council's judges. Rules that change nothing are removed.

Piece 3 can swap places with piece 2. They do not depend on each other.

## Open decisions

| # | Question | Recommendation |
|---|---|---|
| 1 | Do new checks block the agent, or only advise? | Reliable ones are warnings, which the agent must fix. The rest are notes, which it must answer. Nothing is an error until a project says so, and nothing ever blocks your Approve button. |
| 2 | Add axe-core for contrast, names and tap size? It is one more dependency: 650 KB, about a quarter of a second for each board, licence MPL-2.0. | Yes. Spacing and stacked colors are hard to get right. My simple size test marked 132 boards, axe marked 4. |
| 3 | Is the smallest tap target 24 px or 44 px? | 24 px everywhere, the WCAG AA rule. 44 px on phone boards is one line in the project file. |
| 4 | Is the written part a third skill, or more text in the two that exist? | A third skill, `irsim-review`. The format skill is long, and an agent that only fixes `canvas.json` does not need design rules. |
| 5 | May an agent add an exception by itself? | Yes, with a reason, and it must list each one in its report. You see it in the diff. The other choice is that only a person adds them, which stops the agent more often. |
| 6 | Does the agent review its own work, or does another agent do it each time? | Its own, each time. The council on request, because it costs several agent runs. |
| 7 | What happens to the installable skills `anti-slop-ui` and `a11y-wcag-aa`? | Remove them from the Suggested list when piece 3 ships, because `irsim-review` covers them. Installed copies stay. |
| 8 | Do we run piece 7, the comparison with and without rules? It uses many agent runs. | Yes, once after piece 3 and again after piece 5. Without it nobody knows if the rules help. |
| 9 | Who writes the Arabic word list and checks the Arabic rules? | You, or a native speaker you name. Until then `filler-copy` runs on English text only. |

## Risks

- **Rules make every design look the same.** The rules say what to avoid and not what to draw. Project rules win.
- **The agent learns to please the check.** It can hide a control to remove a finding. The review step asks from the picture, and the report lists exceptions.
- **Too much text for the agent.** `irsim-review` stays at one page, the rest loads on demand. Findings are grouped and old boards are one line.
- **A page check gets slower.** On a page of 353 boards, axe adds about 30 seconds for each theme, with three boards at a time. Large pages already time out. Piece 2 therefore measures each source board once in both themes, and a state board only in its own theme.
