# Message for a kept placement

Status: board drawn, waits for approval. No app code yet.

The server refuses an outside write to `canvas.json` that puts a board back to where it was before a person's edit (`keepPlacements` in `app/src/lib/person-edits.ts`, PR #98). Only the server log says so. This message tells the person.

The server does not know which program wrote the file, so the text says "a program", not "an agent".

## Texts

| Case | Line 1 | Line 2 | Buttons |
| --- | --- | --- | --- |
| one board | Kept Profile card where you put it | A program tried to move it back | Show, Move back |
| several boards | Kept 3 boards where you put them | A program tried to move them back | Show, Move back |
| same move again, message still open | Kept Profile card where you put it | A program tried 4 times to move it back | Show, Move back |
| size | Kept the size you gave Profile card | A program tried to change it back | Show, Change back |
| after Move back | Moved Profile card back | | Undo |

The name is the board title. A long title wraps.

## Behaviour

- Show selects the kept boards and brings them into view. The message stays, and its time starts again.
- Move back applies the refused values as one edit in the history, so Undo reverts it.
- The message closes after 8 seconds, as the one with Undo does. The time runs only while the tab is visible.
- Nothing shows during a drag or a resize. The message appears after the pointer is released, without the boards that this drag moved.
- Repeat: the same refusal updates the count in the open message and does not restart its time. After the message closes, the same refusal stays quiet until the person moves or resizes that board again. The server log still names it.
- A refusal of other boards while the message is open joins it: "Kept 3 boards where you put them".
- The canvas shows one message at a time. An open message from the person's own action, such as Arrange with Undo, stays until it closes, then this one shows. A new action of the person replaces this one, which shows again after it unless its boards moved. An error comes first.
- `role="status"`, so a screen reader is not interrupted. A new count is not announced.
- Phone: above the toolbar, buttons below the text, 36 px high.

## App files that follow

- `app/src/lib/person-edits.ts`, `canvas-sync.ts`, `events.ts`: send the kept boards and the refused values to the canvas.
- `app/src/canvas/toast.tsx`, `server-status.ts`, `page-canvas.tsx`: the second line, the two buttons and the order of messages.
