# 03 · Static preview export

`irsim export` turns a design folder into a self-contained folder any static host can serve, so a
pull request can carry a preview that renders every board. It uses only Node builtins: no
`bun install`, no running canvas, no network.

```bash
irsim export [--design-dir <path>] [--out <dir>] [--title <text>] [--base <git ref>]
make preview [PROJECT=<path>] [OUT=<dir>]
```

`--out` defaults to `dist/preview` under the project root, `--title` to `irsim preview`. `--base`
adds what changed since a git ref, see [What changed](#what-changed). To host the folder, and to
get a link on every pull request, see [05](05-host-preview.md).

## Output

```
index.html        viewer: sidebar of pages and boards, page canvas, single board view
data.js           pages and board rectangles, read from canvas.json
preview.css       viewer styles
preview.js        viewer: routing, zoom, board links, error state
b/<Board>.html    one frame per board on disk
b/shared.css      the CSS of <design>/shared, in one file
b/shared/*        the files of <design>/shared, without hidden files and links
src/<hash>.txt    the source of each imported board, stored once for all frames
runtime/*.js      the board runtime from app/public/runtime
_headers          noindex, and a long cache for src/, read by Cloudflare Workers static assets and Pages
changes.json      only with --base: the added, changed, renamed and removed boards
base/b/index.html only with --base: ?board=<Board> shows the old version of a board
base/b/shared*    only with --base: the shared files of the old version
```

Every URL is relative, so the folder works at any mount path and behind any prefix.

## What the build does

- Reads `canvas.json` and creates it first when the design folder has none.
- Keeps boards that `canvas.json` does not list in an extra `Unsorted` page instead of dropping
  them, without writing `canvas.json`.
- Writes one frame per board, shaped like `GET /b/<board>`: the board's head with `./support.js`
  pointed at `../runtime/support.js`, an empty `<board>`, the canvas env, the root source in
  `<template id="irsim-root">` (escaped) and the paths of the imported boards in `#irsim-bundle`. The
  canvas embeds the imported sources instead. An export has hundreds of frames that import the same
  few boards, and a copy in each made a site of 994 boards 190 MB, against 9 MB now.
- Reports a missing import as `irsim: <Board> imports missing <Name>` and still writes the frame.
- Removes the previous `b/`, `src/`, `base/` and `runtime/` before writing, so deleted boards leave no stale frame.

## What changed

```bash
irsim export --out dist/preview --base origin/main
```

The old version is the merge base of the ref and `HEAD`: the commit where the branch left the ref. A
later change on the ref is not shown as a change of the branch. The new version is the design folder
on disk. The command needs git and that commit. In a shallow clone it stops and says so. A base with
no boards gives `"status": "no-baseline"`, and the site is still written.

`changes.json`:

```json
{
  "version": 2,
  "base": { "ref": "origin/main", "commit": "<full id>" },
  "status": "compared",
  "changed": [
    {
      "changes": [{ "kind": "source" }, { "kind": "import", "name": "Card" }],
      "before": { "name": "Home", "title": "Home", "page": "main", "width": 1440, "height": 900, "frame": "base/b/?board=Home" },
      "after": { "name": "Home", "title": "Home", "page": "main", "width": 1440, "height": 960, "frame": "b/Home.html" }
    }
  ],
  "added": [{ "name": "New", "title": "New", "page": "main", "width": 1440, "height": 900, "frame": "b/New.html" }],
  "removed": [{ "name": "Old", "title": "Old", "page": "main", "width": 1440, "height": 900, "frame": "base/b/?board=Old" }],
  "renamed": [],
  "reached": {
    "count": 41,
    "files": [
      { "causes": [{ "kind": "shared", "path": "shared/tokens.css" }], "boards": ["About", "..."] },
      { "causes": [{ "kind": "import", "name": "Card" }], "boards": ["Shop"] }
    ]
  },
  "unchanged": 120,
  "sharedFiles": ["shared/tokens.css"]
}
```

`renamed` has the same shape as `changed`. The `kind` of a change is `source` (the file of the
board), `title`, `props`, `board`, `frame` (size or device), `variant`, `import` with the board that
caused it, or `shared` with the file. A move on the canvas is not a change.

A change that reaches a board through another file counts:

- a board it imports, directly or through another board,
- every `.css`, `.js` and `.mjs` file of `shared/`, for all boards, because every frame loads them,
- another file of `shared/`, such as an image, where its file name is written in the board, in a
  board it imports, in its props or in shared code. A name that a script builds is missed, but the
  file is still in `sharedFiles`.

So one edit of a component or a stylesheet can reach hundreds of boards. `changed` has only the
boards with a change of their own. A board whose only changes are `import` and `shared` is in
`reached`, under each file that changed it, and `count` counts it once. Files that reach the same
boards share an entry. Every such board is listed, also when it looks the same, because the command
compares files and not pictures. Its old version is at `base/b/?board=<Board>`.

Files outside the design folder, such as
the token files of the app, are not compared, because the boards do not read them.

The old frames run in the board runtime of the installed irsim, so a change of irsim itself is not
part of the comparison.

## What stays out

The site holds boards, the names and titles of pages, and `shared/`. It has no comments, threads,
prompts, approvals or agent sessions, because those live in `.irsim/`, which the command does not
read. Only the name, title, page, position, size and props of a board are taken from `canvas.json`.
Hidden files and links in `shared/` are skipped. No path of the machine is written. Text inside a
board is published as it is, comments in its source included, so a secret in a board is a secret in
the site.

Every page has a `noindex` tag. That keeps the site out of search results, and does not protect it:
anyone with the link can read it until the host asks for a login.

## Viewer

The viewer loads a board frame per card at the rectangle from `canvas.json`. A page view fits the
whole page to the window width and has zoom controls; the board view fits one board and links to
the raw frame. `#/page/<id>`, `#/board/<page>/<name>` and `#/board/<Name>` (the first page that
lists it) are the routes. Only frames in view mount, six at a time, so a large
page does not open every frame at once.

The frame posts the same messages as on the canvas: `ready` clears the loading veil, `error` shows
the message on the card, `navigate` moves the viewer to the linked board, and `open-url` opens
`https:`, `mailto:` and `tel:` links in a new tab.

## Limits

- The frames are ES modules, so serve the folder over HTTP (`npx serve dist/preview`,
  `python3 -m http.server --directory dist/preview`). Browsers block module scripts on `file://`.
- The viewer is read-only: no comments, approvals or variables. A board keeps its own handlers and
  form state, as on the canvas.
- A board that links to a name with no file shows a toast and stays where it is.

## Pull requests

`.github/workflows/preview.yml` runs the export on every pull request, uploads `dist/preview` as the
`design-preview-pr-<n>` artifact and puts the serving commands in the job summary. Reviewers
download the artifact, serve it and open `index.html`. A project that wants a link instead uses
[05](05-host-preview.md).

To deploy to GitHub Pages instead, build with `irsim export --out <pages-dir>` in the same job and
upload that folder with `actions/upload-pages-artifact`; the relative URLs need no base path.
