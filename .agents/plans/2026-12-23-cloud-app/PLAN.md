# irsim Cloud: teams, shared editing and agents from outside

## Goal

A hosted irsim where a team opens a design project in the browser, edits it together, and connects its own coding agents to it.
irsim Cloud runs no agent and stores no AI provider key. Agents connect from outside through MCP, WebMCP, or an API with keys.
Every change is kept as a version that a person can compare and restore.

The local app stays free, works without an account, and does not depend on the cloud.

This is a plan. No app code is written until the owner answers the decisions below, except the slices marked "can start now".

## Decisions for the owner

| # | Question | Options | Recommendation and consequence |
|---|---|---|---|
| 1 | Does a workspace hold one design folder or several projects? | A. Several projects, each one equal to one `design/` folder. B. One design folder per workspace, as the boards show now. | **A.** Two repositories can both have a board named `Home` without a clash. The boards need a project list and a project switcher. Moving from B to A later changes every URL and key. |
| 2 | What do people edit together in the browser? | A. The canvas: positions, sections, pages, comments, approvals and versions. Board HTML is changed by agents and by the local app. B. The same, plus a live code editor for board HTML. | **A.** This is what the local canvas does today, and it needs no text merging library. B can be added later for one board at a time, and would then add Yjs. |
| 3 | Which roles exist? | A. Owner, Editor and Viewer. B. One role with equal permissions, as the boards show. C. The five roles of the first plan. | **A.** With one role, every member can delete the workspace and remove the others. Three roles prevent that and give reviewers read access. The Members boards change. |
| 4 | When an agent changes a board, does it apply at once? | A. At once, as a new version. A person can restore the old one. B. As a proposal that a person accepts first. | **A.** It works like the local app, where the agent writes the file and a person approves the board afterwards. B is safer for large teams but adds a step to each change, and can be a project setting later. |
| 5 | Does the first release have API keys, and who owns them? | A. Yes, each key belongs to one person. B. Yes, each key belongs to the workspace. C. No keys, only sign-in through MCP. | **A.** Harness plugins and scripts cannot always open a sign-in page. A personal key stops working when the person leaves, and each change shows who made it. Workspace keys for CI can follow. |
| 6 | When a repository is linked to a cloud project, how does data move? | A. On request, with `irsim cloud pull` and `irsim cloud push`, like git. B. All the time, in both directions. C. The cloud is the only copy, and the local app only shows it. | **A.** Nothing changes in a repository without a command, and conflicts appear when someone is there to solve them. A watch mode can be added on top later. |
| 7 | Which code is commercial? | A. The whole hosted server goes in `ee/`. The canvas, file format, CLI and plugins stay AGPL. B. The hosted app is AGPL too, and only billing goes in `ee/`. C. The hosted server lives in a private repository. | **A.** It matches `ee/README.md`, and nobody can host the cloud app without a license. Before release, Kafbit needs written permission from outside contributors and a legal check (issue #55). With B, others can host the same service. |
| 8 | How does it open? | A. By invitation, free, with 100 MB per workspace and no billing code. B. Open sign-up, free, with the same limit. C. Paid from the first day. | **A.** The first plan sold AI use with the customer's own key, and that is gone, so its $5 price has to be checked again. A small group shows what teams use before billing and abuse protection are built. |

If the owner accepts all recommendations, the build order below holds as written.

### Needed from the owner before the first deploy

- The app domain. The boards show `irsim.app`; this plan does not know whether Kafbit owns it.
- A second registered domain only for board content, for example a name ending in `usercontent`. A subdomain of the app domain is not enough separation.
- An AWS account and a Cloudflare account for the project, and approval of about $54 a month (see Hosting).
- Google and GitHub sign-in apps, and an email sending account.

## What exists today

### Older plans

| Plan | What it covers | State |
|---|---|---|
| `2026-11-19-saas` | Long-term product: prices, five roles, page and board visibility, Yjs with Hocuspocus, versions, merging, push and pull, MCP for agents, billing | Not built |
| `2026-11-28-cloud-workspaces` | First hosted version: workspace shell, settings, one role, shared AI key, 100 MB, one AWS box, Postgres, R2, Better Auth | 34 boards merged in #36. No app code |

This plan replaces both where they differ. They stay in the repository as history.

### Is there a plan for design versioning?

Yes, as a part of `2026-11-19-saas/PLAN.md`. There is no separate plan, no board, and no code for it.

It covers:

- a `board_version` record per board: content hash, parent, author and source,
- a snapshot after 30 seconds without edits, or after every agent change,
- a history panel with a difference view and restore,
- history kept for 7 days on the free plan and 90 days on paid plans,
- three-way merging for agents and for local and cloud sync, with a conflict shown as a variant.

It does not cover a version of a whole project, named versions, a baseline to compare with, or a link that stays on one version. Issues #51 and #50 ask for the last two. This plan adds all four.

The local app has a small related feature: `.irsim/baseline.json` stores one hash per board to show New and Changed (`app/src/lib/board-status.ts`). It stores no old content, so it cannot show what a board looked like before. Local history is git.

### How the local app stores and moves data

| Data | Where | Code |
|---|---|---|
| Boards | `design/<Board>.html`, one flat folder, names unique | `app/src/lib/closure.ts` resolves imports |
| Pages, positions, sections | `design/canvas.json`, one file | `app/src/lib/canvas-file.ts`, one in-process lock |
| Shared styles, modules, images | `design/shared/` | `app/src/lib/shared-folder.ts` |
| Comments, replies, approvals, sessions | `.irsim/*.json`, not in git | `app/src/lib/comments-store.ts`, one in-process write queue |
| Undo | One browser tab | `app/src/canvas/history.ts` |
| Live updates | Server-sent events on `/api/events`, started by a file watcher | `app/src/lib/events.ts` |

Agents write board files on disk with their own tools. They use the HTTP API through `bin/lib/bridge.mjs` for comments, replies, approvals and checks. The same file serves the `design_canvas` tool over MCP on standard input and output. Plugins exist for Claude Code, Codex, OpenCode, Pi, Command Code and Antigravity. They claim comments by polling, and give them to the agent as a turn.

The cloud cannot reuse four things as they are:

1. The API has no sign-in. It trusts a request because it is local.
2. State is one folder and one process, held in `globalThis`.
3. The file path is the contract. An outside agent has no path to write to, so it needs tools to read and write a board.
4. Board frames run with `allow-scripts allow-same-origin` on the origin of the app (`app/src/canvas/frame.tsx:140`). A board script can call the app API as the user. That is acceptable for your own files on your own machine, and unsafe for boards from other people.

### What holds, and what drops

| Topic | Older plans | Now |
|---|---|---|
| Workspace as the tenant, invitations, switcher, audit log | Yes | Holds |
| 100 MB per workspace, reserve space before an upload | Yes | Holds |
| One AWS box, Postgres, R2, Docker Compose | Yes | Holds, with Lightsail Postgres in place of RDS |
| Better Auth with the organization plugin | Yes | Holds |
| Board content on its own domain | Yes | Holds, and is required from the first cloud release |
| Conflict becomes a variant | Yes | Holds for sync by a person. An agent first gets the conflict back and retries |
| Shared AI key, Mastra, AI providers, model settings, `ENCRYPTION_KEY`, credits | Yes | Drops |
| Agent or AI chat inside the cloud app | Yes | Drops |
| Yjs and Hocuspocus | Yes | Drops from the first release, if decision 2 is A |
| Five roles, or one role | Both | Three roles, if decision 3 is A |
| Visibility per page and per board | Yes | Later. Access is per workspace, plus share links |
| Polar billing, seats, Cloud AI plan | Yes | Later. The AI parts drop |
| Monorepo move of `app/`, `bin/` and `plugin/` | Yes | Drops. It would break every open branch for little gain |

## Boards

The `cloud` page has 34 boards. A changed base board updates its wrappers without a separate edit.

| Action | Boards |
|---|---|
| Remove (11) | `CloudWorkspaceHomeNoKey`; `CloudSettingsAI`, `CloudSettingsAINone`, `CloudSettingsAITesting`, `CloudSettingsAIFailed`; `CloudSettingsAddKey`, `CloudSettingsAddKeyOpenAI`, `CloudSettingsAddKeyCompatible`, `CloudSettingsAddKeyTesting`, `CloudSettingsAddKeyOk`, `CloudSettingsAddKeyFailed` |
| Change (4 base boards) | `CloudSidebar`: project switcher. `CloudWorkspaceHome`: project list, no `no-key` banner, and the prompt box works only with a connected agent. `CloudSettings`: replace the AI tab with Agents and API keys, add roles, show the agent in the audit log, add versions to the storage breakdown. `CloudWorkspaceCreate`: the web address must be unique, not the name, so the form does not reveal other customers' names |
| Follow their base board (18) | `CloudSidebarCollapsed`, `CloudSidebarStorageFull`, `CloudWorkspaceHomeEmpty`, `CloudWorkspaceHomeStorageFull`, `CloudWorkspaceHomePhone`, `CloudWorkspaceCreateTaken`, `CloudSettingsGeneral`, `CloudSettingsDelete`, `CloudSettingsMembers`, `CloudSettingsMembersEmpty`, `CloudSettingsMembersInvited`, `CloudSettingsMembersRemove`, `CloudSettingsStorage`, `CloudSettingsStorageFull`, `CloudSettingsAudit`, `CloudSettingsAuditEmpty`, `CloudSettingsAuditDiff`, `CloudSettingsPhone` |
| Holds, checked again (1) | `CloudWorkspaceSwitcher` |

New boards, by area:

- **Sign-in:** sign in with email code, Google or GitHub; code sent; wrong or expired code; accept an invitation.
- **Projects:** project list, empty list, create a project (empty, or from a local folder with the commands to run).
- **Connect an agent:** choose the harness, copy one command, waiting for the first call, connected, failed. One consent screen that names the agent, the project access and the permissions.
- **Agents tab:** none connected, several connected with last use, disconnect confirmation.
- **API keys tab:** none, list, create (name, projects, permissions, expiry), the new key shown once, revoke confirmation.
- **Shared canvas:** who is here, live cursors, reconnecting, "changed by someone else while you were dragging".
- **Comments:** "Waiting for an agent to connect", and which connected agent gets the comment.
- **Versions:** history panel, empty history, name a version, compare two versions (added, changed, removed), restore confirmation, a conflict shown as a variant.
- **Share:** create a link to one version, choose who can open it, the public page, revoked and expired links.

Each has light, dark and phone states where the layout differs. `irsim-workflow` applies: boards first, then the owner's approval, then app code.

## Architecture

```
Browser ───────── HTTPS, server-sent events, WebSocket ──┐
Agent (MCP client) ─ HTTPS /mcp, OAuth or API key ───────┤
Harness plugin / irsim CLI ─ HTTPS /api/v1, API key ─────┤
Browser agent ─ WebMCP tools in the open page ───────────┤
                                                         ▼
                                         ee/cloud: one service layer
                                         can(actor, action, resource)
                                          │          │           │
                                     Postgres       R2      render worker
                                  (metadata)   (content)   (Chromium, no secrets)

Board frames load from the content domain, which has no session and no API.
```

Every way in calls the same service functions. No tool, route or socket has its own permission logic or its own write path.

### Code layout

- `app/`, `bin/` and `plugin/` stay where they are, under AGPL.
- `ee/cloud/` is a separate Next.js app that imports the canvas components and `app/src/lib` from the core. The core never imports `ee/`; a lint rule in CI enforces it.
- The core gets a `ProjectStore` interface: read a file, write a set of files with an expected version, list, subscribe. `FsProjectStore` is today's behaviour. `CloudProjectStore` lives in `ee/cloud`.
- The canvas client gets its API address and project from a provider. Today about 20 places call `/api/...` directly.

### Tenancy and permissions

- Workspace, then project, then pages and boards. Every tenant table has `workspace_id`, and foreign keys include it, so a row cannot point into another workspace.
- An actor is a person, or a connection acting for a person. A connection can never do more than its person, and is limited further by its permissions and its projects.

| Action | Owner | Editor | Viewer | Agent connection |
|---|---|---|---|---|
| Read projects, comments, versions | yes | yes | yes | with `read` |
| Comment and reply | yes | yes | yes | with `comment` |
| Change boards and layout, name or restore a version | yes | yes | no | with `write` (restore: no) |
| Approve a board | yes | yes | no | with `approve`, off by default |
| Create a share link, create or delete a project | yes | yes | no | no |
| Members, workspace settings, delete the workspace | yes | no | no | no |

- `can()` is one table-driven function. Its test covers every row above for every way in.
- Data access functions take the actor and filter by workspace. Postgres row-level security is not used in the first release. Instead, one test creates two workspaces and calls every route and tool of one with the credentials of the other. Each call must answer "not found".

### Sign-in

- Better Auth on Postgres: email code, Google and GitHub. No passwords. The organization plugin gives workspaces, members and invitations.
- `irsim cloud login` opens the browser for approval and stores the credential in the user's config folder with private file permissions, never in the repository.
- Email goes through Resend. Its free plan allows 100 emails a day and 3,000 a month [R1], enough for a beta by invitation.

### Data model

| Table | Holds |
|---|---|
| Better Auth tables | users, sessions, workspaces, members, invitations, API keys (hashed), OAuth clients and grants |
| `project` | workspace, web address, name, current version number |
| `blob` | workspace, SHA-256, size, type. The content is in R2 |
| `project_file` | project, path, blob: the current state |
| `version` | project, number, parent, person, connection, source (`person`, `agent`, `sync`, `restore`), optional name and note, time |
| `version_change` | version, path, old blob, new blob |
| `comment`, `reply` | today's fields, plus the real author and the version the comment was made on |
| `approval` | board, content hash, person |
| `connection` | person, harness, client name, permissions, projects, last use |
| `delivery` | comment, connection, state, lease end |
| `share_link` | version, boards, audience, expiry, token hash |
| `audit_event` | who, through which connection, action, target, time |
| `workspace_usage` | bytes stored and bytes reserved, with a check against the limit |

`canvas.json` stays a file in the version, in the same format as in a repository. Push, pull, export and the local app need no second layout format. Boards keep their relative paths.

### Storage

- Board files, `canvas.json`, images and thumbnails are objects in R2, named by workspace and SHA-256. Equal content is stored once per workspace. It is never shared between workspaces, because that could reveal what another customer has.
- Objects never change, so an upload cannot damage an old version. The version row is written only after all its objects exist.
- Versions count toward the 100 MB. Boards are small: all 307 board files in this repository are about 0.7 MB. Images use most of the space.
- A daily job deletes objects that no version, comment or link uses, after a 7 day delay.

### Live collaboration and conflicts

- Writes are HTTP requests. The server orders them per project, and tells open browsers through the same kind of event stream the local app uses. A browser that reconnects sends its last version number and loads what it missed.
- Layout changes are sent per field ("move `Home` to x, y"), not as a whole file. Two people who move different boards both keep their change. If both move the same board, the later one wins, and the first person sees who moved it.
- Undo reverses only your own changes. The local app already stores undo per field. The cloud adds one rule: undo skips a field that someone else changed since.
- Deleting a board while someone else changes it: the change wins and the board stays.
- Presence (who is here, selection, cursor) uses a WebSocket, lives in memory and is never stored.
- One server process handles this at first. A second process would need Postgres `LISTEN/NOTIFY` to pass events between them. That is not built now.

A board write always names the version it started from:

1. The board did not change since: it is stored.
2. It changed, but in other lines: the server merges the three texts, renders the result, and stores it if it renders without errors.
3. It changed in the same lines, or the merged board fails to render: nothing is stored. An agent gets both texts back and tries again. A person who pushes gets the choice to keep one, or to add theirs as a variant.

No case overwrites a change silently or writes conflict markers into a board.

### Versioning

- A version covers the whole project: a number, and the list of files that changed. Board history is the versions that touch that board or a board it imports.
- An agent write, a push and a restore each make one version. Canvas moves by one person are grouped until 30 seconds without a move.
- A person can name a version, for example "Sent for review". A named version is kept until its name is removed.
- Unnamed versions older than 90 days are removed, oldest first, in the beta. A price plan can change this later.
- Restore makes a new version with the old content, for one board or the whole project. Nothing is erased, so a restore can be undone.
- Compare takes any two versions, or an approved board and its current state. It lists added, changed, removed and renamed boards, and opens before and after side by side in the compare view that exists for variants.
- The compare logic is in the AGPL core, because issue #51 needs it in the local app. There, the baseline is a git commit or an export folder.
- A share link points to one version and never moves to a newer one (issue #50).

### MCP

- One address, `/mcp`, over Streamable HTTP. The current specification is 2026-07-28. It has no sessions and no handshake, and each request carries its own version [M1]. That suits this server, because no state is kept between calls. Older clients are answered by the official SDK in the older protocol where it supports that.
- Sign-in uses OAuth with Client ID Metadata Documents. The 2026-07-28 specification deprecates Dynamic Client Registration [M1, M2]. Better Auth has an MCP plugin for this profile, and it does not turn on the deprecated method by itself [A1].
- A client that cannot do this sends an API key in the `Authorization` header. Claude Code and Codex both support a header or bearer token for remote servers [C1, C3].

| Tool | Permission | Notes |
|---|---|---|
| `list_projects`, `read_page`, `list_versions`, `compare_versions` | read | short lists, never the whole `canvas.json` |
| `read_board` | read | source with line numbers, version, optional line range, imports by name |
| `write_board`, `create_board` | write | needs the base version; accepts the full source or text replacements |
| `edit_layout` | write | section, order and size; the layout engine computes positions |
| `check_board` | read | render errors and a screenshot |
| `list_comments`, `reply_comment`, `resolve_comment` | comment | same meaning as `design_canvas` |
| `approve_board` | approve | only when a person confirmed it in the chat |

No tool deletes a project, manages members, keys or links, or restores a version.

**How a comment reaches an agent.** A remote MCP server cannot start a turn in a session. Claude Code channels can, but they are a research preview, run as a local process [C2], and do not work over the 2026-07-28 protocol [C1]. So there are two levels, and the app shows which one a connection has:

- With an irsim plugin: the plugin waits for comments from the cloud and starts a turn, as it does locally.
- With plain MCP: the comment waits until the agent calls `list_comments`. The app says "Ask your agent to read the comments" and does not claim it was delivered.

A delivery has a lease. If the plugin does not confirm it in time, the comment goes back to the queue, so a crash does not lose it.

**A comment is an instruction to someone's machine.** A comment written by one member could tell another member's agent to do something harmful. Only the person who owns a connection can send comments to it, and the turn text marks who wrote each comment. Letting others send directly is a later option per connection.

### WebMCP

Status on 23 December 2026:

- It is a draft report of a W3C community group. It is not a W3C standard and not on the standards track [W1].
- Chrome runs an origin trial that started in version 149. On 11 December 2026 the team asked to extend it to version 166, while they move to a new API made with Mozilla. They plan to ship the new API before 166 [W2].
- The current draft registers tools with `window.toolManager.registerTool()` [W1]. Many guides still show the older `navigator.modelContext` or `document.modelContext` form.
- Chrome Status lists Mozilla's position as positive and WebKit's as opposed [W2].

What this means for irsim:

- WebMCP is an addition, and nothing depends on it. It is the last feature slice.
- It registers a small set of tools for the open page: read the selected board, list comments, write a reply, and select a board. They call the same API as the buttons, with the session and role of the signed-in person.
- Tools that write ask the person in the page before they run. Board text and comments are marked as untrusted content.
- One adapter file holds the browser API behind a feature check, so a change in the draft touches one file. It uses only the new API.
- A frame from another origin cannot offer tools unless the page that embeds it allows it [W1]. irsim never allows it for board frames, so a board cannot offer tools to an agent.

### API and keys

- `/api/v1` has the same operations as the MCP tools, as JSON, plus file upload for push. The CLI and the harness plugins use it.
- A key has a name, one or more projects, permissions and an expiry (90 days by default, one year at most). It is shown once and stored as a hash. It starts with `irsim_`, so secret scanners can find it.
- Better Auth has an API key plugin with permissions and rate limits [A2].
- The plugins read the key from the user's config or `IRSIM_API_KEY`, never from `.irsim.json` or another file in git.

### Local app and cloud project

`.irsim.json` gets a `cloud` entry with the workspace and project address. It holds no secret. `.irsim/cloud.json` keeps the last synced version and file hashes, and git ignores it.

| Command | Effect |
|---|---|
| `irsim cloud login`, `logout` | Sign in on this machine |
| `irsim cloud link` | Connect the folder to an existing or a new project |
| `irsim cloud status` | What changed here, there, and on both sides |
| `irsim cloud pull` | Bring cloud changes into `design/`. Refuses when it would overwrite an unsynced change it cannot merge |
| `irsim cloud push` | Send local changes as one version. Shows what will be uploaded first |

- Both use the three-way rules above, with the last synced version as the base. `canvas.json` merges per board and per field.
- Only `design/` moves, including `shared/`. Comments, sessions and thumbnails in `.irsim/` stay local in the first release. Cloud comments are read through the plugin or the cloud app.
- Git and the cloud do not know about each other. After a pull, the person commits as usual.

### Untrusted board code

- Frames load from the content domain with `sandbox="allow-scripts"` and without `allow-same-origin`. The browser then gives each board its own separate origin. The HTML standard warns that both flags together let a same-origin page remove its own sandbox [H1].
- The frame address holds a short-lived signature for one board version. The content domain sets no cookies and has no API.
- A content security policy blocks requests to other servers from board scripts. Images, fonts and styles over HTTPS stay allowed.
- One feature must change first: touch mode in Play reaches into the frame document (`app/src/canvas/play-view.tsx:198`). It moves into the board runtime and uses messages, like comment picking.
- The render worker opens boards in Chromium for thumbnails and `check_board`. It is a separate container with no secrets, no access to the database, the cloud metadata address or private networks, and a time and memory limit. It renders one board at a time.

### Hosting

| Part | Choice | Price (checked 23 December 2026) |
|---|---|---|
| App, event stream, WebSocket, render worker | One Lightsail Linux box, 4 GB memory, 2 vCPU, Docker Compose, Caddy | $24 a month [L1] |
| Database | Lightsail managed Postgres, 2 GB, the smallest size with encryption | $30 a month [L1], with backups of the last 7 days [L2] |
| Files | Cloudflare R2 | 10 GB free, then $0.015 per GB a month. New subscriptions from 1 January 2027, and existing ones from 15 March 2027, pay $0.0185. No charge for data out [R2] |
| Email | Resend | Free up to 100 a day [R1] |

This is about $54 a month before domains. The box and the database run in one region. Postgres, the S3 API and Docker are standard, so the service can move to another host without a rewrite.

Not chosen:

- **Neon:** $0.106 per CU-hour and $0.35 per GB a month [N1]. Cheap when idle, but open event streams keep the database awake during the day. A good second choice.
- **Cloudflare Workers and Durable Objects:** good for live rooms, but the core uses Node file and process functions, and this would mean a second runtime to support.
- **Liveblocks:** the paid plan starts at $25 a month, billed yearly, and adds $0.002 per collaboration minute after the included credit [LB]. Decision 2A needs only ordered writes and presence.
- **Hocuspocus:** version 4 is active and MIT licensed [HP]. It is the first choice if decision 2 becomes B.

A backup that was never restored does not count. The deploy slice restores the database into an empty server and opens a project from it.

### License boundary (issue #55)

| AGPL, in the core | Commercial, in `ee/` |
|---|---|
| Canvas, runtime, file format, layout engine, lint | Accounts, workspaces, roles, invitations |
| `ProjectStore` and the file system version | Cloud store, quota, audit log |
| Compare logic and local compare | Cloud history, retention, share links |
| `irsim export` and a manual static preview (issue #50) | Automatic previews for each pull request |
| CLI, `irsim cloud` commands, plugins, the public API description | MCP server, API server, WebMCP adapter, billing later |

- The cloud app combines AGPL code with commercial code in one program. Kafbit can do that with code it owns. For code from others under AGPL it needs their permission. The git history shows two outside accounts, `ox-youssef` (12 commits) and `aelaraby6` (2 commits). Whether they work for Kafbit is not known here.
- AGPL section 13 asks whoever runs a modified version for network users to offer them its source. The cloud app shows a "Source" link to the exact core commit it runs, whatever the legal answer is.
- Before the first outside user: written permission or a contributor agreement for past and new contributions, a list of dependency licenses, and a review by a lawyer. This plan is not legal advice.

## Defaults set by this plan

The owner can change any of these without changing the architecture.

- Audit events are kept for one year.
- An uploaded image is at most 10 MB, a board at most 1 MB.
- A deleted project can be recovered for 30 days.
- A share link is visible to workspace members by default. A public link needs an explicit choice, shows what it contains, and is not listed by search engines.
- Rate limit per connection: 120 calls a minute, and 20 renders a minute.
- No tracking of board content. Error reports leave out board source and comment text.

## Build slices

Each slice is one pull request. A slice that shows something new starts with its boards and the owner's approval of them.

| # | Slice | Check | Needs | Parallel with |
|---|---|---|---|---|
| 1 | **Compare logic in the core.** Two sets of files in; added, changed, removed and renamed boards out, with the import that caused a change | Tests: each case, a changed import, no baseline | nothing | 2, 3, 4 |
| 2 | **`ProjectStore` for boards, `shared/` and `canvas.json`.** Local behaviour stays the same | Existing tests pass; one contract test that every store must pass | nothing | 1, 3, 4 |
| 3 | **Board frames without the app origin.** Touch mode through messages, remove `allow-same-origin` | Browser test: a board script cannot read the app or call its API; Play, touch, comments and thumbnails work | nothing | 1, 2, 4 |
| 4 | **Remove the AI key boards** and the AI tab, and edit issue #45 | `design_canvas check` on page `cloud`; no board links to a removed one | nothing | 1, 2, 3 |
| 5 | **New and changed cloud boards** | Check passes; owner approves in irsim | decisions 1 to 6 | 6, 7 |
| 6 | **Comments and approvals behind `ProjectStore`** | Existing tests and the contract test | 2, and #114 and #117 merged, because they edit the same files | 5, 7 |
| 7 | **`ee/cloud` base:** app, Postgres schema, sign-in, workspaces, projects, `can()` | Permission table test; two-workspace test; CI rule that the core never imports `ee/` | decisions 1, 3, 7 | 5, 6 |
| 8 | **Deploy:** box, database, R2, Caddy, both domains, backup | A release and a rollback on the real box; a restored backup opens | 7, owner's accounts and domains | 9 |
| 9 | **Cloud store:** blobs, versions, quota | Contract test; two uploads at once cannot pass the limit; a failed upload leaves no version | 2, 7 | 8 |
| 10 | **Open a cloud project,** read only, with frames from the content domain | Browser test in light, dark and phone; a hostile test board gets nothing | 3, 5, 9 | 11 |
| 11 | **API and keys** | Two-workspace test over every route; revoked and expired keys fail; a write with an old base version is not stored | 5, 9 | 10 |
| 12 | **Shared editing:** layout, comments and approvals with live updates | Two browsers: both changes survive; a reconnect misses nothing | 6, 10 | 13, 14, 15 |
| 13 | **Remote MCP** and the Connect an agent screens | Claude Code and Codex each connect, read, write and answer a comment; a missing permission is refused | 11 | 12, 14, 15 |
| 14 | **`irsim cloud` commands** | Tests with two folders: clean merge, conflict, deleted board, interrupted push | 11 | 12, 13, 15 |
| 15 | **Render worker:** thumbnails and `check_board` | A board that loops forever is stopped; a board cannot reach a private address | 8, 9 | 12, 13, 14 |
| 16 | **History:** panel, names, compare, restore | Restore, then undo the restore, and get equal hashes | 1, 12 | 17, 18, 19 |
| 17 | **Comments to harness plugins** from the cloud, with a lease | A plugin killed in the middle does not lose the comment; a member cannot send to another member's agent | 12, 13 | 16, 18, 19 |
| 18 | **Settings:** members, roles, storage, audit log | Role changes work at once in an open browser and for a connected agent | 12 | 16, 17, 19 |
| 19 | **Presence:** people, selection, cursors | Two browsers; a closed tab disappears | 12 | 16, 17, 18 |
| 20 | **Share links** for one version (#50) | A later edit does not change the link; a revoked link stops working | 16 | 21 |
| 21 | **WebMCP adapter** | Works in Chrome with the trial; no error in a browser without it | 12 | 20 |
| 22 | **Beta gate:** legal note, terms, privacy, limits, security review | Issue #55 is closed; the review has no open high finding | all above except 21 | none |

Slices 1 to 4 can start before the owner answers. The owner already decided that keys go away, and the first three improve the local app too. Slice 1 is the first half of issue #51, and the local screen for it is a separate slice of that issue.

The first point where a team can use it is after slice 14: open a project, edit it together, connect an agent, push and pull.

## Risks

- **Board code from strangers.** This is the largest risk. Slices 3, 10 and 15 each include a hostile board as a test.
- **Two copies of the truth.** A team can edit a board in git and in the cloud. `irsim cloud status` shows both, and no command overwrites a change it cannot merge.
- **MCP clients differ.** Some do not support the newest sign-in. API keys are the way around it, and slice 13 lists which harness was tested with which method.
- **Text merging can produce a board that renders but is wrong.** Every merge is a version, so it can be compared and restored.
- **One box is one point of failure.** Acceptable for a beta by invitation, and stated to its users.
- **Chromium and the app share 4 GB.** The worker renders one board at a time. If memory runs out, the worker moves to its own box.
- **License.** Without contributor permission, the commercial server cannot ship on top of that code. The answer is needed before slice 22, and early is better.

## Sources

Read on 23 December 2026.

- [W1] WebMCP draft report: https://webmachinelearning.github.io/webmcp/
- [W2] WebMCP on Chrome Status: https://chromestatus.com/feature/5117755740913664 and the trial: https://developer.chrome.com/docs/ai/webmcp
- [M1] MCP 2026-07-28 changes: https://modelcontextprotocol.io/specification/2026-07-28/changelog
- [M2] MCP client registration: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
- [A1] Better Auth MCP plugin: https://better-auth.com/docs/plugins/mcp
- [A2] Better Auth API keys: https://better-auth.com/docs/plugins/api-key/advanced
- [C1] Claude Code MCP: https://code.claude.com/docs/en/mcp
- [C2] Claude Code channels: https://code.claude.com/docs/en/channels-reference
- [C3] Codex MCP: https://developers.openai.com/codex/mcp
- [H1] HTML standard, `sandbox`: https://html.spec.whatwg.org/multipage/iframe-embed-object.html
- [L1] Lightsail prices: https://aws.amazon.com/lightsail/pricing/
- [L2] Lightsail questions, database backups: https://aws.amazon.com/lightsail/faq/
- [R1] Resend limits: https://resend.com/docs/knowledge-base/account-quotas-and-limits
- [R2] R2 prices: https://developers.cloudflare.com/r2/pricing/
- [N1] Neon prices: https://neon.com/pricing
- [LB] Liveblocks prices: https://liveblocks.io/pricing
- [HP] Hocuspocus releases: https://github.com/ueberdosis/hocuspocus/releases
- AGPL section 13: `LICENSE` in this repository
