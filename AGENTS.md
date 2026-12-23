# irsim agent rules

## The canvas app has boards

`design/` holds boards that draw the irsim canvas app itself, on two pages.
The page `canvas-app` (`/p/canvas-app`) holds the app screens and their parts.
The page `canvas-system` (`/p/canvas-system`) holds the `UpdateNotice*` and `CanvasSettings*` state boards, except `CanvasAppSettings`, which stays on `canvas-app`.
The boards and the app in `app/src/canvas/` must show the same thing.
A change to one updates the other in the same pull request.
The page `cloud` (`/p/cloud`) holds the `Cloud*` boards, the design of the hosted cloud workspace.
That product has no app code in this repository yet, so those boards have no row in the table below and no app file to match.

| App source | Board |
|---|---|
| `canvas/sidebar.tsx` | `CanvasSidebar`, `CanvasSidebarSections`, `CanvasSidebarGroups`, `CanvasSidebarSectionsCollapsed`, `CanvasSidebarGroupMenu`, `CanvasSidebarPageMenu`, `CanvasSidebarFrameMenu`, `CanvasSidebarSectionMenu`, `CanvasSidebarIconPicker`, `CanvasSidebarChanged` (the All and Changed tabs, prop `filter`; Changed and New on each board row), `CanvasSidebarChangedNone` (prop `review`: no changed boards), `CanvasSidebarHoverFrame` and `CanvasSidebarHoverSection` (the focus button on a row, and the Arrange button on a section row, which arranges at once, shown on hover; prop `hover`) |
| `canvas/page-index.tsx` | `CanvasPages`, `CanvasPagesGroups`, `CanvasPagesDrag`, `CanvasPagesEmpty` (the prompt box and, in the top bar row, the agent session), `CanvasPagesEmptyDraft`, `CanvasPagesEmptyNoSession` (Send disabled), `CanvasPagesGroupMenu`, `CanvasPagesPageMenu`, `CanvasPagesRenaming`, `CanvasPagesIconPicker` |
| `canvas/page-groups.ts`, `canvas/use-page-groups.ts` | `CanvasPagesGroups`, `CanvasPagesDrag`, `CanvasSidebarGroups`, `CanvasSidebarGroupMenu`, `CanvasPagesGroupMenu` |
| `canvas/inspector.tsx`, `canvas/approvals/approve-box.tsx` | `CanvasInspector` (prop `device` for the Device select, mode `none` for nothing selected, prop `collapsed` for the 44 px rail with the Show inspector button; the agent composer is docked at its bottom in every mode; Device and Size sit above the Details accordion), `CanvasInspectorNone` (mode `none`), `CanvasInspectorMulti`, `CanvasInspectorImports`, `CanvasInspectorImportsExpanded`, `CanvasInspectorMultiShared` (all selected boards in one section, with Delete section), `CanvasInspectorMultiMenu` (the Section menu), `CanvasArrange`, `CanvasArrangeGrid`, `CanvasArrangeWrap` (the Arrange modal: row, column, wrap, grid; prop `tidy`; opened from Arrange as… in the section menu, not from the inspector) |
| `canvas/variants/variants-box.tsx` | `CanvasInspector` (mode `variant`), `CanvasInspectorVariant`; variants are generated from the composer Options (`CanvasComposerOptions`) |
| `canvas/composer.tsx`, `canvas/scope-names.tsx` (the scope chip, shared with the prompt threads) | `CanvasComposer`, `CanvasComposerTyped`, `CanvasComposerScoped`, `CanvasComposerImages`, `CanvasComposerOptions` (Generate variants), `CanvasComposerNoSession`, `CanvasComposerLimit`, `CanvasComposerLimitUnknown`, `CanvasComposerLimitDark` (the usage limit line; prop `limit`), `CanvasComposerCompact`, `CanvasComposerNarrow`, `CanvasComposerNarrowDark` and `CanvasComposerNarrowNoSession` (in the right sidebar), `CanvasComposerRtl` (Arabic board names and prompt), `CanvasComposerPhone`, `CanvasComposerCompactPhone` (props `size`, `narrow`, `scope`, `target`, and `note` to hide the no session line where the session row already says it; the variables `--cp-btn` and `--cp-font` make the controls 44 px and the text 16 px on a phone), and its place in `CanvasPages` (hero and slim bar), `CanvasInspector` (docked at the bottom of the right sidebar, shown with nothing selected too) and `CanvasThread` (docked above the session row; not in the play view) |
| `canvas/top-bar.tsx` | `CanvasTopBar` (the Approve all and build button; the More menu is `CanvasTopBarMore`), `CanvasTopBarIdle`, `CanvasTopBarMoreNoSession` (Arrange page enabled and Reorganize frames with agent disabled with no session), prop `boards` (`none`: Arrange page disabled on an empty page), `CanvasAppMobileMore` (the menu on a phone) |
| `canvas/toolbar.tsx` | `CanvasToolbar`, `CanvasToolbarComment` |
| `canvas/thumb.tsx`, `canvas/thumb-model.ts`, `canvas/use-thumbs.ts` | `CanvasFramePending`, `CanvasFrameFailed` and the `CanvasFrameFailed*` boards, `CanvasFrameThumbnail`, `CanvasZoomBarQueued` (the count) |
| `canvas/view-controls.tsx`, `canvas/minimap.tsx` | `CanvasZoomBar`, `CanvasZoomBarMenu`, `CanvasZoomBarQueued` (prop `queued`: the count of thumbnails that are rendering) |
| `canvas/settings-dialog.tsx` (its entry in the More menu of the top bar) | `CanvasTopBarMore` |
| `canvas/page-index.tsx` (its Settings button) | `CanvasPages` |
| `canvas/design-system/*.tsx` | `CanvasDesignSystem` (props `tab`, `state`, `modal`, `form`, `selected`, `toast`, and `rules` for the open list of boards that break a rule) and its state boards: tabs `CanvasDesignSystemDuplicates`, `Rules`, `Skills`; states `Empty`, `Loading`, `LoadError`, `NoMatch`, `Unused`, `DuplicatesNone`, `DuplicatesNoSelection`, `DuplicatesIgnored`, `DuplicatesNoSession`, `DuplicatesSent`, `RulesEmpty`, `RulesBoards` (the boards that break a rule), `RuleDeleted`, `SkillRemoved`; dialogs `NewComponent`, `NewComponentError`, `Sections`, `AddRule`, `AddRuleError`, `EditRule`, `ImportSkill`, `ImportSkillBlank`, `ImportSkillFinding`, `ImportSkillPaste`, `ImportSkillError`, `ReadSkill`; narrow windows `Mobile`, `MobileDetail`, `MobileDuplicates`, `MobileRules`, `MobileRulesBoards`, `MobileSkills`, `Tablet`; the `*Dark` boards; `CanvasDesignSystemPreview` (the sample elements in the previews) |
| `canvas/focus-bar.tsx` | `CanvasFocusBar` |
| `canvas/toast.tsx` | `CanvasToast` (prop `action` for the buttons: `undo`, `kept` for Show and Move back; prop `detail` for the second line; prop `narrow` puts Show and Move back below the text on a phone), `CanvasToastArranged`, `CanvasToastArrangedHand`, `CanvasToastArrangedSection`, `CanvasToastArrangedNeighbours`, `CanvasToastArrangeNone` and, for the message about boards kept against an outside write (`KeptToast`, with `canvas/kept-message.ts` for its texts and `canvas/use-kept.ts` for when it shows), `CanvasToastKept`, `CanvasToastKeptSeveral`, `CanvasToastKeptRepeat`, `CanvasToastKeptResized`, `CanvasToastKeptLong`, `CanvasToastKeptAccepted`, `CanvasToastKeptArranged`, `CanvasToastKeptChanges` (place and size), `CanvasToastKeptStays` (Move back on a board that changed since), `CanvasToastKeptDark`, `CanvasAppKept`, `CanvasAppKeptDark`, `CanvasAppKeptSeveral`, `CanvasAppMobileKept`, `CanvasAppMobileKeptDark` |
| `canvas/arrange-result.ts` and the Arrange page and Arrange section actions in `canvas/page-canvas.tsx` | `CanvasAppArrangeBefore`, `CanvasAppArranged`, `CanvasAppArrangeUndone`, `CanvasAppArrangeNone`, `CanvasAppMobileArranged` (the toast above the toolbar on a phone) |
| `canvas/search-dialog.tsx` | `CanvasSearch`, `CanvasSearchRecent`, `CanvasSearchEmpty` |
| `canvas/search-dialog.tsx` (its search field in the top bar) | `CanvasTopBar` |
| `canvas/section-layer.tsx` | `CanvasSection`, `CanvasSectionHover`, `CanvasSectionRenaming`, `CanvasSectionNested`, `CanvasSectionNestedFar` (section labels paint above frame titles, the parent label above sub-section labels, and the label is smaller when zoomed out), `CanvasSectionSelected`, `CanvasSectionDrop`, `CanvasSectionVariants` |
| `canvas/compare-view.tsx` | `CanvasCompare` (prop `error` for the Choose failure banner, prop `confirm` for the Choose and Keep original confirmation; Discard variants opens the Keep original one), `CanvasCompareNarrow`, `CanvasCompareError`, `CanvasCompareConfirm`, `CanvasCompareGenerating` (prop `unchanged`: an aura around each variant the agent has not changed yet) |
| `canvas/marquee.tsx`, `canvas/history.ts` | `CanvasAppMarquee`, `CanvasAppMultiSelected`, `CanvasAppUndoToast` |
| `canvas/comments/thread-panel.tsx`, `canvas/comments/comment-card.tsx`, `canvas/comments/prompt-parts.tsx`, `canvas/comments/comment-actions.tsx`, `canvas/comments/limit.ts` (the usage limit texts, for the session row and the composer too) | `CanvasThread` (Resolved is pinned to the bottom of the panel and scrolls on its own when open), `CanvasPromptThread` (one prompt sent from the composer; props `status`, `open`, `session`, `limit`) and its place in the panel (prop `prompts`): `CanvasThreadPromptQueued`, `CanvasThreadPromptDelivered`, `CanvasThreadPromptReplied`, `CanvasThreadPromptRepliedDark`, `CanvasThreadPromptLimit`, `CanvasThreadPromptLimitDark`, `CanvasThreadPromptFailed`, `CanvasThreadPromptFailedDark`, `CanvasThreadPromptResolved`, `CanvasThreadPromptResolvedDark`, `CanvasAppMobileThreadPrompt`, `CanvasAppMobileThreadResolved`; `CanvasThreadResolved`, `CanvasThreadEmpty`, `CanvasThreadViewing`, `CanvasThreadSessions`, `CanvasThreadResolveMenu` (the Reply split button with Resolve and Approve and build in its menu, and the check button left of it that resolves the thread), `CanvasThreadNoSession` (Send and the draft send button disabled), `CanvasThreadNoTarget` (the comment session picker with no session, Approve and build disabled), `CanvasThreadReplyImages` (pasted images in the reply box, a sent reply with an image; prop `attach` for the Attach images button), `CanvasThreadLimit`, `CanvasThreadLimitUnknown`, `CanvasThreadLimitDark`, `CanvasAppMobileThreadLimit` and `CanvasAppMobileThreadLimitDark` (a comment that stays Queued because the agent reached its usage limit; prop `limit`) |
| `canvas/comments/comment-form.tsx` | `CanvasCommentForm` (prop `send` for the Send to the active agent checkbox; the card is a container, so a narrow card drops the shortcut hints from the buttons and the footer wraps), `CanvasCommentFormVariants`, `CanvasCommentFormAutoSend`, `CanvasCommentFormAutoSendNone` (the checkbox disabled with no session), `CanvasCommentFormNarrow` (a 260 px card) |
| `canvas/comments/session-row.tsx`, `canvas/comments/use-session.ts` | `CanvasSession`, `CanvasSessionSeveral`, `CanvasSessionOneOpen` (the menu opens with a single session), `CanvasSessionPick`, `CanvasSessionNone`, `CanvasSessionLimit`, `CanvasSessionLimitUnknown`, `CanvasSessionLimitSeveral`, `CanvasSessionLimitCompact` and `CanvasSessionLimitDark` (the agent reached its usage limit; prop `limit`: `reset` with the reset time, `unknown` without one), and its place in `CanvasTopBar` and `CanvasThread` |
| `canvas/play-view.tsx` | `CanvasPlayView` (prop `touch`: `auto`, `on`, `off`) and the `CanvasPlayView*` state boards (`Fit`, `Menu`, `Responsive`, `Commenting`, `ZoomMenu`, `Tall`, `Contain`, `Touch`, `TouchOff`, `TouchResponsive`) |
| `canvas/viewport-bar.tsx` | `CanvasPlayView` (its header) |
| `canvas/frame.tsx`, `canvas/overlay.tsx` | `CanvasFrame` and the `CanvasFrame*` state boards, among them `CanvasFrameCommentingTitle` for the frame title in comment mode, `CanvasFrameThumbnailStale` for the Outdated badge, `CanvasFramePending` for a thumbnail that is rendering, `CanvasFrameFailed` and the `CanvasFrameFailed*` boards (`Timeout`, `NoChromium`, `BrowserPath`, `Other`, `ZoomedOut`, `Compact`, `Tiny`; prop `failure`) for the reason, fix and Copy for agent button of a failed thumbnail, and `CanvasFrameGenerating` for the Not changed yet badge and the aura of a variant and `CanvasFrameNew` for the New badge, `CanvasFrameCompact` and `CanvasFrameTiny` for the single status dot (Changed, New, Outdated, Not changed yet, Approved, then Prototype) under 200 px and no Play under 120 px, `CanvasFrameMenu` and `CanvasFrameMenuNoSession` for the right click menu (props `menu` and `session`), `CanvasFramePhone`, `CanvasFrameTablet` and `CanvasFrameTabletLandscape` for the device body (prop `device`) |
| `canvas/frame-edit.ts`, `canvas/use-frame-edit.ts`, `canvas/overlay.tsx`, `canvas/snap.ts`, `canvas/snap-guides.tsx`, `canvas/move-prefs.ts`, `canvas/section-layer.tsx` (snapping guides and move steps while a frame or a section is dragged or resized; frames and sections snap to each other) | `CanvasAppSnapping`, `CanvasAppSnappingSection`, and the Moving frames section of `CanvasSettings` |
| `canvas/context-menu.tsx` | `CanvasContextMenu` (prop `target`: `frame`, `frames`, `section`, `part`, `mixed`, `page`, `canvas`; prop `sidebar` adds Show on canvas; prop `submenu` draws one group flyout: `section`, `copy`, `page` or `view`; prop `boards` (`none`: Arrange page disabled on an empty page); the groups are Agent, Arrange, Section, Page, View and Copy), `CanvasFrameMenuCopy`, `CanvasContextMenuCopyLoading` (prop `source`: Copy as HTML disabled with a spinner while the source loads), `CanvasAppCanvasMenu`, `CanvasAppCanvasMenuView`, shown in `CanvasFrameMenu`, `CanvasFrameMenuNoSession`, `CanvasFrameMenuMany`, `CanvasSectionMenu`, `CanvasSectionMenuPart`, `CanvasSectionMenuMixed` (`CanvasSection` prop `menu`) |
| `canvas/icon-picker.tsx`, `ui/page-icon.tsx` | `CanvasIconPicker`, `CanvasIconPickerEmpty`, `CanvasPagesIconPicker`, `CanvasSidebarIconPicker` |
| `canvas/update-notice.tsx`, `canvas/use-update.ts` | `UpdateNotice` and the `UpdateNotice*` state boards, among them `UpdateNoticeRebuild` for a new build of the running version |
| `canvas/settings-dialog.tsx`, `canvas/use-doctor.ts` | `CanvasSettings` (props `snap` and `steps` for the Moving frames section) and the `CanvasSettings*` state boards (`Idle`, `Checking`, `Unavailable`, `Update`, `Moving`), `CanvasAppSettings` |
| `canvas/canvas.tsx`, `canvas/page-canvas.tsx` and any layout of the parts above | `CanvasApp` and the `CanvasApp*` state boards, among them `CanvasAppSidebarHidden`, `CanvasAppInspectorEmpty` (nothing selected), `CanvasAppInspectorCollapsed` (the right sidebar collapsed to its rail), `CanvasAppMobile`, `CanvasAppMobileSidebar`, `CanvasAppMobileInspector`, `CanvasAppMobileThread`, and `CanvasAppTablet` |
| `app/ui-tokens.css`, `app/globals.css` | the token block in every `Canvas*` and `UpdateNotice*` board |

## When you change the canvas app

1. Load the `irsim-workflow` skill before changing what a screen shows.
2. Change the board first, check it with `design_canvas {action: "check", page: "canvas-app"}` or `design_canvas {action: "check", page: "canvas-system"}`, and look at the screenshots.
A page check can time out on a large page.
Then check the changed boards one by one with `design_canvas {action: "check", board: "<Board>"}`, and check both pages when possible.
3. Stop and wait for the user's confirmation before writing app code, as the skill says.
4. After the code change, compare the board and the running canvas at the same width with Playwright screenshots, light and dark.
5. A new part, state or prop gets a board or a prop on the existing board, a row in the table above, and a position on its page and its section in `design/canvas.json` that no other board covers.
6. A removed or renamed part removes or renames its boards and its table row.
7. Use the tools already installed on the machine. Playwright launches the installed Chrome, Chromium, Brave or Edge (`channel` or `executablePath`); do not download Playwright's Chromium or add a heavy dependency where a lighter path exists.

## Layout checks

On top of the format rules, `irsim lint` checks the geometry of a page and `design_canvas {action: "check"}` measures each rendered board.

- A drag on the canvas moves the frames in it and nothing else: a frame dropped on top of another stays there, and the frame under it does not move. Auto layout is an explicit action, the page's Arrange. An undo or a redo restores positions exactly, and only when another board has taken the place since does it place boards clear of each other (`clearCovered` in `app/src/lib/canvas-layout.ts`); a hand-placed board goes back exactly and the computed boards under it move. An agent that writes `design/canvas.json` states structure (section, order, section `layout` mode, board links) and omits `x` and `y`: `irsim build` and `syncFromDisk` compute them with `layoutPage` in `app/src/lib/layout-engine.mjs`. A new board in a section with a `row`, `column`, `grid`, `wrap` or `flow` layout goes where that layout puts it, and a board whose `section` changes moves into the new section; a hand-placed board stays, and in a section that holds one the new board takes the best free spot. Any other board that already has a position moves only when a new, moved or resized board, or the section it grows, runs into it, when a new board comes before it in the layout of its section, or when a `grid` without `columns` has more than twice as many rows as columns and adds columns. A drag on the canvas stores `"placed": "hand"` on the board, and then only an arrange moves it. `irsim arrange --page <id> [--section <id>]` recomputes placed boards on request. `layout-engine.mjs` and `board-placement.mjs` exist in `app/src/lib` and `bin/lib` with identical bytes.
- `board-overlap` (warning): two boards of a page cover part of each other, so the board under them cannot be seen or approved. A person may have put them there, so it warns instead of failing the folder. Arrange the page, or drag one of them, before a review. `irsim lint --json` gives the board path and the shared area.
- `board-rect` (error, warning): a board missing `x`, `y`, `width` or `height`, or with a size of 0, is an error; a width under 240 or a height under 160 warns, because a resize on the canvas cannot make it that small unless it is a deliberate small part.
- `layout: the content is 1520 px wide, the frame is 1440 px, and 80 px are cut off` (warning): the board renders bigger than its frame, so the canvas and the thumbnail clip it. Make the frame in `design/canvas.json` fit the board, or shorten the board. A board that scrolls on purpose is the only case that keeps the warning.
- `board-raw-value` (warning): the board writes a color or radius that a token declared in `design/` holds. A value with no token, SVG artwork, a token fallback and white or black text are not reported.
- `board-theme` (warning): the board has no theme option, does not pass it to an import, or declares a color token without its dark value. Both checks live in `design-rules.mjs`, in `app/src/lib` and `bin/lib` with identical bytes, and both stop when their rule is off or deleted on the Rules tab.
- `board-dead-link` (warning): a link in the board opens no board in Play mode, such as `<a href="/admin/settings">` or a link to a board that does not exist. Link to `BoardName.html`, or handle the click in the board. A link whose click the board handles, or with a `{{value}}` in its `href`, is not reported. The check is in `link-rules.mjs`. It reads links with `board-href.mjs`, which Play and the layout engine use too, so `app/public/runtime/board-href.js` holds the same bytes.
- Frames close but clear of each other are fine: a page groups related boards with 40 to 60 px gaps on purpose. Only shared area is a problem.
- A section stores all four of `x`, `y`, `width` and `height` or none of them (`section-area`), and a board cannot name a section the page does not have (`section-missing`). The area the canvas draws for a section comes from its boards, so fix board positions rather than section numbers.

## Board conventions

- English only: `<html lang="en" dir="ltr">` and `dir="ltr" lang="en"` on the root div, because the irsim runtime previews boards right to left by default.
- Every board has a `theme` prop (`light` or `dark`). A board that imports another passes `theme="{{theme}}"` down.
- Tokens come from `app/src/app/ui-tokens.css` and `app/src/app/globals.css`. Use `var(--token)` only, never a close color.
- State boards (`CanvasFramePending`, `CanvasAppPlaying`, and the others) are `import` wrappers with fixed props, so they follow the base board without a second copy of the markup.

## Public repository

irsim is public and open source, and any team can use it. Follow "Keep private details out of public repositories" in the `engineering-discipline` skill from [kafbit/skills](https://github.com/kafbit/skills) (`npx skills add kafbit/skills --skill engineering-discipline`).

- Describe a feature by the general case it serves: "a remote box on a private network", not the name of a team's server.
- Kafbit, the publisher, is the only company name the repository uses: in the license, the package scope and the plugin manifests.

## Pull request description

- Use `.github/pull_request_template.md` and fill in every section.
- Check every checkbox. An unchecked box means the work is not done.
- A box that does not apply is also checked, with the text struck through and a note that says why: `- [x] ~~Text of the item.~~ Not applicable: reason.`
- Never delete an item and never leave it unchecked without a reason.
- A screenshot never goes into the repository, `.agents/plans/` included. GitHub hosts it as user content.
- Attach images with `gh pr create`, `gh pr edit` or `gh pr comment` and `--attach <file>`, once per image. The body keeps `![alt](./file.png)`, and `gh` replaces that path with the uploaded `https://github.com/user-attachments/assets/<id>` URL. With `--body-file`, the path is relative to the directory of that file. An older `gh` has no `--attach`: check `gh pr comment --help` and update `gh`.
- After the upload, read the URLs back with `gh pr view --json body,comments`, keep them in the plan's `PR.md`, and delete the local image files.

## Reviewing a pull request

The user accepts a board by looking at it in irsim (the Approve button or a reply in chat). A review, by a person, a review tool or an AI agent, does not review board files.

- Do not comment on the markup, styles, copy, structure or layout numbers of `design/*.html` and `design/canvas.json`. `.gitattributes` collapses them on GitHub and GitLab for this reason.
- Do check that the boards and the app agree, using the table above:
  - a change to what a person sees in `app/src/canvas/` has its board changed in the same pull request,
  - the board shows the same states, labels, controls and layout as the code,
  - a board change has the app change it describes,
  - a new part, state or prop has a board or prop, a table row and a position in `design/canvas.json`,
  - a token change in `app/ui-tokens.css` or `app/globals.css` is copied into every board token block.
- Report a mismatch as a finding on the app file, and name the board.
- Check the diff, the commit messages and the pull request text for private details, as the `engineering-discipline` rule in "Public repository" lists. Report each one as a finding with its file and line.

## Before you finish

- `design_canvas {action: "check", page: "canvas-app"}` and `design_canvas {action: "check", page: "canvas-system"}` report no errors and no warnings.
- When a page check times out, the changed boards pass `design_canvas {action: "check", board: "<Board>"}` one by one.
- `irsim lint` reports no `board-rect` error, no `board-overlap` warning is left on the boards you placed, and the boards you changed report no `layout:` cut-off warning.
- The pull request description has the board checklist from `.github/pull_request_template.md` filled in.
