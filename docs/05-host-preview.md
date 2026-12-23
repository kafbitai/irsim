# 05 · Host the preview, with a link on every pull request

`irsim export` writes static files ([03](03-preview-site.md)). This page puts them on Cloudflare: a
link per pull request, a stable link for `main`, and one comment on the pull request that lists the
changed boards. No irsim server, agent or browser runs in CI.

## Which Cloudflare product

Use **Workers static assets**, with **Previews** for pull requests. Checked on 23 December 2026:

| | Workers static assets | Pages |
|---|---|---|
| Files per version or site | [20,000 free, 100,000 paid](https://developers.cloudflare.com/workers/platform/limits/#static-assets) | [20,000 free, 100,000 paid](https://developers.cloudflare.com/pages/platform/limits/#files) |
| Size of one file | [25 MiB](https://developers.cloudflare.com/workers/platform/limits/#static-assets) | [25 MiB](https://developers.cloudflare.com/pages/platform/limits/#file-size) |
| Previews | [100 per Worker free, 500 paid](https://developers.cloudflare.com/workers/previews/#limits), then the one unused for longest is deleted | [Deleted after 30 days, except the newest 100](https://developers.cloudflare.com/pages/platform/limits/#preview-deployments) |
| Login on the stable link and the previews | [One setting for both](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker) | [Two Access applications, set up in several steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain) |

Requests to static assets are [free and unlimited](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
The one setting for the login is the reason to pick Workers. The export has two files per board at
most, plus the runtime and `shared/`, so a design folder of thousands of boards fits in both.

## Before the first upload: ask for a login

**The boards of a private repository must not be public. A Worker and its previews are public until
you turn on Cloudflare Access.** `noindex` only keeps search engines away. Do these steps in this
order, so no board is public for a moment:

1. In the project, add `.github/irsim-preview/wrangler.jsonc`. `name` becomes part of the links.

   ```jsonc
   {
     "name": "design-preview",
     "compatibility_date": "2026-12-23",
     "workers_dev": true,
     "assets": { "directory": "./site" },
     "previews": {}
   }
   ```

2. Create the Worker with an empty page, from your machine:

   ```bash
   cd .github/irsim-preview
   mkdir -p site && echo 'Empty' > site/index.html
   npx wrangler@4.177.0 login
   npx wrangler@4.177.0 deploy
   ```

   It prints the stable link, `https://design-preview.<subdomain>.workers.dev`. Do not commit `site/`.
3. Turn on Zero Trust for the account if it is off
   ([setup](https://developers.cloudflare.com/cloudflare-one/setup/)).
4. In the dashboard, open **Workers & Pages**, the Worker, **Access**, **Protect this Worker behind
   Access**. Choose **All traffic**, not Previews only, so the stable link asks too. Choose who may
   sign in: members of the Cloudflare account, or an email domain
   ([policy options](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#policy-options)).
5. Open the stable link in a private window. It must show the login page, not `Empty`.
6. In the GitHub repository, add:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `CLOUDFLARE_API_TOKEN` | a token of this account that may edit Workers Scripts, and nothing else |
   | Secret | `CLOUDFLARE_ACCOUNT_ID` | the account id |
   | Variable | `IRSIM_PREVIEW_URL` | the stable link from step 2, without a slash at the end |

The workflow below stops before an upload when the stable link does not ask for a login.

## Install irsim in CI

The export uses only Node 22 or newer and git, so a checkout of irsim at a release tag is enough:

```bash
git clone --depth 1 --branch v0.13.0 https://github.com/kafbit/irsim /tmp/irsim
node /tmp/irsim/bin/irsim export --out site --base origin/main
```

`--base` is new after 0.12.0. Use the first release that has it, or a full commit id until then.
`install.sh --version <v>` works too, and downloads the whole canvas server, which CI does not need.

## Example workflow

Save it as `.github/workflows/design-preview.yml` in the project. Change `design/**` if the design
folder has another name, and `main` if the default branch has another name.

```yaml
name: design preview

on:
  pull_request:
    types: [opened, synchronize, reopened, closed]
    paths: ['design/**']
  push:
    branches: [main]
    paths: ['design/**']

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: design-preview-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

env:
  CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
  CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
  WRANGLER: npx --yes wrangler@4.177.0
  PREVIEW: pr-${{ github.event.pull_request.number }}

jobs:
  deploy:
    # A pull request from a fork gets no secrets, so it gets no preview.
    if: >-
      github.event_name == 'push' ||
      (github.event.action != 'closed' &&
      github.event.pull_request.head.repo.full_name == github.repository)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # --base needs the commit where the branch left the base
      - uses: actions/checkout@v4
        with:
          repository: kafbit/irsim
          ref: v0.13.0
          path: .irsim-cli
      - uses: actions/setup-node@v4
        with:
          node-version: 24

      - name: Stop when the site does not ask for a login
        env:
          SITE: ${{ vars.IRSIM_PREVIEW_URL }}
        run: |
          to="$(curl -s -o /dev/null -A irsim-preview-check -w '%{redirect_url}' "$SITE/")"
          case "$to" in
            https://*.cloudflareaccess.com/*) ;;
            *) echo "::error::$SITE does not ask for a login. Turn on Cloudflare Access for all traffic of the Worker first."; exit 1 ;;
          esac

      - name: Build the site
        env:
          BASE: ${{ github.base_ref }}
          TITLE: ${{ github.event_name == 'push' && 'Design' || format('Design of pull request {0}', github.event.pull_request.number) }}
        run: |
          node .irsim-cli/bin/irsim export --out .github/irsim-preview/site \
            --title "$TITLE" ${BASE:+--base "origin/$BASE"}

      - name: Deploy the stable link
        if: github.event_name == 'push'
        working-directory: .github/irsim-preview
        run: $WRANGLER deploy

      - name: Deploy the preview
        if: github.event_name == 'pull_request'
        id: preview
        working-directory: .github/irsim-preview
        run: |
          url="$($WRANGLER preview --name "$PREVIEW" --json | jq -er '.preview.urls[0]')"
          to="$(curl -s -o /dev/null -A irsim-preview-check -w '%{redirect_url}' "$url/")"
          case "$to" in
            https://*.cloudflareaccess.com/*) ;;
            *) $WRANGLER preview delete --name "$PREVIEW" --skip-confirmation
               echo "::error::The preview did not ask for a login, so it was deleted."; exit 1 ;;
          esac
          echo "url=${url%/}" >> "$GITHUB_OUTPUT"

      - name: Comment on the pull request
        if: github.event_name == 'pull_request'
        uses: actions/github-script@v7
        env:
          URL: ${{ steps.preview.outputs.url }}
          MAIN: ${{ vars.IRSIM_PREVIEW_URL }}
        with:
          script: |
            const changes = JSON.parse(require('fs').readFileSync('.github/irsim-preview/site/changes.json', 'utf8'))
            const { URL: url, MAIN: main } = process.env
            const marker = '<!-- irsim design preview -->'
            const page = (board) => `[${board.name}](${url}/#/board/${encodeURIComponent(board.page)}/${board.name})`
            const old = (board) => `[before](${url}/${board.frame})`
            const list = (title, items, line) => {
              if (items.length === 0) return []
              const more = items.length > 30 ? [`- and ${items.length - 30} more`] : []
              return [`**${title}: ${items.length}**`, '', ...items.slice(0, 30).map((item) => `- ${line(item)}`), ...more, '']
            }
            const reached = ({ changes }) => changes.every(({ kind }) => kind === 'import' || kind === 'shared')
            const pair = ({ before, after }) => `${page(after)} (${old(before)})`
            const body = changes.status === 'no-baseline'
              ? ['The base branch has no boards to compare with.']
              : [
                  ...list('Changed', changes.changed.filter((item) => !reached(item)), pair),
                  ...list('Added', changes.added, page),
                  ...list('Renamed', changes.renamed, (item) => `${pair(item)}, was ${item.before.name}`),
                  ...list('Removed', changes.removed, (board) => `${board.name} (${old(board)})`),
                  `${changes.changed.filter(reached).length} more boards changed only through a board they import or a shared file. ${changes.unchanged} did not change.`,
                ]
            const text = [marker, `### [Open the design preview](${url})`, '', ...body, '', `The design on the base branch: ${main}`].join('\n')
            const issue = { ...context.repo, issue_number: context.issue.number }
            const comments = await github.paginate(github.rest.issues.listComments, issue)
            const mine = comments.find((comment) => comment.user.type === 'Bot' && comment.body.startsWith(marker))
            if (mine) await github.rest.issues.updateComment({ ...context.repo, comment_id: mine.id, body: text })
            else await github.rest.issues.createComment({ ...issue, body: text })

  remove:
    if: >-
      github.event_name == 'pull_request' && github.event.action == 'closed' &&
      github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - working-directory: .github/irsim-preview
        run: $WRANGLER preview delete --name "$PREVIEW" --skip-confirmation
```

## Links

- `https://design-preview.<subdomain>.workers.dev`: the boards on `main`.
- `https://pr-<n>-design-preview.<subdomain>.workers.dev`: the boards of pull request `<n>`, always
  the last push. It is deleted when the pull request closes.
- `/#/board/<page>/<Board>`: one board. `/#/page/<page>`: one page.
- `/base/b/<Board>.html`: the old version of a changed or removed board.
- `/changes.json`: what changed. It asks for the login too.

## Good to know

- Anyone who can push a branch to the repository can change the workflow and use the secrets, so the
  token must be able to edit Workers and nothing else.
- Boards run scripts. The preview has no server code and no data, so a board can only reach what the
  browser of the person who opened it can reach.
- One change in a shared stylesheet makes every board a changed board, and the site then has two
  frames for each. A project with 831 boards gave 1,659 files and 304 MB in that case, with no file
  over 0.6 MB. Wrangler does not upload a file again that Cloudflare already has.
- A pull request that takes back all its board changes no longer matches `paths`, so its last comment
  stays.
- On another host, upload the same folder, ask for a login there, and send `X-Robots-Tag: noindex`.
  `_headers` is read by Cloudflare only.
