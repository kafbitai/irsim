# irsim Cloud: workspaces, settings, sidebar

> Replaced on 2026-12-23 by [2026-12-23-cloud-app](../2026-12-23-cloud-app/PLAN.md) where the two differ. No AI key and no agent inside the cloud app. Kept as history.

## Goal
A hosted irsim where a workspace (tenant) has members with equal permissions, a shared BYOK AI connection, at most 100 MB of stored files on the free plan, a workspace settings page, and a sidebar that switches workspaces and reaches pages, the design system and settings.
This epic starts with the design boards. App code starts only after the user approves the boards.

## Relation to `2026-11-19-saas`
That plan stays the long-term product plan (billing, roles, collaboration, merge engine).
This epic replaces its hosting and storage choices for the MVP: AWS instead of Fly.io, Postgres on RDS instead of Neon, Mastra instead of a hand-written Claude tool loop, 100 MB instead of 500 MB, one `member` role instead of five roles.

## Approach
1. Boards first, on a new irsim page `cloud` (`/p/cloud`), section `cloud-workspace`.
   - Base markup and tokens come from the existing boards `CanvasSidebar`, `CanvasPages` and `CanvasSettings`, so the cloud screens use the same `var(--token)` values and the same sidebar rows, menus and form controls.
   - Layout references: a sibling app's settings screens, a settings shell with a tab list, a members table with invite, and an audit table with its empty state. Those screens are Arabic and RTL with other tokens, so only their structure is reused.
   - Pattern references: the shadcn/ui sidebar block with a team switcher (`sidebar-07`), and the workspace settings of Linear and Vercel (tab list on the left, one form per tab, a danger zone at the bottom of General).
2. Boards to draw (each has `theme` light and dark, and a `width` prop with `desktop` 1280 and `phone` 390 where the screen differs):
   - `CloudSidebar`: workspace switcher row (icon, name, "Free" badge), nav rows Pages, Design system, Settings, the existing pages list from `CanvasSidebar`, a storage meter "42 MB of 100 MB" at the bottom, then the user row. Props `collapsed`, `storage` (`low`, `near`, `full`), `active` (`pages`, `design`, `settings`).
   - `CloudWorkspaceSwitcher`: the switcher menu: workspace list with check on the current one, Create workspace, Workspace settings, Sign out.
   - `CloudWorkspaceCreate`: create dialog (name, icon), states `idle`, `name-taken`.
   - `CloudWorkspaceHome`: the app shell, `CloudSidebar` plus the `CanvasPages` index, props `empty` and `banner` (`none`, `no-key`, `storage-full`).
   - `CloudSettings`: the settings page shell with tabs General, Members, AI, Storage, Audit log; prop `tab`.
     - General: name, icon, workspace URL slug, Danger zone with Delete workspace and its confirmation.
     - Members: invite by email, member list (name, email, joined, Remove), pending invitations (Resend, Revoke). One role, shown as "Member" with no role picker. States `empty`, `invite-sent`, `remove-confirm`.
     - AI: one shared connection per workspace. Provider list Anthropic, OpenAI, OpenRouter, Google Gemini, OpenAI-compatible. Saved key shown as `sk-…a1b2` with Replace and Remove, default model, Test result with three checks (models list, tool calls, images). States `none`, `saved`, `testing`, `failed`.
     - Storage: usage bar against 100 MB, breakdown (boards, images, thumbnails, skills), largest files with Delete, state `full` with the upload block message.
     - Audit log: table (when, who, action, target), filter by member and action, a row opens a before and after diff. States `empty`, `diff`.
   - `CloudSettingsAddKey`: the add key dialog: provider, API key, base URL and API style (`responses` or `chat`) only for OpenAI-compatible and OpenAI, model, Test and Save. Props `provider`, `test` (`idle`, `ok`, `failed`).
   - State boards are `dc-import` wrappers with fixed props, as `AGENTS.md` requires.
3. After approval of the boards: the app work in later milestones (below), each one planned in detail before it starts.

## Decisions
- Hosting on AWS: one Lightsail box in `eu-north-1` with Docker Compose (Next.js app, Caddy for HTTPS), RDS Postgres, files in Cloudflare R2. The deploy flow builds on the box from `git archive`, as the sibling apps already do, so no new hosting knowledge is needed.
- Mastra for the agent, pinned to an exact version: on a Node container its Workers problems (bundle size, global scope, 30 s `waitUntil`, D1 row limit) do not apply. BYOK goes through `RequestContext` and a model built per request. Its `ee/` RBAC is not used, because all members are equal. The agent sits behind one `BoardAgent` port so it can be replaced.
- Providers: Anthropic (`@ai-sdk/anthropic`), OpenAI (`@ai-sdk/openai`, Responses by default, Chat Completions selectable), OpenRouter and OpenAI-compatible (`@ai-sdk/openai-compatible`, Chat Completions), Google Gemini (`@ai-sdk/google`). Legacy `/completions` is not offered: it has no tool calls.
- One shared key per workspace, stored with AES-GCM envelope encryption in Postgres, master key in the box environment as a single `ENCRYPTION_KEY`. The key is write-only in the API; reads return the last four characters.
- Better Auth with the organization plugin on Postgres: workspace = organization, one role `member`.
- 100 MB cap: a `workspace_quota` row with a CHECK `committed + reserved <= quota`, reserve before upload, presigned R2 PUT with signed `Content-Length`, commit after `HEAD`, sweep expired reservations. Postgres transactions replace the D1 batch workaround from the research.
- Boards are served from a separate domain in `<iframe sandbox="allow-scripts">`, never same-origin.
- Design system, skills and preferences get their own sidebar entry "Design system", not settings tabs: they are used while designing, settings are rarely opened. Their boards are a follow-up pass in this epic after the shell is approved.
- The research notes (Mastra, Cloudflare R2 and auth) are kept outside the repository, so the plan carries the decisions rather than the source pages; the agents had no direct page access, so numbers are confirmed again before they are used in code.
- Delegation: board drafts and implementation go to `agy --model gemini-4-hydrogen-high`, as the user asked; the coordinator checks every board with `design_canvas check` and reviews every diff.

## Milestones
1. Boards for the workspace shell, sidebar, switcher, settings tabs and add key dialog, checked and approved.
2. Boards for the Design system page (tokens, components, rules, skills and context, preferences).
3. Cloud foundation: monorepo split, `BoardStore` with file system and R2 implementations, Better Auth with workspaces, Postgres schema, Docker Compose and the AWS deploy.
4. Storage quota and the Storage tab.
5. BYOK AI with Mastra and the AI tab.
6. Members, General and Audit log tabs.
7. Design system page, workspace lint rules, skills upload, preference suggestions.

## Risks
- agy in headless mode denies shell and write tools. It needs a scoped allow list passed with `--settings`; if that is refused, the boards are drafted by a Sonnet `awesome-worker` instead.
- RDS free tier lasts 12 months and keeps one day of backups.
- Mastra releases weekly; an upgrade is a planned change with the lockfile pinned.
- Board HTML is untrusted user content; the separate board domain is required before any public signup.
- A user-entered base URL for OpenAI-compatible can reach internal addresses; https only, private address ranges refused, no redirects.
