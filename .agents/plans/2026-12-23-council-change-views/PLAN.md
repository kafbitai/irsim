# Council, climb and change views

## Goal

- A. A council of coding agents scores a board, or improves it in rounds. The user picks the agent of each seat, sees its state on a round table, and opens its scores, findings and decision with one click.
- B. A changed board can be compared with its old version in the same place: before/after, fade, and a heat map of what changed. B works without A.
- This plan and its boards hold no app code. The boards are on the page `council`. Each one needs an approval before its slice starts.

## Decisions for the owner

Decided on 2026-12-24: 1a, 2a, 3a, 4a and 5a. The change view boards and the council boards are approved.
The owner also asked for three sources for the change views: the start of the branch (the default), the last approved version, and two boards the user picks, in particular two variants.

1. **Who runs a judge?**
   - a. irsim starts the installed command line agent once per judge run. **Recommended.** Each verdict is independent and the user can pick model and effort, but irsim becomes a program that starts agents and uses the user's plans.
   - b. The open agent sessions judge. No new process, but a session may have designed the board itself, can edit files, and there is one seat per open session.
   - c. One agent session runs the skill, and irsim only draws its files. It is the least work, but irsim cannot stop a seat or control what it may do, and the user must install two more skills.
2. **Does a climb change the board or a copy?**
   - a. A copy, as variants do today. **Recommended, and drawn.** The board changes only when the user presses "Use round 3", but a climb cannot improve an imported board such as the sidebar.
   - b. The board itself. Imported boards can change too, but other screens change with them, and a revert can meet edits a person made in the meantime.
3. **Which logos do the seats show?**
   - a. Letters for Claude Code and Codex, and the published logos for OpenCode, Pi and Command Code, until permission arrives. **Recommended, and drawn.** Two popular agents have no logo at first.
   - b. The marks the app has today for all seats. Every seat has a mark, but Anthropic and OpenAI do not allow that use without permission.
   - c. Names only. It has no trademark risk, and the table is less playful.
4. **What does a board compare with by default?**
   - a. The commit where the branch left `main`. **Recommended, and drawn.** It works at once for every project in git and matches a pull request, but on `main` itself it must fall back to the last commit.
   - b. The version the user last approved. It answers "what changed since I said yes", but works only for approvals made after slice B4, because irsim stores no old content today.
5. **Do we build the split slider from the image too?**
   - a. No. **Recommended.** Three views cover the need, and fade and split answer the same question.
   - b. Yes, as a fourth view. It is one small slice after B1, and the view switch gets longer, which is tight on a phone.

## What the skill does

Source: [amElnagdy/design-hillclimb](https://github.com/amElnagdy/design-hillclimb), read at commit `b339976`. It was cloned and read, not installed or run.

- **Roles.** The coding agent the user talks to is the builder: it takes the screenshots, makes the fixes, and never scores. Each judge is another model, best from three makers. All judges have the same role and the same brief. They see only images and the brief, never code, other votes or which version is newer.
- **Council review.** Agree 3 to 5 criteria, capture, and each judge scores once. Each judge returns a sentence, whole scores from 0 to 10 for each criterion and overall, findings (criterion, severity, evidence, defect, fix) and up to three strengths. Nothing is edited.
- **Full climb.**
  1. Fix measurable defects, then score the same baseline twice. The largest movement is the noise, at least 1.
  2. The builder makes reversible fixes, one commit each, and captures again.
  3. Each judge scores the new version. Then each judge gets the last kept and the new version as A and B in random order, and picks A, B or same.
  4. Keep the round when more than half of the full council picks the new version **and** no score of any judge falls by more than the noise.
  5. Otherwise revert. When some fixes clearly survive, judge those once more. Never patch a lost change.
- **Stop.** Every judge gives 9 or more overall with no high finding, or the budget is spent (4 rounds by default). It pauses after 2 rounds in a row that keep nothing. A missing verdict leaves the round open, it is not a loss.
- **Files.** `.hillclimb/config.md`, `.hillclimb/rounds.md`, and a council folder with `brief.md`, `compare-brief.md`, `council.json`, and per round `inputs.json` (hashes of the images), `mapping.json` (which of A and B is new), `work/`, `results/`, `verdicts/<judge>.json` and `summary.json`.
- **Needs.** Node 18, git, a browser for captures, judges that read images, and [delegate-skills](https://github.com/amElnagdy/delegate-skills) to call them. With `--manual` the user carries the folders and replies by hand.
- **Cost.** It counts calls, not tokens. Three judges cost 3 calls for a review. A climb costs 6 for the baseline and 6 per round, plus retries and survivor checks: 30 for 4 rounds. It gives no token number.
- **License.** MIT, 2026 Ahmed Mohammed. irsim can reuse the text and the code when it keeps the copyright and license notice. This plan reuses the rules and will adapt the two brief templates, so slice A2 adds the notice in `THIRD_PARTY_NOTICES.md`.

What irsim does differently:

- irsim renders the images itself, so no capture script is needed.
- It keeps old versions as files, so it needs no commits.
- The first version reverts a whole round. The extra run for surviving fixes comes later, if it is missed.
- irsim has no agent that can join similar findings, so it lists each finding with its judge, most severe first.

## B. Change views

### What `main` gives

`compareDesigns(before, after)` from #121 takes two versions of the design folder as maps of path to content. No screen calls it yet.

| Need | From #121 | Missing |
|---|---|---|
| List of changed, new, removed and renamed boards | Yes | A route and a screen |
| Why a board changed (own file, import, shared file, props, size) | Yes, as `changes` | The text on screen |
| No version to compare with | Yes, `no-baseline` | The screen |
| The old files | No, the caller must bring them | Read `git show <commit>:<path>`, or stored approvals |
| Before/after and fade | No | Render the old version |
| Heat map | No, it compares source text | Pixel differences |
| Name of what changed ("Invite people button") | No | Element differences |

`.irsim/baseline.json` and the approvals store only hashes, so they can say that a board changed but not show how.
Thumbnails cannot be the old version: they are 480 px wide, exist only for boards that were shown, and are pruned after 14 days.

### How each view works

- **Old version.** A route serves one old version of the folder: `/b/at/<commit>/<Board>`, or `/b/at/approval-<Board>-<hash>/<Board>` for an approved version. Its imports and shared files must come from the same commit. The commit must be resolved by git to a full id, and paths must stay in the design folder.
- **Before/after and fade.** Two live frames in the same place. The top frame gets an opacity. Blink switches every 0.8 seconds, runs only after a press, and stays far below three flashes per second. Only two frames are alive, for the open board.
- **Heat map.** The server renders both versions at the same size, theme and scale with the browser it already uses for checks. `sharp`, already a dependency, gives the raw pixels. A pixel counts when a color channel differs by more than 12 of 255. The picture is cut into squares of 16 px, and a square is stronger when more of its pixels changed. The heat in the boards is the real result of this method on the two sample frames.
- **Areas.** Touching squares join into one area with a position and a size.
- **Pixels against elements.** Pixels show where, always, also for images. They do not know why, and one new row at the top marks everything below it as changed. Element differences read the position, text and main styles of each element in both renders and match them by path and text. They give names and tell "moved" from "changed". They cannot see inside an image. We need both: pixels first (B2), elements next (B5).
- **Cache.** Renders are stored by the content hash, size and theme, so the same pair is rendered once. The heat map only runs for the open board. The percentages in the list fill in one board at a time, in the queue that thumbnails use.

Edge cases drawn: rendering, no version to compare with, the old version fails, both pictures are the same although the file changed, and a different size (no scaling, the extra part is marked).
Not drawn, needs care in the build: a board with animation or the current time shows false changes, so the render stops animations and fixes the clock.

### Where it opens

- `/p/<page>/changes/<Board>`, from Show changes in the right click menu of a frame. `?with=approval` compares with the last approval, from Show changes beside the Changed badge in the inspector. `?with=board:<Name>` compares two boards, from Compare the two boards on two selected frames, and from Show differences in the variant compare view.
- The Changed badge on a frame and the Changed tab of the sidebar are not links. The frame title is one button already.

## A. Council and climb

### What irsim has

- It wakes an open session. Claude Code, OpenCode and Pi poll, Codex is woken with `codex queue` (#122 extends that to every comment), Antigravity and Codex take work in their hooks. Each claim hands out one turn.
- It knows sessions, logos, titles, usage limits with a reset time, and Try now.
- It copies boards as variants, compares them and lets the user choose one.
- It renders a board to a PNG.

It never starts an agent, cannot pick a model, and cannot tell one session to be read-only. That is what the judges need.

### Design

- **Builder:** the open session of the user, through the queue that prompts use today. It edits the copy of the board.
- **Judges:** irsim starts the installed command once per run, in a private folder with only the images and the brief. The process ends with one JSON verdict.
- **State of a seat:** ready, working, done, usage limit, no verdict. The ring fills only with facts the agent reports, such as opened images. Codex gets its images at the start and reports no such steps, so its ring turns instead.
- **Scores on the table** are the judge's own numbers. There are no points, levels or badges that the skill does not produce, and no average.
- **Files:** `.irsim/council/<id>/`, which git ignores: `council.json` (seats, criteria, briefs, state), `versions/<round>/` with the copy, `evidence/`, and `runs/<round>/<seat>/` with the log and the verdict. A restart of the server reads the state again. A run that was alive is marked as no verdict.
- **Stop** ends the judge processes at once and starts nothing new. Finished verdicts stay. A running builder turn cannot be stopped from irsim: the user stops it in that session, and irsim ignores its result.
- **Safety:** only a request from this machine may start or stop a council, also when the canvas is open to the network, because a run spends the user's plan. Judge processes get no shell and no write access. The setup says that the images go to the provider of each seat.
- **No own model as judge:** the setup refuses a seat with the model of the builder when both are known. When one is unknown it warns.

### Per agent

From `--help` of the installed versions, and from the online docs for Command Code. **No judge run was tried**, because it would spend plan usage. Slice A1 must confirm each row with one real run.

| Agent | Start one judge | Model and effort | Read-only | Progress and usage | Missing |
|---|---|---|---|---|---|
| Claude Code 2.1.356 | `claude -p --output-format stream-json --json-schema` | `--model`, `--effort` | `--tools Read` | Events per tool, usage at the end | No list of models. `--bare` does not use the subscription login and will become the default for `-p`, so the run must ask for the normal mode |
| Codex 0.179.0 | `codex exec --json --ephemeral --output-schema`, images with `-i` | `-m`, effort through config | `-s read-only` | Events and usage | No list of models. No step for opened images |
| OpenCode 2.6.7 | `opencode run --format json -f` | `-m provider/model#variant`, `opencode models` | Only through an agent with write permissions denied | Events | No schema for the answer. Read-only needs its own agent file |
| Pi 1.11.0 | `pi -p --mode json --no-session`, images with `@file` | `--model`, `--thinking`, `--list-models` | `--tools read` | Events | No schema for the answer |
| Antigravity | `agy -p --output-format stream-json --json-schema` | `--model`, `--effort`, `agy models` | `--mode plan`, not confirmed | Events | No option for images, so it must open the files. Not signed in on this machine |
| Command Code | `cmd -p --output-format json --no-session` | `-m`, `--effort`, `--list-models` | The default of `-p` | Events, usage at the end | No schema. Not installed on this machine |

Common gaps: a check of "installed and signed in" per agent, one parser per event format, and the usage limit texts of `bin/lib/usage-limit.mjs` applied to a run instead of a session. The limit texts were written for hooks, so each needs a check against the output of a run.

### What a round costs

| | Judge runs with 3 seats | Builder turns |
|---|---|---|
| Council review | 3 | 0 |
| Baseline of a climb | 6 | 0 |
| Each round | 6 (3 scores, 3 blind picks) | 1 |
| 4 rounds in total | at most 30, plus retries | at most 4 |

- Each run counts against the plan the user has for that agent. For Claude Code, the [help page](https://support.claude.com/en/articles/15036540) says that `claude -p` draws from the subscription limits. irsim pays nothing and stores no key.
- There is no honest number of tokens yet: the skill gives none, and it depends on the model, effort and number of images. The setup shows the number of runs. After the first run, irsim can show the tokens the agent reported.
- To spend less: 2 images instead of 4, fewer rounds, or a review instead of a climb.

### Terms

- **Running Claude Code.** Its [legal page](https://code.claude.com/docs/en/legal-and-compliance) allows a product to run the unmodified program when each user signs in with their own plan, under the Commercial Terms. The same page does not permit developers to route requests through plan credentials for their users. irsim would start the user's own program on their own machine, which reads like the first case, but we are not lawyers. Ask Anthropic before slice A2 ships a Claude Code seat.
- **Logos.** Checked on 23 December 2026:

| Agent | Terms | On the boards |
|---|---|---|
| Claude Code | [Only with permission, in approved material](https://www.anthropic.com/legal/trademark-guidelines). The name in plain text is fine | Letters |
| Codex | [Only under OpenAI's terms or with permission, no own variants](https://openai.com/brand/) | Letters |
| OpenCode | [Public files with size and space rules](https://opencode.ai/brand) | Published logo |
| Pi | [Press kit allows the unchanged logo to identify Pi](https://pi.dev/) | Published logo |
| Command Code | [Public files for projects that refer to it, unchanged](https://commandcode.ai/brand) | Published logo |
| Antigravity | [Press files exist](https://antigravity.google/press), no clear terms found | Letters |

The app already shows a Claude mark and redrawn Codex and Command Code marks in the session row (`app/src/ui/agent-logo.tsx`). That use has the same problem. Decision 3 covers both places, and #141 changes the session row.

## The first real trial

Not run: it uses the plans of the owner. First one Council review with Codex, OpenCode and Pi, which is 3 judge runs. Then a Full climb of 1 round with the same seats, which is at most 12 judge runs and 1 turn of the session that makes the changes. A climb of 4 rounds is at most 30 judge runs and 4 turns.

## Build slices

Each is one pull request. Time is the working time of a coding agent, without review, approval and queue time. It is a rough guess, nothing is built.

| # | Slice | Check | Time | Needs |
|---|---|---|---|---|
| B1 | **Changes screen with before/after and fade**, against the start of the branch | Built in #134 | | |
| B2 | **Heat map** and the changed areas | Built in #135 | | B1 |
| B3 | **Two boards.** The Compare with menu, variants, two selected frames | Built in #136 | | B2 |
| B4 | **Last approval.** Keep the files of an approved board and compare with them | Built in #137 | | B3 |
| B5 | **Names of the changed areas** | Built in #138 | | B4 |
| A1 | **Judge runner, no screen.** Find agents, start one run per agent, parse verdict, limit, failure, stop | Built in #142. A run with a real agent is not done | | Decisions 1 and 3 |
| A2 | **Council review.** Setup, round table, seat detail, send findings to a session, license notice | Built in #144. A real review is not done | | A1, answer on terms |
| A3 | **Climb.** Baseline twice, builder turn on a copy, blind pick, keep or revert, pause, use the result | Built in #145. A real climb is not done | | A2, decision 2 |
| A4 | **Climb history** with links to the change views | Built in #146 | | A3, B1 |

B1 to B5 are merged. #144 to #146 are a stack that starts from #142, and each branch holds the commits of the one before it: merge #142, #144, #145 and #146 in order. #141 (letters in the session row) stands alone. #143 (the Claude Code seat) is a draft that waits for the answer of Anthropic, and nothing else needs it.

## Risks

- A judge with a different model still likes some styles more than others. The scores are opinions, and the texts say "judge", not "test result".
- Command line options change often. Each agent needs a version check and a clear message when a run fails.
- Three agents and a browser at once need memory. Runs use a small queue, and a machine with little memory runs one seat after another.
- Old boards can use an old format or a file that git ignores. The failed state says what is missing.

## Boards

Page `council`. The table in `AGENTS.md` gets rows for these boards when their app code exists.

- Change views: `CanvasChanges` (props `view`, `side`, `fade`, `area`, `state`, `size`). Fade, Blink, heat map and the areas work in Play.
- Council: `CanvasCouncil` (props `state`, `tab`, `seat`, `size`), `CanvasCouncilSetup` (props `mode`, `menu`, `state`, `size`). Seats, tabs and menus work in Play.
- Parts: `CanvasAgentMark`, `CanvasChangeSample`.
