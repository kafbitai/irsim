# Keep comments in the browser while the server does not answer

Status: proposal, no code. Follows the pull request that turns off server actions while the server does not answer (#189).

## Recommendation

Do slice 1 only, then decide.
irsim runs on the same computer or a near one, so it is usually down for a restart or until a person runs `irsim serve` again.
The loss that happens today is typed text: it is held in memory (`createDrafts`), so a reload removes it.
Slice 1 removes that loss without a queue, a sync or a conflict.

## A limit that Notion and Figma do not have

irsim serves the app itself.
While the server does not answer, only a tab that is already open works.
A reload or a new tab shows nothing until the server is back.
Offline work that survives this needs a service worker that caches the app and the boards.
This plan does not include one.

## What is queued

| Action | Queued | Slice |
| --- | --- | --- |
| New draft comment on a board | yes | 2 |
| Edit or delete of a draft, reply, resolve | yes | 3 |
| Pasted images of the above | yes | 4 |

## What stays off

These start agent work or change shared files, so they must act on the current state:

- Approve, Approve and build, send comments, composer Send, generate variants, council actions.
- Board moves, arrange, sections, page changes, design system writes.
- Restart, update, doctor.

## Where it is stored

IndexedDB in the browser, with images as blobs.
The key is a project identity that the server sends, not the origin: two projects can use the same port at different times.
The server does not send such an identity today, so slice 2 adds it.
An entry holds `opId`, the kind, the payload, the board hash at the time of writing, and the time.

## How it syncs

The queue is replayed when `serverConnection` reports the server as back, which is after its page loads end.
Entries are sent one at a time, oldest first.
The server stores `opId` and ignores an `opId` it has seen: today `createComment` makes a new id on every call, so a lost response would create a duplicate.
A Web Lock lets one tab replay.
An entry is removed only after a success response.

## Conflicts

| Meanwhile | Result |
| --- | --- |
| The board changed | The comment is created and marked "written on an earlier version". Its element or line can point to the wrong place. |
| The board was deleted or renamed | The entry is not sent. It is listed as not saved, with Copy and Discard. |
| The comment was deleted | A reply, edit or resolve is listed as not saved, with its text. |
| The draft was sent | An edit is refused (`not_draft`). The text can be posted as a reply. |
| The comment was already resolved | A resolve is dropped. A reply is added. |

Nothing is dropped without being listed, except a repeated resolve.

## What the person sees

- The strip says that comments are kept in this browser and saved when irsim runs again.
- A queued comment has a "Not saved yet" label.
- A failed entry stays in a list until the person copies or discards it.
- A queued draft is not sent to an agent by itself. The person sends it after the sync.

Each of these is a board change first.

## Size

| Slice | Content | Size |
| --- | --- | --- |
| 1 | Persist typed comment, reply and composer text across a reload, per project identity | small, 1 pull request |
| 2 | Outbox for new comments, `opId` on the server, comment mode on while offline | medium, 1 pull request with boards |
| 3 | Edit, delete, reply, resolve, and the not-saved list | medium to large, 1 pull request with boards |
| 4 | Images | small, 1 pull request |

## Open questions

1. How long is irsim down in practice for the owner: seconds (a restart) or hours (a closed laptop)? Hours would justify slices 2 and 3.
2. Should the app load while the server is down? That is a separate plan for a service worker.
