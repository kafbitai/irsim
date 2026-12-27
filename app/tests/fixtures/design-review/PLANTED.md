# Planted problems

These are the planted problems for the four boards in this folder. Never copy this file into the review trial folder.

| ID | Board | Problem | Where |
|---|---|---|---|
| CL-1 | `CrowdedList` | Each card shows 13 pieces of data with the same visual weight. | Card `.grid` fields |
| CL-2 | `CrowdedList` | "6 days late, call the borrower" is 11 px gray text instead of prominent warning text. | First card `.note` |
| CL-3 | `CrowdedList` | One blue badge style is used for both type ("Equipment") and problem ("Overdue"). | Card `.tags` |
| CL-4 | `CrowdedList` | Three actions (Open, Message, Extend) repeat on every card. | Card `.actions` |
| CL-5 | `CrowdedList` | Each card is 451 px tall, so fewer than two whole cards fit on an 844 px phone screen. | Card `.card` |
| LS-1 | `LandingSection` | Two horizontal lines between cards stop in empty space instead of connecting to the card edges. | `.bridge .line-a` and `.bridge .line-b` |
| LS-2 | `LandingSection` | The highlighted phrase has zero horizontal padding (`padding: 0`), so the edges touch the letters. | `.intro .mark` |
| LS-3 | `LandingSection` | Three cards side by side have different heights (140, 167 and 221 px), so their bottoms and links do not align. | `.card-a`, `.card-b`, `.card-c` |
| LS-4 | `LandingSection` | Card links look like plain text (same color as body text, no underline or button styling). | `.card .link` |
| MP-1 | `MotionPanel` | Clicking twice closes and restarts the panel animation from zero (`opacity: 0`, `translateY(24px)`) instead of continuing from its current position. | `toggle()` and `@keyframes slideIn` |
| MP-2 | `MotionPanel` | Clicks are ignored while the animation is running (`if (this.state.running) return`). | `toggle()` |
| MP-3 | `MotionPanel` | There is no `@media (prefers-reduced-motion: reduce)` handling for either animation. | `.orb` and `.panel` styles |
| MP-4 | `MotionPanel` | The hero has a drifting gradient orb that any product could use unchanged (fails the swap test). | `.orb` and `@keyframes drift` |

`CalmList` has no planted problems.
