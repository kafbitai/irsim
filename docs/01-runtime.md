# 01 · Board runtime

What `apps/design/public/runtime/` must do, read off the 181 boards themselves. It replaces
the `./support.js` Claude's canvas serves; that file is not in this repository.

## File anatomy

```html
<!doctype html>
<html lang="ar" dir="rtl"><head>
  <title>…</title><script src="./support.js"></script>
</head><body>
<board>
  <helmet><!-- <link>, <style> that belong in the head --></helmet>
  <!-- template -->
</board>
<script type="text/x-board" data-props='{"label":{"editor":"text","default":"…"},"$preview":{"width":1440,"height":900}}'>
class Component extends BoardLogic { renderVals() { … } }
</script>
</body></html>
```

The legacy forms `x-dc`, `dc-import`, `text/x-dc`, `data-dc-script`, `DCLogic` and `.dc.html` are still read (with a one-time console deprecation warning in the runtime) and `irsim lint --fix` rewrites them to the current form. `--fix` rewrites a script type only when it is spelled `type="text/x-dc" data-dc-script`, and keeps any other spelling, because a rewrite would change the board hash.

- `board` and `helmet` are wrappers, not elements: their children move to the body and the
  head. Everything else in the template is rendered as written.
- `data-props` describes the props. An entry is either `{editor, default, options}` or
  `{editor: null}`, which means the prop has no default and is only ever passed by a parent.
  `$preview` (`{width, height}`) is the frame size, not a prop. `editor` is design-time
  metadata: it is not part of the value.
- The script always declares `class Component extends BoardLogic` and returns an object from
  `renderVals()`. Template holes resolve against that object only.
- The board's own `data-props` defaults are the root props. `?` overrides come from the
  canvas env (none in v1).

## Holes

A hole is `{{a.b.c}}`; 0 of the 5,000+ holes contain an operator, a call or a literal, so a
dotted lookup is the whole language.

| Where the hole is | Rule |
| --- | --- |
| The whole attribute value (`value="{{label}}"`, `disabled="{{yes}}"`) | The raw value, not a string: `false` omits the attribute, `true` sets `""`, an `aria-*` attribute gets `"true"` or `"false"`, an object/array is kept as the prop value |
| A mixed attribute (`style="width: {{w}}; color: {{c}}"`) | Interpolated, each value stringified |
| A text node (`<span>{{label}}</span>`) | Interpolated; `null`/`undefined` render as the empty string |

A `false` ARIA state is in the document, so style it by value (`[aria-current="true"]`). A selector such as `[aria-current]` also matches `aria-current="false"`.

## Tags

| Tag | Behaviour |
| --- | --- |
| `sc-if value="{{x}}"` | Renders children when `x` is truthy. No `else`. 767 uses |
| `sc-for list="{{xs}}" as="a"` | Renders children per item, `a` in scope; also `{{$index}}`. 442 uses |
| `import name="Sidebar" …` | Mounts `design/Sidebar.html` as a child component. Every other attribute is a prop; `hint-size` and `hint-placeholder-*` are canvas hints and are dropped. 640 uses, always a paired tag, always empty content |

`import` resolves a sibling file: `name` → `<name>.html`, whatever the importer. The legacy name
`<name>.dc.html` is still read when no `<name>.html` board exists. The import graph has a maximum depth of 18 (`UIKit`). A missing target renders a visible marker
and reports the board and the name.

## Props of an imported component

The child's `data-props` defaults are applied first, then the attributes from the import
override them. A raw value keeps its type. A string is coerced by the declared type: a
boolean default parses `"true"`/`"false"`, a numeric default goes through `Number`, anything
else stays a string. This is what keeps `disabled="{{no}}"` from becoming the string
`"false"`. HTML lowercases attribute names, so a camelCase prop is written with hyphens:
`empty-text="x"` is the prop `emptyText`. `<import>` reads `name`, `hint-size` and
`hint-placeholder-*` itself, so `board-prop-reserved` rejects the props `name`, `hintSize` and
`hintPlaceholder<Something>`. Every other name reaches the child, HTML attribute names included.

## Logic

`BoardLogic` provides exactly three members: `this.props`, `this.state`, `this.setState(next)`.
The boards add their own fields (`this.raf`, `this.embla`, `this.audio`) and their own helper
methods; nothing else is inherited.

- `constructor(props)` is optional (66 boards have one) and calls `super(props)`.
- `renderVals()` is called on every render and returns the template scope.
- `setState` merges into `state`, then re-renders that component subtree (`componentDidUpdate`).
- `componentWillUnmount()` runs when a rendered subtree is discarded.
- `ref="{{fn}}"` calls `fn(element)` after mount; 3 uses, all for measuring.
- `onClick`, `onChange`, `onInput`, `onKeyDown`, `onPointerDown/Move/Up/Cancel`,
  `onMouseEnter/Leave`, `onFocus`, `onBlur`, `onScroll`, `onDoubleClick` bind the function in
  the scope. `onClick="{{fn}}"` is the common form.

Re-render reuses a child instance when its import position and props are unchanged, so a
parent `setState` does not reset an imported table's column widths or an open menu. A child
whose props changed is re-rendered in place, not remounted.

## Environment

`window.__CANVAS_ENV__` is injected before the runtime:

```json
{
  "board": "Leads",
  "locale": "ar",
  "rev": 12,
  "tokens": { "#14161a": "#14161a", "#e4e4e0": "#d0d0c8" },
  "strings": { "العملاء": "properties.leads.title" },
  "values": { "ar": { "properties.leads.title": "العملاء" }, "en": { "properties.leads.title": "Leads" } }
}
```

1. **Tokens** replace on the board source before parsing: every key hex, case-insensitive,
   whole match, so a change reaches `<style>`, inline `style` and a component's JS colour
   arrays alike. Radius and font size are replaced by property-scoped patterns
   (`border-radius: 14px`, `font-size: 12px`), never by bare `14px`.
2. **Strings** replace on the rendered DOM: a text node whose trimmed value equals a bound
   Arabic literal, or an attribute value that equals one, becomes `values[locale][key]`.
   Attribute names `class`, `id`, `style` and `d` are skipped. An unmapped literal stays as it
   is and is counted.
3. `lang` and `dir` on `<html>` become the env's locale and direction; a hole-driven
   `dir="{{dir}}"` already follows the component's own props.
4. When the locale is `ar`, every `values.ar[key]` is the literal itself, so AR is a no-op
   that also proves the mapping.

The runtime posts `{type:'ready'|'error'|'strings', board, details}` to `parent`; the canvas
uses `ready` to stop the loading skeleton and `strings` to fill the coverage panel.

## What a board can reach

A board is code, and it may come from someone else. The canvas shows it in a frame with `sandbox="allow-scripts"` and without `allow-same-origin`, and `/b/<Board>` answers with a `Content-Security-Policy: sandbox` header, so a board has an origin of its own in a frame, in a tab and in a check.

- A board cannot read the canvas, its storage or the source of other boards, and it cannot call the API. `src/proxy.ts` refuses requests from the origin `null` and from other websites.
- The canvas and a board talk through messages only. The canvas sends `comment-mode`, `pick-look`, `touch`, `pinch-mode`, `pinch-reset`, `measure`, `scroll-to` and `storage`, and accepts a message only from the window of one of its frames.
- `design_canvas check` sends `set-theme` with `light` or `dark`. The runtime mounts the board again in that theme and answers `theme-set`.
- `localStorage` and `sessionStorage` work as before for the board. `runtime/prelude.js` keeps the values, the canvas saves them in one entry that all boards share, and `document.cookie` and storage in a board opened in its own tab last until it closes. There is no IndexedDB.
- Files of `shared/` can be loaded as modules, fonts and with `fetch`. An SVG file used with `<use href="./shared/icons.svg#name">` does not load, because the browser allows it only from the same origin: put the symbol in the board.

## Shared folder

`<design>/shared/` holds files that every board frame can use.
The name is fixed and there is no config.

1. Every `*.css` file, in path order, is injected as one `<style data-irsim-shared>` right after the opening `<head>` tag of each frame.
   A `url()` that is relative to the stylesheet and names a file of the folder is rewritten, so `url(./fonts/a.woff2)` in `shared/type.css` loads `shared/fonts/a.woff2`.
   `url(./shared/fonts/a.woff2)` also works, but only in the injected style, not when a board loads the file with `<link>`.
   A board needs no `<link>` to these files.
2. Every `*.js` and `*.mjs` file is loaded with `import()` before the boards render.
   The module namespace reaches each board script as `shared.<name>`.
   The name is the camelCase of the path without its extension, split on `/`, `-`, `_` and `.`.
   `table-sort.js` becomes `shared.tableSort` and `ui/format.js` becomes `shared.uiFormat`.
   A module that fails to load is reported as a `shared` problem and skipped.
3. Any other file is served at `/b/shared/<path>`, so a board references it as `./shared/<path>`.
4. Files and folders whose name starts with `.` are ignored.
5. A change in the folder reloads every open frame and refreshes every thumbnail.
6. `irsim export` copies the folder to `site/<tree>/shared`, writes the stylesheet to `store/<hash>.css` (or `site/<tree>/<hash>.css` when it has relative references that cannot move) and loads the same modules.

## Sections

`canvas.json` can group a page's boards in `sections`.
Each section has an `id` and a `title`.
An optional `parent` names the `id` of another section, and sections nest at most 3 levels.
An optional `color` is one of `gray` (the default), `blue`, `green`, `amber`, `purple` and `red`.
A board's `section` names its innermost section.
A section can also store its area as `x`, `y`, `width` and `height` (all four, in canvas units), which the canvas writes when the user resizes or moves it.
Without them the section fits its boards. The drawn area always holds its boards and sub-sections, so a stored area can only be larger than that fit.

## Play

A board whose own markup binds an `onX` handler or links to another board is a prototype: it
gets a blue dot and a Play chip (Play on canvas, Play full screen). `"interactive": true|false` on
the board's entry in `canvas.json` overrides that guess. The toolbar's Play menu lists every board
of the page, prototypes first, and plays the pick full screen. `/p/<page>?board=<B>&play=canvas|full`
opens a board already playing.

In full screen play, a web page fills the window and scrolls like a site; every other board keeps
its size and scrolls when it is larger than the window. `"expand": "fill"` on the board's entry in `canvas.json` makes it a
page, and any other `expand` value does not. Without `expand`, a board at least 1024 px wide whose
root element (the first one after `<helmet>`) has no `width: <n>px` in its inline style is a page.

On the canvas, `"device"` on the board's entry in `canvas.json` (`"phone"`, `"tablet"` or `"none"`)
controls whether the frame is drawn inside a device body. The body is drawn outside the board's
width and height, so the board's own viewport size and media queries stay unchanged. When `"device"`
is omitted, a board matching a phone preset (390 x 844 or 430 x 932 in either orientation) or a
common phone width (360, 375, 390, 393, 402, 412, 414, 428, 430 or 440) with a height of at
least 1.6 times the width gets a phone body, a board
matching a tablet preset (768 x 1024, 820 x 1180, 834 x 1194 or 1024 x 1366 in either orientation)
gets a tablet body, and any other board gets none.

Inside a played board, `<a href="Cart.html">` (relative, or from the root as
`/sub/Cart.html`) moves Play to `Cart`: in place on the canvas, or in the full screen view. A
board on another page opens on that page. `href="#id"` scrolls inside the board, and an `https:`,
`mailto:` or `tel:` link opens a new tab. Each board keeps its own `state`. Esc, Stop or "Back to
canvas" ends Play.

Every board has a full screen Play view, whether or not it is a prototype. Its header picks the
viewport the board lays out for, so the board's media queries answer to it: Fit window, Phone
390 x 844, Large phone 430 x 932, Tablet 768 x 1024, Laptop 1280 x 800, Desktop 1440 x 900, Board
size, or Responsive, where the edges of the frame are dragged and the width and height boxes accept
a size from 200 to 20000. Rotate swaps width and height. The board is shown at 100% and a board
larger than the stage scrolls inside it; the zoom menu next to the percentage switches to Fit width
(the width fills the stage) or Contain (the whole board shrinks to fit). The choices are kept in the
browser. The
Comment button (or C) picks an element in the frame. The comment stores a `view` with the viewport
size, its preset and the scroll position of the frame. A comment card with a `view` shows the
viewport as a dim icon and text, and shows "Viewing at ..." while Play is at that size. Clicking such a card on
the canvas opens the board in Play at the stored viewport and scrolls to the element. Esc leaves
comment mode first, then ends Play.

## Touch simulation

In Play (full screen on a touch preset or Touch on, and on the canvas for phone, tablet and fold
devices), `touch.js` and `touch-physics.js` put a transparent fixed shield over the board document
and turn desktop mouse input into phone-like gestures:

- **Simulated:**
  - Hover is suppressed while the mouse moves without a press (no CSS `:hover`, `title` tooltips,
    `mouseenter`, `mouseover` or `pointermove` on the board).
  - Press dispatches `pointerdown` (`pointerType: "touch"`, `isPrimary: true`) and `touchstart` to
    the element beneath the shield via `elementsFromPoint`.
  - Tap (under 10 px movement, under 500 ms) dispatches `pointerup`, `touchend`, mouse events,
    focus, and `click`, opening `<select>` with `showPicker()` and cutting a hole in the shield
    over a focused text field so caret, selection and keyboard work. Range inputs update from drag.
  - Drag past 10 px locks to the dominant axis, cancels the press (`pointercancel`, `touchcancel`),
    scrolls the innermost container with room (including RTL) without chaining to an outer scroller
    during the same gesture, and respects `preventDefault()` on `touchstart`/`touchmove` and CSS
    `touch-action`.
  - Release continues scrolling with exponential momentum (velocity from the last 100 ms, decay
    time constant 325 ms, stopping under 0.02 px/ms). A new press stops momentum without clicking.
    `scroll-snap` containers stop momentum so the browser snaps.
  - Reaching the edge of the page shows a soft fading glow without shifting layout. With
    `prefers-reduced-motion: reduce`, momentum and glow are disabled.
  - Long press (500 ms) dispatches `contextmenu` without a click. Two taps within 300 ms also
    dispatch `dblclick`.
  - Pinch zoom (via the Pinch button or Alt+drag) places two contact points, dispatches two
    pointer events (`pointerId: 1` and `2`) and a two-touch `TouchEvent`, respects
    `preventDefault()` and CSS `touch-action` without `pinch-zoom`, ignores
    `user-scalable=no`, and scales `document.documentElement` between 100% and 400% around the
    midpoint while keeping pinch handles unscaled in the top layer. Dragging while zoomed pans.
  - Pull to refresh drags down at the top of the root scroller, shows the indicator, and posts
    `pull-refresh` past 80 px to reload only the preview iframe. It is disabled for
    `overscroll-behavior-y: contain|none`, inside nested scrollers, in comment mode, and when a
    text field has unsaved edits.
  - Real touch input (`pointerType: "touch"`) drops the shield so native touch goes straight through.
  - Comment mode passes `drag: false` so `pick.js` keeps receiving real pointer and mouse events.
- **Not simulated:**
  - Media queries `(hover: none)` and `(pointer: coarse)` still report the host desktop browser.
  - `navigator.userAgent` and `devicePixelRatio` are unchanged.
  - Synthetic pointer, touch and mouse events have `isTrusted: false`.
  - Pinch zoom uses CSS `transform` rather than native browser zoom, so `window.visualViewport.scale`
    remains `1` and `position: fixed` board elements scale with the document.

## Limits, deliberately

- No `else` branch, no expression language, no host component protocol beyond the five tags.
- `rgba()` shadows and `1px` borders are not variables.
- The board is read-only: a click runs the board's own handlers, and a form control changes
  its own DOM state, but nothing is persisted.
- External requests the boards make on their own (the Embla CDN script in `Motion`) are
  allowed; an offline machine loses the carousel and nothing else.
