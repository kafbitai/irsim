# Right-to-left checklist

Read this only for a right-to-left board.

## What scripts check automatically

- `rtl-side` (lint warning): flags physical left/right CSS (`margin-left`, `margin-right`, `padding-left`, `padding-right`, asymmetric `border-left*`/`border-right*`, `left`/`right`, `text-align: left`/`right`) and Tailwind classes (`ml-*`, `mr-*`, `pl-*`, `pr-*`, `text-left`, `text-right`) on RTL boards. Use logical equivalents (`margin-inline-start/end`, `padding-inline-start/end`, `border-inline-start/end`, `inset-inline-start/end`, `text-align: start/end`, `ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `text-end`).
- `rtl-text` (page check warning): flags positive `letter-spacing` on Arabic text, `text-align: left` on Arabic text blocks, and missing `dir="rtl"` or `lang="ar"` when Arabic is the board's primary script.
- Quiet regions: both checks skip `dir="ltr"`, `<code>`, `<pre>`, `role="img"`, `<svg>`, `.map`, and anything marked with `data-rtl-keep`. Centered `left: 50%` and symmetric pairs (such as `left: 0; right: 0` or equal left and right spacing) are also skipped.

## What to review by judgement

- **Mirror directional icons only**: back and forward arrows, chevrons, send icons, sidebars, breadcrumbs, and progress bars flip horizontally in RTL so they move right to left.
- **Keep non-directional icons as drawn**: media controls (play, pause, fast-forward), clocks, logos, search magnifying glasses, and checkmarks do not mirror.
- **Preserve LTR order inside mixed BiDi text**: wrap phone numbers, codes, IDs, email addresses, and URLs in `dir="ltr"` or `<bdi>` inside Arabic sentences. Use `dir="auto"` or `<bdi>` when mixing Arabic and English phrases so punctuation and word order stay intact.
- **Keep numerals and clock formats consistent**: pick one digit system (Western `0-9` or Eastern Arabic `٠-٩`) and one clock format (12-hour or 24-hour) per screen.
