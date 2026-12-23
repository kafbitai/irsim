# Message for a kept placement

Status: approved with both buttons, and built.

The server refuses an outside write to `canvas.json` that puts a board back to where it was before a person's edit (`keepPlacements` in `app/src/lib/person-edits.ts`, PR #98). This message tells the person.

The server does not know which program wrote the file, so the text says "a program", not "an agent".

## Texts

| Case | Line 1 | Line 2 | Buttons |
| --- | --- | --- | --- |
| one board | Kept Profile card where you put it | A program tried to move it back | Show, Move back |
| several boards | Kept 3 boards where you put them | A program tried to move them back | Show, Move back |
| same move again | Kept Profile card where you put it | A program tried 4 times to move it back | Show, Move back |
| size | Kept the size you gave Profile card | A program tried to change it back | Show, Change back |
| an arrange | Kept your arrange of 5 boards | A program tried to move them back | Show, Move back |
| place and size, or a section | Kept your changes to Profile card | A program tried to undo them | Show, Change back |
| after Move back | Moved Profile card back | | Undo |
| Move back, board changed | Profile card changed since, so it stays | | |
| Move back, board deleted | Profile card no longer exists | | |

The name is the board title. A long title wraps.

## Behaviour

- Show selects the kept boards and brings them into view. The message stays, and its time starts again.
- Move back asks the server to apply the refused values, on the boards that still stand where they were kept. It is one edit in the history, so Undo reverts it. A later write with the same values is taken.
- The message closes after 8 seconds in a visible tab.
- Events wait while a frame or a section is dragged or resized, and until that edit is saved.
- The same refusal again updates the count and does not restart the time.
- After the message closes, its boards stay quiet until a person edits them again: each `kept` event carries the id of the last edit of a board, and the canvas remembers the id it closed. A reload of the tab forgets it.
- A `released` event drops a board from the message in every tab when it is edited, moved or deleted.
- An error comes first, then a message of the person's own action, then this one.
- A live region gets the text once. The count is not in it.
- A write that only loses a section area or a section layout shows no message, because no board changes place.
