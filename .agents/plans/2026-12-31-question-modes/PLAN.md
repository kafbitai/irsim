# Question modes (Auto and Interview)

## Goal

Give agents working through irsim two user-selected question modes for new features and reported issues:

1. **Auto** (default): research codebase first, then online; pick the best tradeoff without asking; briefly state choices and assumptions so the user can correct them.
2. **Interview** (grilling): research first and never ask what the codebase or a public source already answers; ask questions in one batch where possible with short options, recommended answer preselected (not auto-submitted), free text, and skip; user can accept all with one action.

## Data shape

### Per-project setting
Stored in `.irsim/settings.json` (gitignored local state so toggling mode does not dirty git):
```json
{
  "questionMode": "auto"
}
```
- Type: `QuestionMode = 'auto' | 'interview'` (default `'auto'`).
- API: `GET /api/settings` and `PATCH /api/settings` (origin-checked via `startedFromCanvas`).
- Protocol: optional `settings.read` and `settings.update` in `app/src/protocol/`.
- Delivery to agent: `buildTurnText` and `buildPromptText` in `app/src/lib/turn-text.ts` include one line with the active mode (`Question mode: auto.` or `Question mode: interview ...`).

### Structured question card on `Reply`
Questions travel inside the existing comment/prompt thread model so claim, wake-up, and reply storage work without a parallel queue:

```ts
export type QuestionOption = {
  id: string
  label: string
  recommended?: boolean
}

export type QuestionItem = {
  id: string
  prompt: string
  options: QuestionOption[]
  allowFreeText?: boolean
}

export type QuestionAnswer = {
  questionId: string
  optionId?: string
  text?: string
  skipped?: boolean
}

export type QuestionBatch = {
  status: 'waiting' | 'answered'
  questions: QuestionItem[]
  answers?: QuestionAnswer[]
  answeredAt?: string
}
```

- `Reply` gains optional `questions?: QuestionBatch`.
- Agent asks via `design_canvas { action: "ask", id, body?, questions }`, which calls `POST /api/comments/[id]/reply` with `author: "claude"` and `questions`.
- User submits answers via `POST /api/comments/[id]/reply` with `author: "user"`, formatted summary `body`, `answers`, and `replyAt` (matching the question reply timestamp). `addReply()` marks the question batch `answered`, stores `answers`, appends the user reply (`seen: false`), queues the thread, and wakes Codex if applicable.

## Files to change

### Phase 1: Boards (before app code)
- `design/CanvasQuestionCard.html` and state boards (`Dark`, `Answered`, `AnsweredDark`, `FreeText`, `Phone`)
- `design/CanvasComposer.html` (add `questionMode` switch) and mode state boards (`Interview`, `Dark`, `Phone`)
- `design/canvas.json` (add `comments-question-cards` subsection and composer mode boards, omitting `x`/`y`, run `irsim build`)

### Phase 2: App and server
- `app/src/lib/settings-store.ts` (new): read/write `.irsim/settings.json`
- `app/src/app/api/settings/route.ts` (new): `GET` and `PATCH`
- `app/src/lib/comments-types.ts`, `app/src/lib/comments-input.ts`, `app/src/lib/comments-store.ts`
- `app/src/lib/turn-text.ts`: include active question mode in turn text
- `app/src/app/api/comments/[id]/reply/route.ts`: accept `questions` (agent) and `answers`/`replyAt` (user)
- `app/src/protocol/shapes.ts`, `app/src/protocol/operations.ts`
- `app/src/canvas/comments/types.ts`, `app/src/canvas/comments/use-comments.ts`, `app/src/canvas/comments/question-card.tsx` (new), `app/src/canvas/comments/comment-card.tsx`
- `app/src/canvas/use-settings.ts` (new), `app/src/canvas/composer.tsx`
- Tests for settings store, question reply validation/storage, turn text, and UI rendering

### Phase 3: Skills, plugins, docs
- `plugin/skills/irsim-workflow/SKILL.md`
- `plugin/skills/irsim-design/SKILL.md` (cross-reference if needed)
- `plugin/skills/irsim-review/SKILL.md` (cross-reference if needed)
- Run `scripts/sync-skills.sh` to update `plugin/harnesses/codex/skills/` and `plugin/harnesses/antigravity/skills/`
- `plugin/hooks/tool.ts`, `plugin/harnesses/opencode/irsim.js`, `plugin/harnesses/command-code/irsim.ts`, `plugin/harnesses/pi/irsim.ts`, `bin/lib/bridge.mjs` (add `ask` action)
- `README.md`, `docs/04-reference.md`, `templates/agents-block.md`, `plugin/harnesses/codex/prompts/irsim.md`
