# Landing page checklist

Status: started with the findings on one landing page section that judges scored 4 of 10. The longer checklist is still to come.

This file becomes `landing-page.md` in the `irsim-review` skill, see [piece 3](PLAN.md#3-the-review-step-skill-irsim-review-m). It is read only for landing pages. Rules 1 to 4 are also in the general review, because an app screen can have the same defects.

Before an item goes in: no private project details, own words instead of copied text, and a link to its source.

| # | Rule | Why | How to see it | Script or judgement | Source |
|---|---|---|---|---|---|
| 1 | A line between things starts and ends at a thing | A line into empty space looks like a mistake and explains nothing | Follow each line to both ends | Script: `line-end`, a note | Owner's review |
| 2 | A highlighted phrase has space at its sides, also when it wraps | Letters that touch the edge look cut | Look at the first and last letter on each line | Script: `highlight-padding` | Owner's review |
| 3 | Cards side by side have the same height | Uneven edges look unfinished, and the actions do not line up | Compare the bottom edges and the action lines | Script: `uneven-cards` | Owner's review |
| 4 | What can be clicked looks like it | A visitor does not move the pointer over text to find links | Name each link and button from the picture, then compare with the source | Judgement | Owner's review |
| 5 | An animation passes the swap test | Motion that fits any product says nothing about this one | Put another product's name on it. If it still fits, it goes | Judgement | Owner's review |
| 6 | An animation passes the still frame test | Many visitors see one frame: a slow load, a picture in a post, reduced motion | Stop it at the start, the middle and the end | Judgement. Script for reduced motion: `motion-reduced` | Owner's review |

## Conflicts with the rules in the plan

- A landing page may move more than an app screen, because a visitor sees it once. The frequency rule of the review still applies to its menu and its buttons.
