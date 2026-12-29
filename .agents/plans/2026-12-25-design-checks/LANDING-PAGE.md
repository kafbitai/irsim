# Landing page checklist

Status: complete for piece 3. Rules 1 to 6 come from one landing page section that judges scored 4 of 10. Rules 7 to 27 come from a clean-up checklist that was written for a real site in Arabic and English.

This file becomes `landing-page.md` in the `irsim-review` skill, see [piece 3](PLAN.md#3-the-review-step-skill-irsim-review-m). It is read only for landing pages. Rules 1 to 4 and 24 to 27 are also in the general review, because an app screen can have the same defects.

"Site audit" means that the rule comes from looking at that site and has no outside source. All text is in our own words. Links and licences were checked on 2026-12-25.

Before an item goes in: no private project details, own words instead of copied text, and a link to its source.

## Rules

### Small defects and animation

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 1 | A line between things starts and ends at a thing | A line into empty space looks like a mistake and explains nothing | Follow each line to both ends | Script: `line-end`, a note | Owner's review |
| 2 | A highlighted phrase has space at its sides, also when it wraps | Letters that touch the edge look cut | Look at the first and last letter on each line | Script: `highlight-padding` | Owner's review |
| 3 | Cards side by side have the same height | Uneven edges look unfinished, and the actions do not line up | Compare the bottom edges and the action lines | Script: `uneven-cards` | Owner's review |
| 4 | What can be clicked looks like it | A visitor does not move the pointer over text to find links | Name each link and button from the picture, then compare with the source | Judgement | Owner's review |
| 5 | An animation passes the swap test | Motion that fits any product says nothing about this one | Put another product's name on it. If it still fits, it goes | Judgement | Owner's review |
| 6 | An animation passes the still frame test | Many visitors see one frame: a slow load, a picture in a post, reduced motion | Stop it at the start, the middle and the end | Judgement. Script for reduced motion: `motion-reduced` | Owner's review |

### First screen and layout

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 7 | The first screen has one filled button | Two strong buttons compete, and neither stands out | Count the filled buttons in the first screen. The same action may come back further down the page | Judgement | [NN/g, visual hierarchy](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/), link only |
| 8 | No small label above the headline or above every section heading | It repeats what the heading says, and generated pages have it everywhere | Cover the label. If nothing is lost, it goes. A date or a category that people need stays | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0 |
| 9 | A row of equal cards with an icon, a heading and a sentence is not a section | It is the default of generated pages and shows nothing of the product | Ask what each card shows that a list of links does not | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0; [prg.sh](https://prg.sh/ramblings/Why-Your-AI-Keeps-Building-the-Same-Purple-Gradient-Website), link only |
| 10 | A heading is closer to its own text than to the section above | Otherwise it seems to belong to the section before it | Compare the space above and below each heading | Judgement. `group-spacing` finds a part of it | [impeccable](https://impeccable.style/slop/), Apache-2.0 |
| 11 | A paragraph has 45 to 75 characters in a line | The eye loses the start of the next line | Count one full line at the widest size. The number is for Latin text | Judgement | [web.dev, typography](https://web.dev/learn/design/typography), CC BY 4.0 |

### Look

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 12 | Gradient text, colored glow, a light spot, a grid of lines and a color bar on one side of a card each need a reason | They decorate, and they are the first signs of a generated page | Name what each one tells the visitor. A look that the project chose on purpose is no finding | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0 |
| 13 | Cards have a border or a wide shadow, not both, and no card is inside a card | Two edges for one box, and boxes in boxes, hide what belongs together | Look at one row of cards. A picture of the product is not a card | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0 |

### Copy

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 14 | A competitor could not use the sentence unchanged | Words such as "seamless", "smart", "all in one place" or «حلول متكاملة» fit any company | Put a competitor's name in it. If it still fits, name the thing and the action instead | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0; site audit |
| 15 | Each section says something new | A promise that comes back in every section reads as filler | Read only the headings and first sentences, one after the other | Judgement | Site audit |
| 16 | No rhythm of "not X, but Y" or short pairs of sentences | It sounds clever and says less than the plain sentence. In Arabic: «ليس مجرد» | Once is fine. The repeated pattern is the problem | Judgement | [impeccable](https://impeccable.style/slop/), Apache-2.0 |
| 17 | Each number, customer, quote and claim has a source | A visitor cannot tell an invented one, and the owner answers for it | List them for the owner in the report. One without a source goes | Judgement | Site audit |
| 18 | The text fits what is on the page | "We have your message" is wrong under a form with no message field | Read the text of each state next to its screen | Judgement | Site audit |

### Motion and phone

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 19 | Sections do not all enter with the same fade | Movement on everything points at nothing | Count the sections that share one entrance. Animate the part that explains something | Judgement | [impeccable, craft floor](https://github.com/pbakaus/impeccable/blob/dfc1d23/skill/reference/craft-floor.md), Apache-2.0 |
| 20 | Motion that starts by itself, lasts over 5 seconds and runs beside other content can be paused | Some people cannot read next to it | Look for the control. A project that decides against it writes that down as its own rule | Judgement | [WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html), link only |
| 21 | The phone has every link, section and action that the wide page has | Navigation is the part that gets lost | Compare the two boards, first the header | Judgement | Site audit |
| 22 | A fixed bar or chat button covers no text and no action | The last screen and the form are where it happens | Look at both on the phone board | Judgement | Site audit |
| 23 | Each language has the same headings, links, actions and fields | One language is often finished later and stays shorter | Compare the boards of the languages side by side | Judgement | Site audit |

### Forms

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 24 | Help and the expected format stay visible while a person types | Text in a placeholder is gone after the first letter | Fill the field and look for the help. A placeholder may show an example, never the only label or the only help | Judgement | [web.dev, forms](https://web.dev/articles/payment-and-address-form-best-practices), CC BY 4.0 |
| 25 | A person knows which fields are required before sending | They find out through an error otherwise | If all are required, say it once. If not, mark the optional ones | Judgement | prg.sh, as above |
| 26 | An error is next to its field and says how to correct it | In a list at the top, a person has to search for the field | Draw the form with two wrong fields. A summary may come on top of that, not in place of it | Judgement | [NN/g, form errors](https://www.nngroup.com/articles/errors-forms-design-guidelines/), link only |
| 27 | Sending, sent and failed are drawn | These states are often missing, and the visitor sends twice or leaves | Look for the three boards. Sent and failed say what happens next | Judgement | Site audit |

## For the built page, not for a board

A board cannot show these. The agent checks them when it compares the running page with the board (step 6 of `irsim-workflow`). irsim does not measure them.

- The first large picture is there within 2.5 seconds and is not loaded lazily ([web.dev, LCP](https://web.dev/articles/optimize-lcp), CC BY 4.0).
- All text is there when no script runs and before any entrance animation.
- The page does not move sideways between 320 and 1440 px. Fix the cause and do not hide the overflow.
- A phone field has text of 16 px or more, or iPhone Safari zooms in ([Vercel, web interface guidelines](https://github.com/vercel-labs/web-interface-guidelines), MIT).
- Fields for a name, phone or email have the right `type`, `inputmode` and `autocomplete` (web.dev, forms, as above).
- After a failed send, the first wrong field has the focus.

## Conflicts with the rules in the plan

- A landing page may move more than an app screen, because a visitor sees it once. The frequency rule of the review still applies to its menu and its buttons.
- **Size of the main action.** The checklist asks for 44 px, and `tap-size` warns under 24 px. Recommendation: the check stays at 24 px, and on a landing page the main action is at least 44 px high on a phone.
- **Placeholders.** The checklist removes them. The plan allows an example, because the problem is lost help and not the example.
- **Dashes.** The checklist forbids every long dash. Its own source gives only a hint, from 8 dashes in a text. It is a house style, so it is not a rule here.

## Left out of the checklist

| Left out | Reason |
|---|---|
| The decisions, colors, font, sizes and radii of the site | They belong to one project. They go into its own `design/rules.json` |
| Contrast, focus, target size, cut-off text, control names, reduced motion, card heights, colors with a token | A check exists or is planned |
| A limit for the number of text sizes and radii, and a list of filler words as a script | The plan cut these: many findings on good boards |
| Hues 180 to 300 as "generic purple" | This range holds plain blue. A script would flag blue brands |
| No picture that grows on hover | The named source has removed this rule |
| Exact times and curves for hover | A house style. The plan skips these too |
| A button with one word is wrong | "Search", "Save" and "Cancel" are clear. The review asks if the button says what it does |
| Skipped heading levels, `transition: all` | Problems of the code, for a code review |
