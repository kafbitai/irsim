# 03 · Static preview export

`irsim export` turns a design folder into a self-contained folder any static host can serve, so a
pull request can carry a preview that renders every board. It uses only Node builtins: no
`bun install`, no running canvas, no network. Only `--pictures` needs a browser.

```bash
irsim export [--design-dir <path>] [--out <dir>] [--title <text>] [--base <git ref>]
             [--pictures | --change-pictures] [--cache <dir>] [--jobs <n>] [--store <url>]
make preview [PROJECT=<path>] [OUT=<dir>]
```

`--out` defaults to `dist/preview` under the project root, `--title` to `irsim preview`. `--base`
adds what changed since a git ref, see [What changed](#what-changed). `--pictures` renders the
overview when the site is built, see [Pictures](#pictures). To host the folder, and to
get a link on every pull request, see [05](05-host-preview.md).

## Output

```
index.html                 the only file a browser asks for on each visit. It names the others
_headers                   noindex and the caching rules, read by Cloudflare Workers static assets and Pages
store/<hash>.<ext>         board sources, the board runtime, the viewer, the shared stylesheet with its fonts and images, pictures
site/<hash>.js             pages and board rectangles, read from canvas.json
site/<tree>/<hash>.htm     the page that renders a board, the one in ?board=<Board>
site/<tree>/shared/*       the files of <design>/shared, without hidden files and links
b/index.html               ?board=<Board> goes to the page that renders the board
changes.json               only with --base: the added, changed, renamed and removed boards, for tools
site/<hash>.json           only with --base: the same file, for the viewer
base/b/index.html          only with --base: ?board=<Board> goes to the old version of a board
.assetsignore              only with --store: keeps Wrangler from uploading store/
```

Every URL is relative, so the folder works at any mount path and behind any prefix.

## Caching

`<hash>` is the start of the SHA-256 of the file, so the same content has the same name in every export. `<tree>`
is a hash over all files of `shared/`. `_headers` sends `private, max-age=31536000, immutable` for `store/` and
`site/`, and `private, no-cache` for the rest. In Cloudflare Workers static assets, rules that match the same path
join their header values, so `/site/*` and `/store/*` use `! Cache-Control` (with a space after `!`) to detach the
value from `/*` before setting the new one, as documented in
[Workers static assets headers](https://developers.cloudflare.com/workers/static-assets/headers/). So a refresh asks
the server for `index.html` and nothing else, and a new export at the same address loads only what changed. Another
host needs the same two rules.

- **One edited board** gives a new source, a new frame page, a new `site/<hash>.js` and `index.html`.
- **One edited stylesheet** also gives a new stylesheet. The fonts and images it names keep their names.
- **Files of `shared/` that a board or a script names** are under `<tree>`, because a script can build such a name.
  They get a new address when any file of `shared/` changes.
- **The frame page has the extension `.htm`.** Cloudflare answers `/x.html` with a redirect to `/x`.
- **A deployment removes the files of the one before it.** A page that is still open then shows
  "This board did not load. This preview may have a newer version." on a board that it had not loaded yet. Cloudflare sends the
  `immutable` rule on a 404 too, so the viewer loads a missing page once more past the browser's copy, in case a
  later deployment has it again.

There is no service worker. It would save the one request that is left, and it would show the boards to somebody
who signed out. A board could also use it: the frames are on the host of the viewer and have no `sandbox`.

### One store for many sites

`--store https://files.example.com/` writes the same folder, and the site loads the files of `store/` from that
address. Without it nothing changes. It helps when each preview has its own address, because a browser keeps files by
address. Copy the content of `store/` there, and nothing else: the frame page, `shared/`, the data and
`changes.json` stay on the host of the preview. A script of a board runs on the host of its frame page, so the
frame page must never be in a store that many previews use.

What that host must do:

- Refuse a file when the first 32 characters of its SHA-256 are not its name, and never replace a file.
- Send `Access-Control-Allow-Origin: *`. A browser loads scripts and fonts from another host without cookies, so
  a host that asks for a login does not work. Anyone with the address of a file can then read it.
- Send `Content-Security-Policy: sandbox; default-src 'none'` and `X-Content-Type-Options: nosniff`, so an SVG file
  opened by itself runs no script.

## What the build does

- Reads `canvas.json` and creates it first when the design folder has none.
- Keeps boards that `canvas.json` does not list in an extra `Unsorted` page instead of dropping
  them, without writing `canvas.json`.
- Writes one frame page for all boards, with the source and the imports of each board by name. The page loads those
  sources and writes a document shaped like `GET /b/<board>`: the board's head with `./support.js` pointed at the
  runtime, an empty `<board>`, the canvas env, the root source in `<template id="irsim-root">` (escaped) and the
  imported boards in `#irsim-bundle`. A site of 1,401 boards is 3 MB in 1,420 files.
- Reports a missing import as `irsim: <Board> imports missing <Name>` and still writes the frame.
- Removes the previous `b/`, `base/`, `site/` and `store/` before writing, so deleted boards leave no stale file.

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
      "after": { "name": "Home", "title": "Home", "page": "main", "width": 1440, "height": 960, "frame": "b/?board=Home" }
    }
  ],
  "added": [{ "name": "New", "title": "New", "page": "main", "width": 1440, "height": 900, "frame": "b/?board=New" }],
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
boards with a change of their own. An image, font or other file of `shared/` that is no CSS or script
counts as a change of the board when the file of the board names it, and has `"own": true`. A board
that changed only through other files is in `reached`, under each file that changed it, and `count` counts it once. Files that reach the same
boards share an entry. Every such board is listed, also when it looks the same, because the command
compares files and not pictures. Its old version is at `base/b/?board=<Board>`.

Files outside the design folder, such as
the token files of the app, are not compared, because the boards do not read them.

The old frames run in the board runtime of the installed irsim, so a change of irsim itself is not
part of the comparison.

## Pictures

Without `--pictures`, the browser of the reader renders each board: the overview of a page starts a
live frame for every board in view. With it, `irsim export` renders each board once, and the overview
shows images. A board is always live, with its own clicks, forms and scrolling, when it is open, and on
the page from 50 % zoom.

```bash
irsim export --out dist/preview --pictures --cache .irsim-pictures
```

With `--base`, the boards of the changes view get a picture of both versions, up to 1,440 x 4,800 px. A card shows
the picture first, and the live board takes its place when somebody points at it, taps it, or chooses it with the
keyboard. `--change-pictures` makes only those pictures, so its time depends on the pull request and not on the
number of boards.

- **Browser.** It uses an installed Chrome, Chromium, Brave or Edge, found as the canvas finds one:
  `IRSIM_BROWSER`, then `PATH`, then the macOS application folders. Without one the command stops. It
  installs nothing. When the pictures are done the browser gets 3 seconds to close. Then all its processes
  are killed, so the command always ends.
- **At once.** `--jobs` boards render at the same time. The default is two for each CPU, at most one
  for each 600 MB of free memory after 1 GB is left alone, and at most 16. The limits of a container
  count.
- **Cache.** The cache names a picture by everything its frame loads: the board, the boards it imports, its
  props and size, all files of `shared/`, the runtime of irsim, the code of irsim that draws pictures and
  the main version of the browser. The same name is never rendered again, so only changed boards render,
  and the ones that import them. A cache from another version of irsim is safe to use.
  `--cache` is the folder that a CI job must keep between runs. Its default is
  `~/.cache/irsim/pictures`. A picture that no run used for 30 days is deleted.
- **What is not part of the name:** the date, and files the board loads from the network. A board that
  shows today's date keeps the date of its picture in the overview, and is right when it is open.
- **A board that fails** to become ready in 15 seconds gets a warning and no picture. Its live frame
  shows in the overview, and the site is still written.
- **Traffic.** Each board has a thumbnail of at most 240 x 800 px and a picture of at most 720 x 2,400 px.
  The viewer loads the thumbnails of the boards in view, and a picture only where the zoom is too close for
  the thumbnail and the page has stopped moving.
- A picture uses the fonts of the machine that builds the site, so a board that does not bring its own
  font can look different when it is open.

A change in `shared/` renders every board again. So does an irsim version that changes the board runtime,
the page around a board or the code that draws pictures. Another irsim version reuses the pictures.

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
page does not open every frame at once. Ctrl or Cmd with the wheel zooms at the pointer.

### Review of a pull request

With `--base` the site opens on what changed. The boards `HostedReview*` in `design/` draw this view.

- **Changes** (`#/changes`) shows every edited board, old next to new, and on a phone old above new. Both
  are live, or a picture until they are used when the site has [pictures](#pictures). A board that starts has an empty box of its size. **Compare** (`#/compare/<Board>`) puts them in the same place, with a switch (key B), a fade
  and a blink.
- **Edited / All affected** picks which boards count. Edited is the first choice: boards with a change of
  their own, and new, renamed and removed boards. All affected adds the ones in `reached`, under the file
  that changed them. The choice counts for the list, the changes and the outlines.
- **All boards** (`#/all`, `#/page/<id>`) is the canvas of a page. Changed boards have an outline, and the
  others look as they always do. It opens on the page with the most changed boards.
- **Search** (Ctrl or Cmd and K) finds any board by its title or file name, the changed ones first.
- When only a shared file changed, no board counts as edited. The page says so and offers all affected ones.
- Without `changes.json`, for example when a host blocks it, the plain viewer shows.

The frame posts the same messages as on the canvas: `ready` clears the loading veil, `error` shows
the message on the card, `navigate` moves the viewer to the linked board, and `open-url` opens
`https:`, `mailto:` and `tel:` links in a new tab. A frame opened in its own tab follows links to other
boards itself.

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
