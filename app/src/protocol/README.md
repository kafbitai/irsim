# The irsim project protocol, version 1

This is how the canvas talks to the server that holds a project. The irsim server on your computer answers it at `/api`. Another server can answer it at any address.

The files here import nothing from the rest of irsim.

| File | What it holds |
|---|---|
| `operations.ts` | Every operation: method, path, query, body and answer |
| `shapes.ts` | The JSON Schema of each body, answer and event, and the TypeScript types that come from them |
| `schema.ts` | The part of JSON Schema that is used, and `problemsOf`, which says where a value does not fit |

**License.** This folder, and only this folder, is under the MIT license in [LICENSE](LICENSE), so another client or server can use it. The rest of irsim is under AGPL-3.0-only.

## Addresses

A project has two addresses:

- The address of its operations. The paths in `operations.ts` are below it. A project is one address, so no operation names the project.
- The address of its board frames, which are the pages that show a board: `<boards>/<Board>`. They run code from the board. Serve them from another origin, or in a sandbox.

A frame takes these query values:

| Name | Meaning |
|---|---|
| `canvas=1` | The frame is on the canvas and is not played |
| `theme` | `light` or `dark` |
| `h` | The `hash` of the board. It changes with the content, so the address does too |

## Operations

Bodies and answers are JSON unless the table in `operations.ts` names a media type. An operation marked `optional` can be missing on a server, which then answers 404.

- **Server:** `health` answers `{ ok: true, version }`. `version` is the version of this protocol.
- **Pages and boards:** `pages.list`, `pages.read`, `search`, `boards.find`, `boards.source`, `boards.image`.
- **Layout:** `layout.read` gives the whole canvas file. `layout.edit` moves and resizes boards, changes sections, and renames a page. `layout.arrange` places the boards of a page or a section again. `layout.takeKept` accepts what an outside write asked for and did not get.
- **Comments:** `comments.*` and `images.*`. A comment starts as a draft. `comments.send` gives drafts to an agent session. Only a draft can be edited.
- **Approvals:** `approvals.list` and `approvals.create`. An approval names the `hash` the person saw. If the board has changed since, the answer is 409.
- **Agents:** `sessions.list`, `sessions.retry`, `variants.*` and `requests.create`.
- **Pictures and changes:** `thumbs.*`, `changes` and `changes.heat`. In `changes.heat`, `before` and `after` are `src` values of a change, or frame addresses that start with `/b/`.

A thumbnail that is not ready answers 202 with the text `pending`, and a `thumb` event follows. An older picture has the header `X-Thumb-Stale: 1`.

## Errors

A JSON operation that fails answers `{ "error": "<reason>" }`. The canvas shows the reason to the person, so write it for them. When the canvas file is not valid JSON, `problem` says where. An operation with another media type answers the reason as plain text.

| Status | Meaning |
|---|---|
| 400 | The request is wrong |
| 404 | The page, board, comment or operation does not exist |
| 409 | The state does not allow it: the board changed, the session ended, or the comment is no longer a draft |
| 413, 415 | The image is too large, or not PNG, JPEG or WebP |

## Events

`events` is a stream of server-sent events. The data of each one is in `EVENTS` in `shapes.ts`.

- The first event is `revision`. It names the state of the design files. `pages.list`, `pages.read` and `changes` send the same value in the header `x-irsim-revision`, so a client that connects again knows if it missed a change.
- `ping` comes every 15 seconds. The canvas opens a new connection after 40 seconds of silence.
- The other events say what to read again: `canvas`, `shared`, `board`, `comments`, `approvals`, `thumb`, `kept` and `released`. A client ignores an event it does not know.

## Changing it

- A new optional field, operation or event keeps the version. A client ignores fields it does not know.
- Anything that breaks an older client or server raises `PROTOCOL_VERSION`.

## Not in version 1

- Writing board files, and their versions.
- Sign-in, members and roles.
- What an agent calls to take its comments. The irsim server on your computer has such routes, and they are not a promise to others.
- Features of the irsim server on your computer: updates, the doctor, lint and check, the design system page and the council.

## The contract test

`app/tests/protocol-contract.test.ts` calls the routes of the irsim server in this repository and checks each answer against the schemas:

```bash
cd app && bun test --isolate protocol-contract
```

To check another server, give it the address of a project. **The test writes to it**: it adds and removes comments, moves a board and moves it back. Use a project made for the test, with at least one page and one board.

```bash
IRSIM_CONTRACT_URL=http://localhost:3000/api bun test --isolate protocol-contract
```
