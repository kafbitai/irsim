# UI round: ranked problems

Ordered by user impact against build effort. Effort: S is under a day, M is one to three days. The app ran as a production build with a sample project of 9 boards, at 1440 and 390 px, light and dark.

| # | Problem | Impact | Effort | Boards |
|---|---|---|---|---|
| 1 | Play on a phone cannot be controlled. | High | M | `CanvasPlayViewPhone*` |
| 2 | Nothing says that irsim stopped after Ctrl+C. | High | M | `CanvasAppStopped*`, `CanvasPagesStopped`, `CanvasAppMobileStopped` |
| 3 | Search shows a blank strip, or "No results" for boards that exist. | High | S | `CanvasSearchLoading`, `FirstUse`, `Error*` |
| 4 | Board names and section labels overlap in the first view of a page. | High | M | `CanvasAppFitPage*`, `CanvasAppMobileFitPage` |
| 5 | An empty page is a blank canvas at 200%. | Medium | S | `CanvasAppEmptyStart*`, `CanvasAppMobileEmptyStart` |
| 6 | An error in `canvas.json` closes every page with "HTTP 500". | Medium | S | `CanvasLoadError*` |
| 7 | The prompt box on the Pages list wraps its placeholder to three lines at 390 px. | Low | S | none |
| 8 | The Rules tab says "No board breaks this rule" when it checked nothing. | Low | S | none |
| 9 | Play turns dark blue on hover in the dark theme. | Low | S | none |
| 10 | Settings shows a green dot next to "5 warnings". | Low | S | none |

### 1. Play on a phone cannot be controlled

- At 390 px the size menu covers Back to canvas. 12 of its 138 px take a tap. Comment starts at 480 px and Esc to stop at 620 px, outside the window.
- With comments open, the board keeps 70 px and the comment form is about 45 px wide.
- At 768 px, 46 of the 138 px of Back take a tap. At 900 px the header fits.
- Boards: Back, title, size, comment and the comment count stay in one row with 44 px targets. Size, a new comment and the threads open as bottom sheets.

### 2. Nothing says that irsim stopped

- After Ctrl+C the open event stream keeps the server process alive, so the canvas showed no message in 75 seconds. A killed process shows the message after 1 second.
- The Pages list has no server check in its code, and showed nothing. Sending a prompt says "Failed to fetch", and a page link opens the browser error page.
- Boards: one strip under the top bar on every screen, with the command to copy. Send, the session row and Approve all and build are disabled, and typed text stays.
- The strip needs a server change too: close the event streams on SIGINT and SIGTERM.

### 3. Search hides loading and errors

- With no recent items the dialog is a blank strip. While `/api/search` loads or after it fails, an empty query is blank too.
- After a failure, "orders" says "No results", with three matching boards on the page.
- Boards: a loading state, a first use state, and an error with Try again that keeps the actions usable.

### 4. The first view of a page is hard to read

- Frame titles keep their size when the canvas zooms out, so at 17% they sit on the section border and on the frame above. In dark, "Orders, no results" cannot be read.
- On a page with 277 boards the toolbar covers the first section after Fit page.
- Boards: names hide when they do not fit and show on hover, the Changed and New dots stay, and Fit page keeps boards clear of the toolbar and the minimap.

### 5. An empty page gives no next step

- The canvas is blank at 200%, the sidebar says "No boards match" with no search typed, and the inspector asks for a board that does not exist.
- On a phone the prompt box is behind the inspector button.
- Boards: the prompt box in the middle, "No boards yet" in the sidebar, 100% zoom.

### 6. An error in canvas.json closes every page

- One extra comma shows "Could not load: HTTP 500" on the Pages list and on every page. There is no reason, no retry and no link.
- Boards: the file, the line, Copy for agent and Try again.

### 7 to 10. Small fixes, no board

- 7: use a shorter placeholder at 390 px.
- 8: the sample boards use hex colors and have no theme option, and the project declares no tokens. Say "Not checked: this project has no tokens".
- 9: `app/src/canvas/frame-play.tsx:57` sets `hover:text-blue-700` with no dark value. Found in the code, no screenshot.
- 10: use the warning color when the doctor has warnings.


## Open issues

- #57: covered by problem 3.
- #22: covered by problem 2. The issue has no text. The canvas already has a message, but it does not show after Ctrl+C.
- #49: part 4 is covered on phones by problems 1 and 4. Part 3 is covered for Fit page only; the minimap next to an open comment form was fixed by #106. Part 5 is skipped, because I found no spacing or radius difference that slows a person down.
- #111: the hover color is problem 9. The `--play` token and the two board differences are skipped, because they change nothing a person can act on.

## Open questions

1. Can a person still move boards and write comments while irsim is stopped? Recommendation: no. Keep pan, zoom, selection and typed text, and disable every action that saves.
2. Does a board opened on a phone fill the window by default? Recommendation: yes, use Fit window under 640 px, without the 24 px margin.
3. Between 640 and 900 px, does Play use the phone header? Recommendation: yes, with menus in place of the bottom sheets.
4. Do board names hide when they do not fit? Recommendation: yes, show the name on hover and on selection. On a phone, a tap selects the board and shows its name.
5. Does the minimap hide while the whole page is in view? Recommendation: yes, because it repeats what is on screen, and it returns when a board leaves the view. The map button still shows it at any time.
6. What does search list before the first search? Recommendation: pages, then actions.
7. Does an empty page collapse the inspector? Recommendation: yes, so there is one prompt box on the screen. It opens again with the first board.
8. Does the error screen show lines of `canvas.json`? Recommendation: yes, three lines, because the file is in the person's own project.
