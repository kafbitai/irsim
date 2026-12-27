# Design council on the canvas app

Three judges scored pictures of the running app, the worst problems that they agreed on were redrawn as boards, and the judges then compared old and new without being told which is which. No app code changed.

## How it was done

- Seats: Antigravity (`gemini-helium-medium`), Claude Sonnet and Claude Opus, each in a new session that could only read. No seat saw the answer of another.
- Criteria, scale and format come from `app/src/lib/council/`: Clarity, Layout and Trust, whole scores from 0 to 10, findings with severity, evidence, defect and fix.
- Pictures: 43 of the running app with an invented sample project of 34 boards, light and dark at 1440 px, and 390 px where the layout differs. The judges in the council screens of that sample were scripts, so those pictures hold no real verdicts.
- Each claim was checked against the code or the running app before it entered the list.
- In the comparison the letters A and B were mixed for each seat. The old Pages list is a picture of the app, and the other old pictures are the boards of today.
- In the comparison the first Antigravity run ended with an empty answer, because its plan mode refused a shell command. The one retry had the same brief, with one more sentence that said shell commands are not available. It gave a full answer.
- A second scoring round was not needed.
- The reviews are not stored in the council data of irsim. It accepts only the agents that irsim can start as judges, keeps one record for one board in the ignored folder `.irsim/council/`, and would need invented run data.

## Ranked list

| # | Problem | Seats | Result |
|---|---|---|---|
| 1 | Zoomed out, section boxes and labels cover boards and names of other sections. | 3 of 3 | Not redrawn: the grouping of frames is in other work. |
| 2 | The Threads panel has three send controls. The largest one does not send the text in the prompt box. A comment that has an answer still says Delivered. Titles are file names and selectors. | 3 of 3 | Redrawn and kept. |
| 3 | "Approve all and build" does not say how much it approves. It approves and sends every board of the page at once. | 3 of 3 | Redrawn and kept. |
| 4 | The list of changes shows sizes and coordinates such as `16 x 16 px`, and its numbers are not on the picture. | 3 of 3 | Redrawn and kept. |
| 5 | On a phone, Play lays out a 1440 px board in 390 px, so text overlaps. | 3 of 3 | Not redrawn: a change of behaviour. See the open questions. |
| 6 | The open minimap covers boards. | 3 of 3 | Not redrawn: a change of behaviour. See the open questions. |
| 7 | A card in the Pages list shows 6 boards of 21 and does not say that more exist. The agent session has no label. On a phone the prompt wraps to three lines. | 3 of 3 | Redrawn and kept. |
| 8 | Search shows 6 boards and does not say that more match. | Opus | Not redrawn: pull request 123 already lists it. |
| 9 | The sidebar and the change view give different numbers of changed boards, because they compare with different versions. | Opus | Open question. |
| 10 | On a phone, the council setup cuts the text of its fields. | 3 of 3 | Not redrawn: lower severity. |
| 11 | Smaller points: two search fields on the canvas, a phone drawer over the selected board, a Prototype dot with no name. | 1 or 2 of 3 | Not redrawn: lower severity. |

## Review scores

Overall score of each screen in the review, with Clarity, Layout and Trust in brackets.

| Screen | Antigravity | Sonnet | Opus |
|---|---|---|---|
| Pages list | 7 (7, 7, 7) | 7 (6, 7, 6) | 6 (6, 7, 6) |
| Canvas, zoomed out | 5 (6, 4, 5) | 5 (5, 4, 5) | 5 (5, 4, 5) |
| Canvas, working zoom | 6 (7, 5, 6) | 6 (6, 6, 6) | 6 (7, 6, 6) |
| Inspector | 6 (7, 6, 6) | 7 (7, 7, 6) | 6 (6, 6, 6) |
| Threads | 5 (5, 5, 6) | 6 (5, 6, 6) | 6 (6, 6, 6) |
| Council | 7 (7, 7, 7) | 7 (6, 7, 7) | 7 (7, 7, 7) |
| Changes | 7 (6, 8, 7) | 7 (6, 8, 6) | 6 (5, 7, 6) |
| Design system | 7 (7, 7, 7) | 6 (7, 6, 6) | 6 (7, 5, 7) |
| Play | 6 (7, 4, 7) | 6 (6, 5, 6) | 6 (6, 5, 6) |
| Search | 8 (8, 8, 8) | 8 (8, 7, 8) | 7 (7, 8, 6) |
| Empty, error and stopped | 7 (7, 8, 7) | 8 (8, 8, 8) | 8 (8, 8, 8) |

## Blind comparison

Overall score, old to new, from the blind comparison. All three seats picked the new version on all four screens.

| Screen | Antigravity | Sonnet | Opus | Picked the new version |
|---|---|---|---|---|
| Threads | 5 to 8 | 5 to 7 | 5 to 8 | 3 of 3 |
| Approve and build | 6 to 8 | 5 to 7 | 5 to 8 | 3 of 3 |
| Changes | 5 to 8 | 5 to 7 | 5 to 8 | 3 of 3 |
| Pages list | 5 to 8 | 5 to 8 | 5 to 8 | 3 of 3 |

These scores are lower for the old versions than the scores of the review, because a judge who sees two versions scores them against each other. Compare old with new inside this table only.

What the seats still found in the new versions:

- Threads: the picker shows no branch and no listening state, and "Send only this" looks like text instead of a button.
- Approve and build: the list shows only on hover, and it covers the tabs of the inspector.
- Changes: "Something small changed here" does not say what changed, and a number can crowd a small element.
- Pages list: the picker does not show the number of sessions any more, and "+16 more" can stand alone on a line.

## Dropped claims

- "The prompt box covers a comment in Threads": the box is docked, and the list scrolls above it.
- "Dark previews stand in white boxes" and "text is aligned to the right" on the Design system page: the components of the sample caused both.
- "One board cannot be approved alone": the inspector has Approve and build for a New or Changed board.
- "The prompt box looks active when irsim is stopped": typed text stays on purpose, and Send is off.

## Open questions

1. Should "Approve all and build" send only the New and Changed boards? Today it sends every board of the page. In a narrow window the button says "Approve all (N)", the More menu on a phone shows a number too, and both numbers count only the New and Changed boards. So a page with 21 boards and 1 change says 1 and sends 21. Recommendation: send only the New and Changed boards, and keep a separate menu entry for the whole page. If the behaviour stays, correct both numbers.
2. Should that button ask before it sends? Recommendation: no dialog, but show the list on hover and on keyboard focus, and offer Undo until the agent takes the boards.
3. How should Play show a wide board on a phone? Recommendation: open it at its own size, scaled to fit, and keep the narrow layout as a choice.
4. Should the minimap leave the boards free? Recommendation: make it smaller or fade it while the person does not move the canvas.
5. Which version should "Changed" compare with? The sidebar uses the approved or first seen version, and the change view uses `main`. Recommendation: one definition, or name the version in both places.
6. The words `Button`, `Label` and `Notice` in the list of changes need the kind of the element. The heat map data holds only a name and a description today. Recommendation: add the kind when the redraw is built.
