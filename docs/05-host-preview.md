# 05 · Host the preview, with a link on every pull request

`irsim export` writes static files ([03](03-preview-site.md)). This page puts them on Cloudflare: a
link per pull request, a stable link for `main`, and one comment on the pull request that lists the
changed boards. No irsim server or agent runs in CI. The browser that is already on the runner makes the
pictures of the overview.

## Which Cloudflare product

Use **Workers static assets**, with **Previews** for pull requests. Checked on 23 December 2026:

| | Workers static assets | Pages |
|---|---|---|
| Files per version or site | [20,000 free, 100,000 paid](https://developers.cloudflare.com/workers/platform/limits/#static-assets) | [20,000 free, 100,000 paid](https://developers.cloudflare.com/pages/platform/limits/#files) |
| Size of one file | [25 MiB](https://developers.cloudflare.com/workers/platform/limits/#static-assets) | [25 MiB](https://developers.cloudflare.com/pages/platform/limits/#file-size) |
| Previews | [100 per Worker free, 500 paid](https://developers.cloudflare.com/workers/previews/#limits), then the one unused for longest is deleted | [Deleted after 30 days, except the newest 100](https://developers.cloudflare.com/pages/platform/limits/#preview-deployments) |
| Login on the stable link and the previews | [One setting for both](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker) | [Two Access applications, set up in several steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain) |

Requests to static assets are [free and unlimited](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
The one setting for the login is the reason to pick Workers. The export has one file per
board, plus the runtime and `shared/`, so a design folder of thousands of boards fits in both.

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

### What protects a preview before it exists

- Without Access, [preview URLs are public](https://developers.cloudflare.com/workers/previews/#access-control).
- **All traffic** on the Worker
  [covers every domain of the Worker, previews included](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker),
  and every request is checked before the Worker runs. It is a rule for the Worker, not for one URL, so
  it also covers a preview that is made later. Access
  [protects static assets too](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#ctxaccess-limitations).
- **Protect all Workers** on the account
  [also covers Workers made later](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-all-workers).
- An Access application for only the stable hostname does not cover previews. An application for a
  hostname [wins over the rule of the Worker](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#understand-access-hierarchy),
  so one that lets everyone in can open a URL again.

So a login on the stable link does not prove a login on a preview. Cloudflare has no option to refuse
an upload without Access. The workflow closes that gap itself: each run first uploads an empty page as
the preview `login-check`, and checks the URLs that Wrangler returns, the one of the deployment
included. It uploads the boards only when all of them ask for a login. After the upload it checks the
URLs of the real preview too, for a hostname application that opens only those.

## Install irsim in CI

The export uses only Node 22 or newer and git, so a checkout of irsim at a release tag is enough:

```bash
git clone https://github.com/kafbitai/irsim /tmp/irsim
git -C /tmp/irsim checkout <full commit id>
node /tmp/irsim/bin/irsim export --out site --base origin/main --pictures --cache .irsim-pictures
```

`--pictures` needs a Chrome or Chromium. GitHub's `ubuntu-latest` runners
[have Chrome](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md#browsers-and-drivers),
so nothing is installed. On another runner, install one and set `IRSIM_BROWSER` to its path. Leave
`--pictures` and `--cache` out to run without a browser. [03](03-preview-site.md#pictures) says what is
rendered and what is reused.

No release has `--base` yet, so pin the full id of a commit that has it. Move to a release tag once
the release notes name `irsim export --base`.
`install.sh --version <v>` works too with such a release, and downloads the whole canvas server,
which CI does not need.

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
    # The workflow file too, so merging it fills the cache of main.
    paths: ['design/**', '.github/workflows/design-preview.yml']

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: design-preview-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

# The Cloudflare secrets are only on the steps that call wrangler, because the build runs the scripts of the boards.
env:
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
          repository: kafbitai/irsim
          ref: <full commit id> # the first release with export --base, once there is one
          path: .irsim-cli
      - uses: actions/setup-node@v4
        with:
          node-version: 24

      - name: Stop when the links do not ask for a login
        working-directory: .github/irsim-preview
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          SITE: ${{ vars.IRSIM_PREVIEW_URL }}
          PULL_REQUEST: ${{ github.event_name == 'pull_request' }}
        run: |
          cat > "$RUNNER_TEMP/login.sh" <<'EOF'
          # Succeeds when every URL redirects to the login of Cloudflare Access.
          asks_for_login() {
            [ "$#" -gt 0 ] || return 1
            for url in "$@"; do
              to="$(curl -s -o /dev/null -A irsim-preview-check -w '%{redirect_url}' "${url%/}/")"
              case "$to" in https://*.cloudflareaccess.com/*) ;; *) echo "$url does not ask for a login"; return 1 ;; esac
            done
          }
          EOF
          . "$RUNNER_TEMP/login.sh"
          asks_for_login "$SITE" || { echo "::error::Turn on Cloudflare Access for all traffic of the Worker first."; exit 1; }
          if [ "$PULL_REQUEST" = true ]; then
            mkdir -p site && echo 'Empty' > site/index.html
            urls="$($WRANGLER preview --name login-check --json | jq -er '.preview.urls[], .deployment.urls[]')"
            asks_for_login $urls || {
              echo "::error::Previews do not ask for a login, so no board was uploaded. Protect all traffic of the Worker, not only its hostname."
              exit 1
            }
            rm -rf site
          fi

      - name: Read the version of Chrome
        id: chrome
        run: echo "major=$(google-chrome --version | grep -oE '[0-9]+' | head -1)" >> "$GITHUB_OUTPUT"
      - name: Keep the pictures between runs
        uses: actions/cache@v4
        with:
          path: .irsim-pictures
          # A new entry when the pictures can differ. Otherwise the newest one of this branch, or of main.
          key: irsim-pictures-${{ steps.chrome.outputs.major }}-${{ hashFiles('.irsim-cli/bin/lib/**', '.irsim-cli/app/public/runtime/**') }}-${{ hashFiles('design/**') }}
          restore-keys: |
            irsim-pictures-

      - name: Build the site
        env:
          BASE: ${{ github.base_ref }}
          TITLE: ${{ github.event_name == 'push' && 'Design' || format('Design of pull request {0}', github.event.pull_request.number) }}
        run: |
          node .irsim-cli/bin/irsim export --out .github/irsim-preview/site \
            --title "$TITLE" --pictures --cache .irsim-pictures ${BASE:+--base "origin/$BASE"}

      - name: Deploy the stable link
        if: github.event_name == 'push'
        working-directory: .github/irsim-preview
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: $WRANGLER deploy

      - name: Deploy the preview
        if: github.event_name == 'pull_request'
        id: preview
        working-directory: .github/irsim-preview
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: |
          result="$($WRANGLER preview --name "$PREVIEW" --json)"
          . "$RUNNER_TEMP/login.sh"
          asks_for_login $(jq -r '.preview.urls[], .deployment.urls[]' <<< "$result") || {
            $WRANGLER preview delete --name "$PREVIEW" --skip-confirmation
            echo "::error::The preview stopped asking for a login, so it was deleted."
            exit 1
          }
          url="$(jq -er '.preview.urls[0]' <<< "$result")"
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
            const files = ({ causes }) => causes.map(({ path, name }) => `\`${(path ?? name).replaceAll('`', '')}\``).join(', ')
            const pair = ({ before, after }) => `${page(after)} (${old(before)})`
            const body = changes.status === 'no-baseline'
              ? ['The base branch has no boards to compare with.']
              : [
                  ...list('Changed', changes.changed, pair),
                  ...list('Added', changes.added, page),
                  ...list('Renamed', changes.renamed, (item) => `${pair(item)}, was ${item.before.name}`),
                  ...list('Removed', changes.removed, (board) => `${board.name} (${old(board)})`),
                  ...(changes.reached.count === 0 ? [] : [
                    `**Not edited, but they use a file that changed: ${changes.reached.count}**`,
                    '',
                    ...changes.reached.files.slice(0, 30).map((file) => `- ${files(file)}: ${file.boards.length}`),
                    '',
                  ]),
                  `${changes.unchanged} did not change.`,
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
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: $WRANGLER preview delete --name "$PREVIEW" --skip-confirmation
```

## Links

- `https://design-preview.<subdomain>.workers.dev`: the boards on `main`.
- `https://pr-<n>-design-preview.<subdomain>.workers.dev`: the boards of pull request `<n>`, always
  the last push. It is deleted when the pull request closes.
- `/#/board/<page>/<Board>`: one board. `/#/page/<page>`: one page.
- `/base/b/?board=<Board>`: the old version of a changed, renamed or removed board.
- `/changes.json`: what changed. It asks for the login too.

## One address for each branch, or one store for all

A browser keeps a file by its address. The preview of a branch has the same address after every push, so a refresh
loads one file and a new push loads only what changed. Wrangler also
[uploads only the files that Cloudflare does not have yet](https://developers.cloudflare.com/workers/static-assets/direct-upload/),
because it compares their content. This needs no setup, and it is the choice to start with. The first visit to the
preview of another branch loads its files again. Do not share the address of a single deployment, because each one
is new.

A store that all previews use removes that first load too ([03](03-preview-site.md#one-store-for-many-sites)). Each
deployment replaces all files of a Worker, so the store must be a bucket with a Worker of its own:

1. Make an R2 bucket, and a Worker with a binding to it.
2. On `GET`, return the file with the headers that [03](03-preview-site.md#one-store-for-many-sites) lists.
3. On `PUT`, check a secret, compare the SHA-256 of the body with the name, and write with `onlyIf` so an existing
   file stays. Give the build this secret, and no key of the bucket.
4. In the build, run `irsim export --store <address>`, then `PUT` each file of `store/` that is not there yet, then
   deploy the site.

| | One address for each branch | One store for all |
|---|---|---|
| Refresh | 1 request | 1 request |
| New push to the branch | what changed | what changed |
| First visit to another branch | everything | what changed |
| To run | nothing | a Worker, a bucket, a secret, and a rule that deletes old files |
| Who can read a file | who can sign in | anyone with its address, because scripts and fonts load without cookies |
| A branch that changes its own build | can change its own preview | can add files, and cannot change one that is there |

Do not put all previews on one host under paths. The frames of the boards have no `sandbox`, so a board of one
preview could then read and change what the other previews keep in the browser. A separate host for each preview is
what keeps them apart, also when a board is open by itself.

## Good to know

- A pull request [can read the cache of `main`](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache),
  but not the one of another pull request. So the run on `main` makes the pictures once, and a pull
  request renders only the boards it changed. Until `main` has run once, each new pull request renders
  every board.

- Anyone who can push a branch to the repository can change the workflow and use the secrets, so the
  token must be able to edit Workers and nothing else.
- Boards run scripts. The preview has no server code and no data, so a board can only reach what the
  browser of the person who opened it can reach.
- One change in a shared stylesheet makes every board a board that may look different, because every
  board loads it. The comment names that file with a count. The site stays small, because the old
  version is one page and only the files that changed are stored twice.
- A pull request that takes back all its board changes no longer matches `paths`, so its last comment
  stays.
- On another host, upload the same folder, ask for a login there, and send `X-Robots-Tag: noindex`.
  `_headers` is read by Cloudflare only.
