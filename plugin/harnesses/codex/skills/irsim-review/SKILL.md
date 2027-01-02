---
name: irsim-review
description: Visual review of a board picture to find what a script cannot measure. Load it before drawing a board, and after design_canvas check is ok, before reporting.
---

# irsim review

Look at the picture of each board to find problems a script cannot measure. For a landing page, also read `landing-page.md`. For a right-to-left board, also read `rtl.md`.

## Order of authority

The user comes first, then the project's rules and tokens, then approved boards, then these rules, then general taste. Project skills override this skill. Accessibility findings are always reported.

## Before drawing

Write one line each: who uses the screen, what they came to do, the one main action, what can go wrong, and which existing components it uses.

## What to look for

**Focus and clutter**
- One main focus for each screen or section, and one main action stands out clearly above the rest.
- For a list, name the piece of data that needs action. It is the first thing your eye hits in the card.
- Data that most people do not need at first goes behind a tab, a hover, an expand or a detail view. What a hover shows is also reachable by touch.
- Space between groups is visibly larger than space inside them. Use space before lines, and lines before boxes.
- Each decoration carries information, or it goes. This includes icons, badges, lines and gradients.
- One style has one meaning. A badge for a type and a badge for a problem do not look the same in the picture.
- Actions that repeat on every card move to the detail view or a menu, except the one people came for.
- On a phone screen, count the whole cards visible on the first screen. Fewer than two needs a reason.

**Small defects**
- Every line between elements starts at one element and ends at another, never in empty space.
- A highlight has visible space at its sides, and still looks right when the text wraps across lines.
- Cards side by side end at the same height, and their action buttons sit on one line.
- On a narrow screen, a text block never shares a row with a wide button (creating wrapped lines beside empty space); lower the grade when it does, even from a picture alone.
- On a narrow screen (430 px or less), a top bar, tab bar, bottom navigation, or toolbar must not wrap, truncate, overlap, or crowd labeled controls; lower the grade when it does, even from a picture alone.
- On a phone (430 px or less), check for sideways page scroll, wrapped 1 to 3 word badges/chips/pills/tabs/buttons, fixed or sticky bars covering text or controls at the start or end of scroll, small controls (< 44 px) packed closer than 8 px (outside segmented controls or joined button groups), and readable text under 12 px.
- Rows of one card or list start on the same leading edge unless an icon, avatar, checkbox, or indent explains the inset; lower the grade for a ragged inset, even from a picture alone.
- Do not place a short single-line label vertically centered beside a visibly taller multi-line box (such as a status card or picker box in a narrow sidebar). Stack the label above the full-width box so adjacent elements share one leading alignment rail, height feels proportional, and visual processing stays low. Lower the grade when an inline label pushes a taller box off the container's shared rail.
- A bar with rounded corners, such as a save bar or footer, does not stick to the viewport. It sits in the page flow and has a shadow; a sticky bottom bar is full-width and flush with no outer radius. Lower the grade for a rounded sticky bar, even from a picture alone.
- Every control that can be clicked looks clickable in the picture, without hovering over it.
- A box near a rounded corner follows it: outer radius = inner radius + the space between them, when that space is 24 px or less.
- Body text is about 60 to 75 characters per line with a line height of 1.5 to 1.6.

**Data and states**
- Look at the board with the worst data, and at empty, loading, error and no permission states.
- A changed number or label does not push or shift what sits beside it.
- On a phone or narrow board (480 px or less), check whether each number can be read without looking back at a detached header row or elsewhere on the screen. Challenge crowded cards that pack 6 or more unlabeled figures into one row with no visual priority; prefer 2–3 key figures with inline labels, a detail view for the rest, or a horizontal scroller.
- Timers, prices and number columns use tabular numerals (`font-variant-numeric: tabular-nums`), so digits line up and do not move when the value changes. Read the source.
- An invalid field shows its error next to the field, and the field points to it with `aria-describedby`. Read the source for the link.
- For each percentage, count, time and "Done", name where the product gets it. Remove it when there is no source.
- When a state changes without a click, read the source for a `role="status"` region that is always there. When a result replaces a pressed button, check where the focus goes.

**Copy**
- Every button says what it does. An error says what happened and how to fix it. One name is used for each thing.
- No invented customers, numbers or claims appear in the copy.

**Accessibility** (WCAG 2.2 level A and AA; read the source too)

The check measures text contrast, control names, valid ARIA, target size and visible focus. It cannot tell whether a name is true, an order makes sense or a message is clear, so look for these:
- Alt text and icon names say what the picture means here, not what it looks like. A decorative picture has `alt=""`, and a decorative icon has `aria-hidden="true"`. (1.1.1)
- The source order is the reading order. Read the texts of the source from top to bottom: each one makes sense after the one before it, and `order`, `row-reverse` or absolute positions do not change the meaning. (1.3.2)
- Color is never the only sign. In grayscale, each status, error, link inside text, selected item and chart series still has a word, an icon, an underline or a shape. (1.4.1)
- Icons, field borders, focus rings and chart marks that a person needs have at least 3:1 contrast with the color beside them. (1.4.11)
- Text on a picture or gradient is readable at its worst spot. The check counts these texts as "not measured". (1.4.3)
- Headings and field labels name their content. A placeholder is not the only label. (2.4.6, 3.3.2)
- Everything a drag, swipe or pinch does can also be done with single taps or clicks. Normal page or list scrolling does not count. (2.5.1, 2.5.7)
- An error names the field in words and says how to fix it. (3.3.1, 3.3.3)
- A flow does not ask twice for the same information, and a login allows paste and password managers. (3.3.7, 3.3.8)
- A message that appears without moving focus, such as "Saved", a result count or a loading state, is in an element with `role="status"`, or `role="alert"` when it is an error that needs action now. (4.1.3)
- A native element comes first. A custom tab list, menu, combobox or dialog has the roles, states and keys of its pattern in the [ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/patterns/).
- The words are plain and the steps are short. An abbreviation or a term of the product is explained where it first appears. (good practice, above level AA)

Report what was looked at and what was not. A board that passes the check has no automated findings. Never call it "accessible" or "WCAG compliant": that needs a person with a keyboard and a screen reader, in the real app.

**Motion** (only when a board moves; read its source too)
- Check whether it needs to move. Frequent actions and keyboard actions get no motion.
- The swap test: if another product would use the same animation unchanged, it says nothing about this one and goes.
- The still frame test: stop it at the start, the middle and the end. Each frame makes sense, and nothing important is missing.
- A second click starts from where the element is now. It does not wait, jump or start again from zero.
- With reduced motion, nothing moves across the screen, and the change is still visible.
- Cover the animation. The label still says what the agent does, and whether it waits for the person.
- Count what moves. Each loop belongs to one thing that runs now, and all live agent work uses the same indicator.

## The review step

Run this after `design_canvas check` reports `ok`:

1. Open the picture of each changed board, light and dark, at each width and with the worst data.
2. Answer each question with a place in the picture as evidence:
   - What do I see first?
   - What needs action?
   - What can go?
   - What looks the same and means something different?
   - What would a person misread?
   - Can each number be read without looking elsewhere (detached header, legend, or another row)?
   - What is lost without color, without a mouse, or when the source is read aloud from top to bottom?
3. Fix at most three problems, the ones that hurt most. Check again.
4. Report what was fixed, each note with an answer, each exception, and what was not looked at.

When the user corrects the same thing twice, propose a project rule for `design/rules.json`.
