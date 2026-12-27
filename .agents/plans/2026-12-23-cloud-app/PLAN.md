# irsim Cloud: teams, shared editing and agents from outside

## Goal

A hosted irsim where a team opens a design project in the browser, edits it together, and connects its own coding agents to it.
irsim Cloud runs no agent and stores no AI provider key. Agents connect from outside through MCP, WebMCP, or an API with keys.
Every change is kept as a version that a person can compare and restore.

The local app stays free, works without an account, and does not depend on the cloud.

This is a plan. The owner answered nine decisions on 2026-12-25 and all six billing decisions on 2026-12-27. No plan decision is open. The build table says which pieces can start now.

## Decisions

### Decided by the owner on 2026-12-25

| Topic | Decision | What follows |
|---|---|---|
| Workspace content | A workspace holds several projects. Each project equals one `design/` folder | The boards need a project list and a project switcher |
| Editing together | Canvas, comments, approvals and versions. No live code editor | Agents and the local app change board HTML. No text merging library such as Yjs |
| Roles | Owner, Editor, Viewer | The Members boards change |
| Repository and cloud | They stay in step by pull and push on request | Nothing changes in a repository without a command |
| License of the hosted server | A private repository, not the `ee/` folder | The server cannot import code from this repository. See "Two repositories" |
| License of the protocol folder | MIT, for that folder only | The private server may import it. Pull request #150 adds the license file |
| An agent changes a board | The change shows at once. Anyone who can edit can undo it | Every agent write is a version. Nothing waits for a person to accept it, and approval comes afterwards, as in the local app |
| An agent or script that cannot open a sign-in page | It connects with a key that belongs to one person | The key can do no more than its person, stops when the person leaves, and shows who made each change |
| Who can use the cloud when it opens | Anyone who pays | This plan had recommended teams invited by Kafbit, free. Billing must now exist before the first outside team. See "Billing" |
| Pieces that need no answer | Start them | Pieces 3, 4, 5 and 6 |

### Decided by the owner on 2026-12-27 (billing)

| Topic | Decision | What follows |
|---|---|---|
| Seller (decision 1) | Polar as merchant of record | Polar hosts checkout, cards and invoices, collects sales tax and VAT, and handles payouts |
| Billable people (decision 2) | Each Owner and Editor. Viewers are not billed | Our server computes the billable count and syncs it to Polar seats |
| Trial (decision 3) | 14 day trial with a card | Polar recurring product trial with credit card required up front. No free plan |
| Price (decision 4) | 10 US dollars a month or 100 US dollars a year per person | Set both monthly and yearly recurring products in Polar |
| Failed payment or cancellation (decision 5) | 14 days, then read only, then deleted after 90 days with two warning emails first. After a cancellation, the 14 days start when the paid period ends | Our server enforces both 14 day windows, sends two warning emails during read only, and deletes after 90 days |
| First teams (decision 6) | Same price as everyone; a discount code can be given by hand | No special launch pricing logic needed; use Polar discount codes manually when desired |

### Open

None. All product and billing decisions are answered. Only the setup items below remain before deploying.

### Needed from the owner before the first deploy

- A private repository for the server, and who may read it. This plan creates none. It is needed before piece 7.
- The app domain. The boards show `irsim.app`; this plan does not know whether Kafbit owns it.
- A second registered domain only for board content, for example a name ending in `usercontent`. A subdomain of the app domain is not enough separation.
- An AWS account and a Cloudflare account for the project, and approval of about $54 a month (see Hosting).
- Google and GitHub sign-in apps, and an email sending account.
- A Polar account, approved for payouts. Approval can take time and is outside our control, so it starts first. See "Billing".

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

It does not cover a version of a whole project, named versions, a baseline to compare with, or a link that stays on one version. This plan adds them for the cloud.

Since this plan was first written, the local app got a part of this, for issue #51:

- `compareDesigns` compares two sets of design files and reads no disk (#121, merged).
- The change views show a board before and after, with fade and a heat map (#134, #135, #136, #138, merged). Their screens take two frame addresses and know nothing about git, so the cloud can use them.
- An approval keeps the files of the approved version in `.irsim/approved/` (#137, merged). It keeps only the last one per board, on one machine.

Local history is still git. There is no history panel, no named version and no restore.

### How the local app stores and moves data

| Data | Where | Code |
|---|---|---|
| Boards | `design/<Board>.html`, one flat folder, names unique | `app/src/lib/closure.ts` resolves imports |
| Pages, positions, sections | `design/canvas.json`, one file | `app/src/lib/canvas-file.ts`, one in-process lock |
| Shared styles, modules, images | `design/shared/` | `app/src/lib/shared-folder.ts` |
| Comments, replies, approvals, sessions, last approved files | `.irsim/`, not in git | `app/src/lib/comments-store.ts`, one in-process write queue |
| Undo | One browser tab | `app/src/canvas/history.ts` |
| Live updates | Server-sent events on `/api/events`, started by a file watcher | `app/src/lib/events.ts` |

Agents write board files on disk with their own tools. They use the HTTP API through `bin/lib/bridge.mjs` for comments, replies, approvals and checks. The same file serves the `design_canvas` tool over MCP on standard input and output. Plugins exist for Claude Code, Codex, OpenCode, Pi, Command Code and Antigravity. They claim comments by polling, and give them to the agent as a turn.

The cloud cannot reuse four things as they are:

1. The API has no sign-in. It trusts a request because it is local.
2. State is one folder and one process, held in `globalThis`.
3. The file path is the contract. An outside agent has no path to write to, so it needs tools to read and write a board.
4. Board frames run with `allow-scripts allow-same-origin` on the origin of the app (`app/src/canvas/frame.tsx` and four other files). A board script can call the app API as the user. That is acceptable for your own files on your own machine, and unsafe for boards from other people.

### What holds, and what drops

| Topic | Older plans | Now |
|---|---|---|
| Workspace as the tenant, invitations, switcher, audit log | Yes | Holds |
| 100 MB per workspace, reserve space before an upload | Yes | Holds |
| One AWS box, Postgres, R2, Docker Compose | Yes | Holds, with Lightsail Postgres in place of RDS |
| Better Auth with the organization plugin | Yes | Holds |
| Board content on its own domain | Yes | Holds, and is required from the first cloud release |
| Conflict becomes a variant | Yes | Holds for sync by a person. An agent first gets the conflict back and retries |
| Shared AI key, Mastra, AI providers, model settings, `ENCRYPTION_KEY` | Yes | Drops |
| Agent or AI chat inside the cloud app | Yes | Drops |
| Yjs and Hocuspocus | Yes | Drops. There is no live code editor |
| Five roles, or one role | Both | Three roles: Owner, Editor, Viewer |
| Visibility per page and per board | Yes | Later. Access is per workspace, plus share links |
| Polar billing and seats | Yes | Holds, and moves before the first outside team. All billing decisions are answered, see "Billing" |
| Cloud AI plan, credits, credit packs | Yes | Drops |
| Cloud Free plan | Yes | Drops. A new team gets a 14 day trial with a card instead |
| Cloud code in `ee/`, under the Kafbit Commercial License | Yes | Drops. The server is in a private repository |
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
- **Billing:** choose a plan, back from the checkout, the Billing tab (plan, seats, next payment), a failed payment, a read-only workspace after the subscription ended, and what an Editor sees when only an Owner can pay.
- **Share:** create a link to one version, choose who can open it, the public page, revoked and expired links.

Where the boards live: screens of the canvas (shared canvas, comments, versions, share dialog) stay in this repository, next to the code that draws them. Screens of the server (sign-in, workspace, members, agents, keys, storage, billing, audit log) move to the design folder of the private repository when it exists. The boards that are public today stay in the public git history.

Each has light, dark and phone states where the layout differs. `irsim-workflow` applies: boards first, then the owner's approval, then app code.

## Architecture

```
Browser ───────── HTTPS, server-sent events, WebSocket ──┐
Agent (MCP client) ─ HTTPS /mcp, OAuth or API key ───────┤
Harness plugin / irsim CLI ─ HTTPS /api/v1, API key ─────┤
Browser agent ─ WebMCP tools in the open page ───────────┤
                                                         ▼
PRIVATE                              irsim server: one service layer
                                     can(actor, action, resource)
                                      │          │           │
                                  Postgres       R2          │ HTTP, files in, result out
                                (metadata)   (content)       ▼
PUBLIC, AGPL     canvas app (pages for the browser)    irsim engine
                                                       (layout, checks, frames,
                                                        pictures; no secrets)

Board frames load from the content domain, which has no session and no API.
```

Every way in calls the same service functions. No tool, route or socket has its own permission logic or its own write path.

### Two repositories

| Public repository (this one) | Private repository |
|---|---|
| **Canvas app**, for local and for cloud projects, with history, compare, presence and the share dialog. AGPL | **Server:** accounts, workspaces, projects, roles, invitations, `can()` |
| **Engine:** layout, lint, imports of a board, compare, the frame document, `check`, pictures. AGPL | **Storage:** Postgres schema, R2, versions, quota, audit log |
| **CLI** with the `irsim cloud` commands, and the harness **plugins**. AGPL | **Ways in:** the API and event stream, API keys, OAuth, MCP server |
| **Protocol:** the written description of the API and the engine calls, with schemas and types. MIT | **Pages of the server:** sign-in, settings, members, keys, public share page |
| `irsim export` and the static preview of a pull request | Billing, deploy files, operations |

**The boundary has two sides, and both are network calls:**

1. *Client to server.* The canvas app, the CLI and the plugins call the server through the documented protocol. The local app answers the same project calls, so the canvas has one client.
2. *Server to engine.* The server sends a set of files over HTTP and gets a result: placed boards, a list of problems, a frame document, a picture. The engine keeps nothing, and has no database, no secret and no knowledge of accounts.

The rules that keep the boundary real:

- The server never imports, copies or bundles code from this repository, except the protocol folder, which is under MIT. A CI check in the private repository looks for it. This includes "only one function".
- The canvas app and the engine run in the cloud as released builds of this repository, without private changes. A fix is merged and released here first.
- The protocol describes files and results. It does not expose internal objects of the canvas.
- The server's own pages are built with libraries under permissive licenses. They do not import `app/src/ui`.
- Text merging in the server uses a permissively licensed library. The result is checked by the engine.

**What AGPL means for this boundary** (issue #55; not legal advice)

- If the server imported AGPL code, the two would very likely be one program. Its users could then ask for the source of the whole server, as far as the code belongs to others. That is why an import is not allowed.
- Separate programs that talk over a network are normally separate works. The FSF also says that very close communication, such as exchanging complex internal data, can make them one program, and that containers alone change nothing [F1]. So a small, documented protocol matters more than two repositories do.
- A browser that opens the canvas receives a copy of AGPL code. The canvas therefore shows a "Source" link to the exact public release it was built from. Section 13 asks the same for a modified version that people use over a network. Because every change is released here first, the link leads to the full source of what runs.
- Kafbit may use its own code under any license. It may not do that with code from others. The git history shows two outside accounts, `ox-youssef` and `aelaraby6`. Their changes are mostly in the bridge, the plugins and scripts. With this boundary none of that code enters the server, so the server does not wait for their permission.
- The protocol folder, and only that folder, is under MIT. It is new code by Kafbit. Both sides may use its types, and contributions to it are accepted under MIT only.
- Others may run the public parts, and may write their own server for the protocol. What stays private is the server, not the idea.
- A lawyer reads this boundary before the first outside user.

**The `ee/` folder** has only a license and a README today. Both describe a plan that no longer holds. A small pull request removes the folder and its sentence in the main README.

**This repository is public, and so is this plan.** Detailed plans for the server, prices and operations go in the private repository once it exists.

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
| Choose a plan, pay, cancel, see invoices | yes | no | no | no |

- `can()` also reads the state of the subscription. A workspace that is not paid is read only for everyone, and its Owner can still pay, export and delete.
- `can()` is one table-driven function. Its test covers every row above for every way in.
- Data access functions take the actor and filter by workspace. Postgres row-level security is not used in the first release. Instead, one test creates two workspaces and calls every route and tool of one with the credentials of the other. Each call must answer "not found".

### Sign-in

- Better Auth on Postgres: email code, Google and GitHub. No passwords. The organization plugin gives workspaces, members and invitations.
- `irsim cloud login` opens the browser for approval and stores the credential in the user's config folder with private file permissions, never in the repository.
- Email goes through Resend. Its free plan allows 100 emails a day and 3,000 a month [R1]. That was enough for invited teams. With open sign-up, sign-in codes can pass 100 a day, so sending is watched and the paid plan is ready before the opening.
- Anyone can now create an account. Sign-in codes and new accounts are limited per address and per network from the first day.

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
| `subscription` | workspace, plan, seats, state, end of the paid period, id at the payment provider. No card data |
| `billing_event` | id of each message from the payment provider, so a message that arrives twice counts once |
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
2. It changed, but in other lines: the server merges the three texts, asks the engine to render the result, and stores it if it renders without errors.
3. It changed in the same lines, or the merged board fails to render: nothing is stored. An agent gets both texts back and tries again. A person who pushes gets the choice to keep one, or to add theirs as a variant.

No case overwrites a change silently or writes conflict markers into a board.

### Versioning

- A version covers the whole project: a number, and the list of files that changed. Board history is the versions that touch that board or a board it imports.
- An agent write, a push and a restore each make one version. Canvas moves by one person are grouped until 30 seconds without a move.
- A person can name a version, for example "Sent for review". A named version is kept until its name is removed.
- Unnamed versions older than 90 days are removed, oldest first. A price plan can change this later.
- Restore makes a new version with the old content, for one board or the whole project. Nothing is erased, so a restore can be undone.
- Compare takes any two versions, or an approved board and its current state. It lists added, changed, removed and renamed boards, and opens one board with before and after, fade and the heat map.
- The compare logic is the merged `compareDesigns`. The canvas shows the result in the change views that exist. Both are public.
- A share link points to one version and never moves to a newer one (issue #50).

### MCP

- The MCP server is in the private repository. One address, `/mcp`, over Streamable HTTP. The current specification is 2026-07-28. It has no sessions and no handshake, and each request carries its own version [M1]. That suits this server, because no state is kept between calls. Older clients are answered by the official SDK in the older protocol where it supports that.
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

- WebMCP is an addition, and nothing depends on it. It is the last piece.
- It registers a small set of tools for the open page: read the selected board, list comments, write a reply, and select a board. They call the same API as the buttons, with the session and role of the signed-in person.
- Tools that write ask the person in the page before they run. Board text and comments are marked as untrusted content.
- The adapter is part of the canvas app, so it is public. One file holds the browser API behind a feature check, so a change in the draft touches one file. It uses only the new API.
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
- One feature must change first: touch mode in Play reaches into the frame document (`contentDocument` in `app/src/canvas/play-view.tsx`). It moves into the board runtime and uses messages, like comment picking.
- The engine opens boards in Chromium for thumbnails and `check_board`. This part runs in its own container with no secrets, no access to the database, the cloud metadata address or private networks, and a time and memory limit. It renders one board at a time.

### Billing

The cloud opens to anyone who pays, so a team must be able to pay, change its seats, cancel and get an invoice without help.

What the design needs, whatever the owner decides:

- The subscription belongs to the workspace, not to a person. An Owner manages it.
- The payment provider hosts the checkout and the page for cards and invoices. irsim stores no card data.
- The server learns about a payment from signed messages of the provider. It checks the signature, accepts a message twice without harm, and asks the provider once a day in case one was lost. The page a person returns to after the checkout gives no access by itself.
- A failed or ended payment does not delete work by itself. The workspace becomes read only first, as in decision 5, and export and `irsim cloud pull` keep working.
- Billing code is in the private repository. The canvas app and the engine know only "read only, because", which the protocol carries as a reason.
- The local app has no plan, no price and no account.

**Billing decisions**

| | Question | Owner answer | Status |
|---|---|---|---|
| 1 | Who sells to the customer? | Polar (merchant of record). Polar handles sales tax, VAT, checkout, cards and invoices. | Decided 2026-12-27 |
| 2 | What does a team pay for? | Each Owner and Editor. Viewers are not billed. | Decided 2026-12-27 |
| 3 | Can someone try it before paying? | A 14 day trial with a card. No free plan. | Decided 2026-12-27 |
| 4 | What is the price? | 10 US dollars a month or 100 US dollars a year per person. | Decided 2026-12-27 |
| 5 | What happens when a payment fails or a team cancels? | 14 days, then read only, then deleted after 90 days with two warning emails first. After a cancellation, the 14 days start when the paid period ends. | Decided 2026-12-27 |
| 6 | Do the first teams pay the full price? | Same price as everyone; a discount code can be given by hand. | Decided 2026-12-27 |

**Polar documentation check (2026-12-27) and mismatches**

Polar supports seat-based recurring subscriptions (`seat_based` price type) [P3], recurring product trials with a credit card required up front [P4], and a configurable grace period for benefit revocation on failed payments [P6]. Three details do not match the owner's answers directly, and our server must bridge them:

1. **Owner and Editor billed, Viewers free.** Polar's seat-based model separates the paying team customer from members who claim seats, and has its own member roles (`owner`, `billing_manager`, `member`) [P3]. It does not know irsim's `Owner`, `Editor` and `Viewer` roles. Our server must count only `Owner` and `Editor` members, sync that seat count to the Polar subscription (Polar allows changing seat counts while `active` or `trialing`, with proration) [P3, P7], and make sure Viewers never take a paid seat or change billing.
2. **Failed payment: 14 days, then read only.** On a failed renewal Polar sets the subscription to `past_due`, sends payment recovery emails, and by default revokes benefits at once. Under **Settings → Subscriptions → Grace period for benefit revocation** (`subscription_settings.benefit_revocation_grace_period`), Polar offers 2, 7, 14 or 21 days, so 14 days is supported [P6]. However, Polar's automatic retry schedule stays fixed at 4 attempts over 21 days (after 2, 5, 7 and 7 days) [P6]. The grace period does not shorten the retries and does not keep the subscription status as `active`. Our server must switch the workspace to read only at day 14 of `past_due` even while Polar keeps retrying up to day 21, and restore full access if a later retry succeeds (`subscription.active`).
3. **Cancellation: 14 days after the paid period ends, then read only.** In Polar, a normal cancellation sets `cancel_at_period_end: true`: the subscription stays active until the end of the paid period (`current_period_end`), then ends and revokes benefits at once (an immediate revoke also ends benefits at once) [P8]. Polar has no built-in 14 day grace period after a cancellation ends. Our server must track the end of the paid period (from the Polar webhooks) and keep the workspace usable for 14 days after it before switching it to read only in `can()`, then delete the team's data 90 days after read only begins (with two warning emails first).

One smaller note: Polar does not support switching plans during an active trial. That only matters if a team tries to switch between monthly and yearly billing during the 14 day trial.

Starter fees at Polar are 5% and 50 cents a payment (with +1.5% for cards issued outside the US) [P1]. At $10 per person per month, Polar's fixed 50 cents is 10% for a single-person team before any non-US card fee.

Terms, the refund rule and the privacy page depend on decisions 1, 3 and 5. The lawyer who reads the boundary reads them too.

### Hosting

| Part | Choice | Price (checked 23 December 2026) |
|---|---|---|
| Server, canvas app, engine | One Lightsail Linux box, 4 GB memory, 2 vCPU, Docker Compose, Caddy | $24 a month [L1] |
| Database | Lightsail managed Postgres, 2 GB, the smallest size with encryption | $30 a month [L1], with backups of the last 7 days [L2] |
| Files | Cloudflare R2 | 10 GB free, then $0.015 per GB a month. New subscriptions from 1 January 2027, and existing ones from 15 March 2027, pay $0.0185. No charge for data out [R2] |
| Email | Resend | Free up to 100 a day [R1] |
| Payments | Billing decision 1 | A share of each payment, no fixed cost to start [P1] |

This is about $54 a month before domains. The box and the database run in one region. Postgres, the S3 API and Docker are standard, so the service can move to another host without a rewrite.

Not chosen:

- **Neon:** $0.106 per CU-hour and $0.35 per GB a month [N1]. Cheap when idle, but open event streams keep the database awake during the day. A good second choice.
- **Cloudflare Workers and Durable Objects:** good for live rooms, but the core uses Node file and process functions, and the engine would still need a Node host.
- **Liveblocks:** the paid plan starts at $25 a month, billed yearly, and adds $0.002 per collaboration minute after the included credit [LB]. Editing without a code editor needs only ordered writes and presence.
- **Hocuspocus:** version 4 is active and MIT licensed [HP]. It is the first choice if a live code editor is added later.

A backup that was never restored does not count. The deploy piece restores the database into an empty server and opens a project from it.

## Defaults set by this plan

The owner can change any of these without changing the architecture.

- Audit events are kept for one year.
- An uploaded image is at most 10 MB, a board at most 1 MB.
- A deleted project can be recovered for 30 days.
- A share link is visible to workspace members by default. A public link needs an explicit choice, shows what it contains, and is not listed by search engines.
- Rate limit per connection: 120 calls a minute, and 20 renders a minute.
- No tracking of board content. Error reports leave out board source and comment text.

## Build pieces

Each piece is one pull request. A piece that shows something new starts with its boards and the owner's approval of them.
State on 2026-12-27, read from the pull requests and `main`.

| # | Piece | Repository | State | Check | Needs |
|---|---|---|---|---|---|
| 1 | **Compare two versions of a design** | public | **Built.** #121 is merged, and the local change views on top of it too (#134 to #138) | Tests in #121 | nothing |
| 2 | **Engine functions that take files, not a folder:** imports of a board, layout, lint, frame document. The local app calls the same functions | public | Not started. #127 is merged, so this is unblocked | Existing tests pass; the same files from disk and from memory give equal results | nothing |
| 3 | **Board frames without access to the app.** Touch mode through messages, remove `allow-same-origin` in five files | public | **Built.** #147 is merged (2026-12-25) | Browser test: a board script cannot read the app or call its API; Play, touch, comments, change views and thumbnails work | nothing |
| 4 | **Remove the 11 AI key boards** and the AI tab, and edit issue #45 | public | **Built.** #148 is merged (2026-12-25) | `design_canvas check` on page `cloud`; no board links to a removed one | nothing |
| 5 | **Remove `ee/`** and its sentence in the README, and update issue #55 | public | **Built.** #149 is merged (2026-12-25) | No file names `ee/` except old plans | nothing |
| 6 | **Protocol, and a canvas client without fixed addresses.** Projects, files, layout edits, comments, approvals, events | public | **Built.** #150 is merged (2026-12-25) | The local app works through the client; a contract test runs against the local server and can run against any other | nothing |
| 7 | **Server base:** schema, sign-in, workspaces, projects, three roles, `can()` | private | Not started | Permission table test; two-workspace test; CI check that no public code is imported | the private repository, and 6 (merged) |
| 8 | **New and changed cloud boards** | both | Not started | Check passes; the owner approves in irsim | 4 (merged). Billing decisions 1 to 5 are decided |
| 9 | **Engine as a program:** HTTP calls, container image, Chromium with limits | public | Not started. #139 is merged with code that draws boards to pictures | A board that loops forever is stopped; a board cannot reach a private address | 2 |
| 10 | **Deploy:** box, database, R2, both domains, backup | private | Not started | A release and a rollback on the real box; a restored backup opens | 7, the owner's accounts and domains |
| 11 | **Cloud store:** files, versions, quota | private | Not started | Two uploads at once cannot pass the limit; a failed upload leaves no version | 7 |
| 12 | **Open a cloud project,** read only, with frames from the content domain | both | Not started | Browser test in light, dark and phone; a hostile test board gets nothing | 3 (merged), 6 (merged), 8, 9, 11 |
| 13 | **API and keys** | private | Not started | Two-workspace test over every route; revoked keys fail; a write with an old base version is not stored | 8, 11 |
| 14 | **Shared editing:** layout, comments and approvals with live updates | both | Not started | Two browsers: both changes survive; a reconnect misses nothing; the contract test of piece 6 passes | 12 |
| 15 | **Remote MCP** and the Connect an agent screens | private | Not started | Claude Code and Codex each connect, read, write and answer a comment | 13 |
| 16 | **`irsim cloud` commands:** login, link, status, pull, push | public | Not started | Two folders: clean merge, conflict, deleted board, interrupted push | 13 |
| 17 | **History:** panel, names, compare, restore | both | Not started. The compare screens exist | Restore, then undo the restore, and get equal hashes | 14 |
| 18 | **Comments to harness plugins** from the cloud, with a lease | both | Not started | A plugin killed in the middle does not lose the comment; a member cannot send to another member's agent | 14, 15 |
| 19 | **Settings:** members, roles, storage, audit log | private | Not started | A role change works at once in an open browser and for a connected agent | 14 |
| 20 | **Billing:** checkout, seats (Owner + Editor, Viewers free), 14 day card trial, $10/month or $100/year, Billing tab, 14 days then read only (after failed payment or after the paid period ends on cancellation), delete after 90 days read only with two warning emails | private | Not started | With Polar's sandbox: pay, add an Editor, add a Viewer (not billed), fail a payment (read only after 14 days, recovers if a later retry succeeds), cancel (14 days after paid period ends, then read only), delete after 90 days with two warning emails, pay again; a message that arrives twice or with a false signature changes nothing; an unpaid workspace can still export and pull | 7, 8, 13, 19, an approved Polar account |
| 21 | **Opening gate:** legal check of the boundary, terms, refunds, privacy, limits against abuse, security review | both | Not started | Issue #55 is closed; the review has no open high finding; a real payment and a refund work on the live service | 1 to 20 |
| 22 | **Presence:** people, selection, cursors | both | Not started | Two browsers; a closed tab disappears | 14 |
| 23 | **Share links** for one version | both | Not started. #126, #127 and #139 (static preview and review screens for pull requests) are merged | A later edit does not change the link; a revoked link stops working | 17 |
| 24 | **WebMCP adapter** | public | Not started | Works in Chrome with the trial; no error in a browser without it | 14 |

**What the answer "anyone who pays" moves:**

- Billing is a new piece, 20. It comes right after Settings (19), because seats are counted from members and roles.
- The gate moves from the last place to 21, right after billing. No outside team gets in before both. Terms, refunds and protection against abuse now belong to it, because strangers can sign up.
- Presence, share links and WebMCP move behind the gate, to 22, 23 and 24. A team can pay for and use the cloud without them, so they no longer delay the first income. If the owner wants one of them on the first day, it moves back before 21.
- The Billing tab and the read-only states join the new boards in piece 8. The other boards of piece 8 do not wait for the billing decisions.
- `can()` in piece 7 has a place for "read only" from the start, so billing does not change every route later.
- Opening an account with the payment provider starts now, because its approval takes time.
- Pieces 2 to 18 keep their numbers and order.

**Remaining pieces in order (on 2026-12-27):**

Pieces 1, 3, 4, 5 and 6 are merged (`#121`, `#147`, `#148`, `#149`, `#150`). Remaining:

1. **Ready now (public):** 2 (engine functions taking files). Then 9 (engine as a program).
2. **After the private repository exists:** 7 (server base), 8 (new and changed cloud boards), 10 (deploy), 11 (cloud store), 12 (open a cloud project), 13 (API and keys), 14 (shared editing), 15 (remote MCP), 16 (`irsim cloud` commands).
3. **First usable point for Kafbit's own team** (after piece 16).
4. **Before the first outside team:** 17 (history), 18 (comments to harness plugins), 19 (settings), 20 (billing), 21 (opening gate).
5. **After opening:** 22 (presence), 23 (share links), 24 (WebMCP adapter).

The first point where Kafbit's own team can use it is after piece 16: open a project, edit it together, connect an agent, pull and push. The first outside team comes after piece 21, which includes billing (piece 20).

## Risks

- **Board code from strangers.** This is the largest risk. Pieces 3, 9 and 12 each include a hostile board as a test.
- **Two copies of the truth.** A team can edit a board in git and in the cloud. `irsim cloud status` shows both, and no command overwrites a change it cannot merge.
- **MCP clients differ.** Some do not support the newest sign-in. API keys are the way around it, and piece 15 lists which harness was tested with which method.
- **Text merging can produce a board that renders but is wrong.** Every merge is a version, so it can be compared and restored.
- **One box is one point of failure.** People now pay for the service, so the opening gate checks a restore on the real box, and the terms state what is promised about availability.
- **Chromium and the app share 4 GB.** The engine renders one board at a time. If memory runs out, the engine moves to its own box.
- **The boundary wears away.** One import of a public function into the server is enough to weaken it. The CI check in piece 7 and the legal check in piece 21 guard it.
- **Two repositories move at different speeds.** The server names the public release it was tested with. The protocol has a version, and the server accepts the previous one too, because people update the CLI and plugins late.
- **The payment provider says no, or closes the account.** The server keeps its own record of who has paid until when, and one file talks to the provider, so a second provider does not change the rest.
- **The first outside users are strangers who pay.** There is no friendly beta that finds problems first. Kafbit's own team uses the cloud from piece 16 on, and the gate in piece 21 is stricter for this reason.

## Sources

Read on 23 December 2026. [F1] was read on 25 December 2026, from an archived copy because the site did not answer. [P1] to [P5] were read on 25 December 2026. [P6] to [P8] were checked on 27 December 2026.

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
- [P1] Polar fees: https://polar.sh/docs/merchant-of-record/fees
- [P2] Polar payout countries: https://polar.sh/docs/merchant-of-record/supported-countries
- [P3] Polar seats: https://polar.sh/docs/features/seat-based-pricing
- [P4] Polar trials: https://polar.sh/docs/features/trials
- [P5] Paddle price: https://www.paddle.com/pricing
- [P6] Polar failed payments and benefit revocation grace period: https://polar.sh/docs/features/subscriptions/recovering-failed-payments
- [P7] Polar updating subscriptions (seats and trials): https://polar.sh/docs/features/subscriptions
- [P8] Polar subscription cancellations: https://polar.sh/docs/features/subscriptions
- [F1] FSF questions about the GPL, "mere aggregation" and containers: https://www.gnu.org/licenses/gpl-faq.html#MereAggregation
- AGPL section 13: `LICENSE` in this repository
