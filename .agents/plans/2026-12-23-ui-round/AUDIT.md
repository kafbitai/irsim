# UI round: ranked problems

Ordered by user impact against build effort. The app ran as a production build with a sample project of 9 boards, at 1440 and 390 px, light and dark.

Effort is the working time of a coding agent, without review, approval and queue time. S is under 15 minutes. M is 15 to 40 minutes. These are estimates: nothing here is built.

| # | Problem | Impact | Effort | Boards |
|---|---|---|---|---|
| 1 | Play on a phone cannot be controlled. | High | M | `CanvasPlayViewPhone*`, `CanvasPlayViewTablet` |
| 2 | Search shows a blank strip, or "No results" for boards that exist. | High | S | `CanvasSearchLoading`, `FirstUse*`, `Error*` |
| 3 | Nothing says that irsim stopped after Ctrl+C. | High | M | `CanvasAppStopped*`, `CanvasPagesStopped`, `CanvasPlayViewStopped`, `CanvasAppMobileStopped` |
| 4 | Board names and section labels overlap in the first view of a page. | High | M | `CanvasAppFitPage*`, `CanvasAppMobileFitPage` |
| 5 | An error in `canvas.json` closes every page with "HTTP 500". | Medium | S | `CanvasLoadError*` |
| 6 | An empty page is a blank canvas at 200%. | Medium | S | `CanvasAppEmptyStart*`, `CanvasAppMobileEmptyStart*` |
| 7 | The Rules tab says "No board breaks this rule" when it checked nothing. | Medium | S | none |
| 8 | Search shows six results of each kind and does not say that there are more. | Medium | S | none |
| 9 | On a phone, the Pages list wraps the prompt hint to three lines and cuts off the session status. | Low | S | none |
| 10 | Settings shows a green dot next to "5 warnings". | Low | S | none |
| 11 | Play turns dark blue on hover in the dark theme. | Low | S | none |

Build 1, 2 and 3 first.

### 1. Play on a phone cannot be controlled

- At 390 px the size menu covers Back to canvas. 12 of its 138 px take a tap. Comment starts at 480 px and Esc to stop at 620 px, outside the window.
- With comments open, the board keeps 70 px and the comment form is about 45 px wide.
- At 768 px, 46 of the 138 px of Back take a tap. At 900 px the header fits.
- Boards: Back, title, size, comment and the comment count stay in one row with 44 px targets. Size, a new comment and the threads open as bottom sheets.
- Save is in the header of the comment sheet, so the phone keyboard does not cover it. The selected part stays in view. Closing the sheet keeps the text.

### 2. Search hides loading and errors

- With no recent items the dialog is a blank strip. While `/api/search` loads or after it fails, an empty query is blank too.
- After a failure, "orders" says "No results", with three matching boards on the page.
- Boards: a loading state, a first use state, and an error with Try again. After an error the text stays, no action is highlighted, and Enter runs nothing.
- Tab moves to Try again. `app/src/canvas/search-dialog.tsx:238` stops Tab today.
- On a phone the footer lists keyboard shortcuts and the button says Esc. The phone boards have a Close button and no footer.

### 3. Nothing says that irsim stopped

- After Ctrl+C the open event stream keeps the server process alive, so the canvas showed no message in 75 seconds. A killed process shows the message after 1 second.
- The Pages list has no server check in its code, and showed nothing. Sending a prompt says "Failed to fetch", and a page link opens the browser error page.
- Boards: one strip under the top bar on every screen, Play included. It says "irsim is not answering" and gives the command. Page links and every action that saves are disabled, and typed text stays.
- The build must also stop keyboard shortcuts that save, and load the page again before it enables saving.
- The strip needs a server change: close the event streams on SIGINT and SIGTERM.

### 4. The first view of a page is hard to read

- Frame titles keep their size when the canvas zooms out, so at 17% they sit on the section border and on the frame above. In dark, "Orders, no results" cannot be read.
- On a page with 277 boards the toolbar covers the first section after Fit page.
- Boards: names hide when they do not fit and show on hover and on keyboard focus, above the boards next to them. Section labels and the Changed and New dots stay. Fit page keeps boards clear of the toolbar and the minimap.
- `CanvasAppFitPageDense` draws 277 boards of mixed sizes with sections inside sections.

### 5. An error in canvas.json closes every page

- One extra comma shows "Could not load: HTTP 500" on the Pages list and on every page. There is no reason, no retry and no link.
- Boards: the file, line and column, Copy for agent and Try again. An error that is not a confirmed JSON error has its own board, `CanvasLoadErrorOther`, with no advice about the file.
- The 500 response has an empty body, so the reason needs a server change.

### 6. An empty page gives no next step

- The canvas is blank at 200%, the sidebar says "No boards match" with no search typed, and the inspector asks for a board that does not exist.
- On a phone the prompt box is behind the inspector button.
- Boards: the prompt box in the middle, "No boards yet" in the sidebar, 100% zoom. With no agent session, "Connect an agent first" gives the command to run.

### 7 to 11. Fixes with no board yet

- 7: there are two cases. With no token that matches, say "Not checked: this project has no tokens". With no theme option on any board, `app/src/lib/design-rules.mjs:294` returns early, so say "Not checked: no board has a theme option".
- 8: `app/src/canvas/search-dialog.tsx:126-130` cuts each group at six. Show the total and See all. Found in the code, no screenshot.
- 9: use a shorter hint, give typed text its own row, and show the whole session status.
- 10: amber for warnings, red for errors, and keep the text.
- 11: `app/src/canvas/frame-play.tsx:57` sets `hover:text-blue-700` with no dark value.

## Open issues

- #57: covered by problem 2.
- #22: covered by problem 3. The issue has no text. The canvas already has a message, but it does not show after Ctrl+C.
- #49: part 4 is covered on phones by problems 1 and 4. Part 3 is covered for Fit page only; the minimap next to an open comment form was fixed by #106. Part 5 is skipped, because I found no spacing or radius difference that slows a person down.
- #111: the hover color is problem 11. The `--play` token and the two board differences are skipped, because they change nothing a person can act on.

## Review findings

The review was right on the order, the keyboard hazards in search, the phone keyboard, the empty page with no agent, and the unproven claims in the error screen. The boards and the list above include those changes. Rejected:

- Separate "disconnected" and "stopped" messages: a browser cannot confirm that the server stopped, so one text, "irsim is not answering", covers both.
- A Play button on each search result on a phone: a tap on the result opens the board, and Play is there.
- Remove "This page opens by itself when the file is fixed": I tested it. The page and the Pages list both loaded within 8 seconds of the fix.

## Open questions

1. Can a person still move boards and write comments while irsim is not answering? Recommendation: no. Keep pan, zoom, selection and typed text, and disable every action that saves.
2. Does a board opened on a phone fill the window by default? Recommendation: yes for a responsive board, with Fit window and no 24 px margin. A board with a fixed size keeps it and is scaled to fit.
3. When does Play use the compact header? Recommendation: when the full header does not fit the space, which includes a long title and browser zoom, and not at a fixed width.
4. Do board names hide when they do not fit? Recommendation: yes, show the name on hover, selection and keyboard focus. On a phone, a tap selects the board and shows its name.
5. Does the minimap hide while the whole page is in view? Recommendation: yes, but only until the person shows or hides it by hand. Their choice then stays. Use a margin between hide and show, so it does not flicker.
6. What does search list before the first search? Recommendation: pages, then actions.
7. Does an empty page collapse the inspector? Recommendation: yes, so there is one prompt box on the screen. The first board brings back the state the person had before.
8. Does the error screen show lines of `canvas.json`? Recommendation: yes, up to three lines, cut around the column. Copy for agent takes the file, line and column, not the text.
