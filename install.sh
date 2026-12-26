#!/usr/bin/env bash
set -euo pipefail

repo="kafbitai/irsim"
prefix="${IRSIM_PREFIX:-$HOME/.local/share/irsim}"
bin_dir="${IRSIM_BIN_DIR:-$HOME/.local/bin}"
requested="${IRSIM_VERSION:-latest}"
mode=remote
local_dir=""
force=0
version_flag=0

usage() {
  cat <<'USAGE'
Usage: install.sh [--version <v>] [--local [<dir>]] [--force] [-h|--help]

Flags:
  --version <v>    install release <v> (0.2.1 or v0.2.1), default the latest
  --local [<dir>]  build and install a checkout of irsim, default the folder of install.sh or the current folder
  --force          download and install a version again that is already installed
  -h, --help       print this help

Environment:
  IRSIM_PREFIX     install folder, default ~/.local/share/irsim
  IRSIM_BIN_DIR    folder of the irsim link, default ~/.local/bin
  IRSIM_VERSION    release to install, default latest, overridden by --version
  IRSIM_BROWSER    browser for check and thumbnails, default one found on PATH

Examples:
  curl -fsSL https://raw.githubusercontent.com/kafbitai/irsim/main/install.sh | bash -s -- --version 0.2.1
  ./install.sh --local
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      [ $# -ge 2 ] || { echo "install: --version needs a value" >&2; usage >&2; exit 2; }
      requested="$2"
      version_flag=1
      shift 2
      ;;
    --version=*)
      requested="${1#--version=}"
      version_flag=1
      shift
      ;;
    --local)
      mode=local
      if [ $# -ge 2 ] && [ "${2#-}" = "$2" ]; then
        local_dir="$2"
        shift 2
      else
        shift
      fi
      ;;
    --force)
      force=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "install: unknown argument $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ "$mode" = local ] && [ "$version_flag" = 1 ]; then
  echo "install: --version and --local cannot be used together" >&2
  usage >&2
  exit 2
fi

command -v node >/dev/null || { echo "install: node is required" >&2; exit 1; }
node_major="$(node -p "Number(process.versions.node.split(\".\")[0])" 2>/dev/null || echo 0)"
if [ "$node_major" -lt 22 ]; then
  echo "install: node 22 or newer is required, found $(node --version); irsim may not start" >&2
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "install: unsupported OS $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "install: unsupported architecture $(uname -m)" >&2; exit 1 ;;
esac

work="$(mktemp -d)"
stamp="$(date -u +%Y%m%d%H%M%S)-$$"
partial=""
build_lock=""
prefix_lock=""
build_group=""
cleanup() {
  trap '' INT TERM HUP
  stop_build
  rm -rf "$work"
  if [ -n "$partial" ]; then rm -rf "$partial"; fi
  if [ -n "$prefix_lock" ]; then rm -rf "$prefix_lock"; fi
  if [ -n "$build_lock" ]; then rm -rf "$build_lock"; fi
}
trap cleanup EXIT

# irsim-browser-start
# Browser detection for the install scripts. It mirrors app/src/lib/browser-path.ts: IRSIM_BROWSER,
# then the browser names on PATH, then the macOS application folders, and the first executable file
# wins. A set IRSIM_BROWSER is never replaced by another browser, so an executable file is enough to
# choose it. Nothing is downloaded.
#
# The chosen file is then run once with --version under a five second limit, only to say so when
# irsim would pick a browser that does not answer. The limit uses timeout, then a sleep watchdog, and
# skips the probe when neither is on PATH, so a file that is present and executable counts as found.
# The app itself never runs --version: it passes the path to Playwright, so a broken browser fails
# later, at the first check.
#
# install.sh is piped from curl and has no checkout to source this file from, so it carries the same
# text between the two `irsim-browser` markers. app/tests/install-browser.test.ts fails when the two
# copies differ.

irsim_executable() {
  [ -f "$1" ] && [ -x "$1" ]
}

irsim_find_browser() {
  local dir name app root platform
  local -a dirs
  platform="${1:-$(uname -s 2>/dev/null)}"
  if [ -n "${IRSIM_BROWSER:-}" ]; then
    if irsim_executable "$IRSIM_BROWSER"; then
      printf '%s\n' "$IRSIM_BROWSER"
      return 0
    fi
    return 1
  fi
  IFS=: read -r -a dirs <<<"${PATH:-}"
  for dir in ${dirs[@]+"${dirs[@]}"}; do
    [ -n "$dir" ] || continue
    for name in google-chrome google-chrome-stable chromium chromium-browser brave brave-browser microsoft-edge microsoft-edge-stable; do
      if irsim_executable "$dir/$name"; then
        printf '%s\n' "$dir/$name"
        return 0
      fi
    done
  done
  if [ "$platform" = Darwin ] || [ "$platform" = darwin ]; then
    for root in /Applications "${HOME:-}/Applications"; do
      for app in "Google Chrome.app/Contents/MacOS/Google Chrome" "Chromium.app/Contents/MacOS/Chromium" "Brave Browser.app/Contents/MacOS/Brave Browser" "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
        if irsim_executable "$root/$app"; then
          printf '%s\n' "$root/$app"
          return 0
        fi
      done
    done
  fi
  return 1
}

irsim_browser_runs() {
  local pid watchdog status=0
  irsim_executable "$1" || return 1
  if command -v timeout >/dev/null 2>&1; then
    { timeout -s KILL 5 "$1" --version </dev/null >/dev/null 2>&1 || status=1; } 2>/dev/null
    return "$status"
  fi
  command -v sleep >/dev/null 2>&1 || return 0
  (
    "$1" --version </dev/null >/dev/null 2>&1 &
    pid=$!
    ( sleep 5; kill -9 "$pid" 2>/dev/null ) </dev/null >/dev/null 2>&1 &
    watchdog=$!
    wait "$pid" || status=$?
    kill "$watchdog" 2>/dev/null || true
    wait "$watchdog" 2>/dev/null || true
    [ "$status" -eq 0 ] || exit 1
  ) 2>/dev/null
}

# irsim_warn_no_browser <prefix> [platform], the platform only to reach the macOS folders in a test.
irsim_warn_no_browser() {
  local prefix="$1" chosen
  chosen="$(irsim_find_browser "${2:-}")" || chosen=""
  if [ -z "$chosen" ]; then
    if [ -n "${IRSIM_BROWSER:-}" ]; then
      printf '%s: IRSIM_BROWSER is set to %s, which is not an executable file, and irsim uses no other browser\n' "$prefix" "$IRSIM_BROWSER" >&2
    else
      printf '%s: no Chrome, Chromium, Brave or Edge on PATH or in the macOS application folders\n' "$prefix" >&2
    fi
  elif ! irsim_browser_runs "$chosen"; then
    printf '%s: irsim uses %s, which is executable but did not answer --version (non-zero exit or over 5s)\n' "$prefix" "$chosen" >&2
  else
    return 0
  fi
  printf '%s: check and thumbnails need a browser that runs, see https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers\n' "$prefix" >&2
  printf '%s: the install finished, this is a warning only\n' "$prefix" >&2
}
# irsim-browser-end

# The build runs in its own process group. A signal that reaches only this script would otherwise
# leave the build writing to dist after the lock is gone.
run_build() {
  local script="$1" log="$2" status=0
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
  set -m
  { "$script" </dev/null | tee "$log"; } &
  build_group=$!
  set +m
  printf '%s' "$build_group" > "$build_lock/build"
  wait "$build_group" || status=$?
  stop_build
  trap - INT TERM HUP
  return "$status"
}

stop_build() {
  local tries=0
  [ -n "$build_group" ] || return 0
  kill -TERM -- "-$build_group" 2>/dev/null || true
  while kill -0 -- "-$build_group" 2>/dev/null; do
    if [ "$tries" -ge 50 ]; then
      kill -KILL -- "-$build_group" 2>/dev/null || true
      break
    fi
    sleep 0.1
    tries=$((tries + 1))
  done
  build_group=""
}

# A killed install can leave its build running, and that build still holds the lock.
lock_held() {
  local pid="$1" build="$2"
  { [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; } || { [ -n "$build" ] && kill -0 -- "-$build" 2>/dev/null; }
}

# The mkdir of uutils coreutils (Ubuntu 26.04) can succeed for two processes that create the same
# folder at the same time, so the lock uses the system call through node.
make_lock() {
  node -e 'require("node:fs").mkdirSync(process.argv[1])' "$1" 2>/dev/null
}

# The lock folder and its pid file are the ones irsim update uses.
take_lock() {
  local lock="$1" pid="" build="" waited=0 unreadable=0
  mkdir -p "$(dirname "$lock")"
  while ! make_lock "$lock"; do
    if [ ! -w "$(dirname "$lock")" ]; then
      echo "install: cannot write to $(dirname "$lock")" >&2
      exit 1
    fi
    pid="$(cat "$lock/pid" 2>/dev/null || true)"
    build="$(cat "$lock/build" 2>/dev/null || true)"
    if lock_held "$pid" "$build"; then
      unreadable=0
      kill -0 "$pid" 2>/dev/null || pid="$build"
      if [ "$waited" = 0 ]; then echo "install: waiting for another install or update (pid $pid)"; fi
    elif [ -n "$pid" ] || [ "$unreadable" -ge 5 ]; then
      if mv "$lock" "$lock.$$" 2>/dev/null; then
        if [ "$(cat "$lock.$$/pid" 2>/dev/null || true)" = "$pid" ]; then
          rm -rf "$lock.$$"
        else
          mv "$lock.$$" "$lock"
        fi
        continue
      fi
    else
      unreadable=$((unreadable + 1))
    fi
    if [ "$waited" -ge 900 ]; then
      echo "install: gave up after 15 minutes, remove $lock if no install is running" >&2
      exit 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
  printf '%s' "$$" > "$lock/pid"
}

lock_prefix() {
  take_lock "$prefix/.update.lock"
  prefix_lock="$prefix/.update.lock"
}

# A server reads its files from its folder for as long as it runs, so an install never writes to a
# folder that exists.
extract() {
  local tarball="$1" target="$2" version="$3"
  if [ -e "$target" ]; then
    echo "install: $target already exists" >&2
    exit 1
  fi
  partial="$target.partial"
  rm -rf "$partial"
  mkdir -p "$partial"
  tar -xzf "$tarball" -C "$partial" --strip-components=1
  printf '%s-%s\n' "$version" "$stamp" > "$partial/BUILD"
  if ! "$partial/bin/irsim" version >/dev/null; then
    echo "install: the new build does not start, the current install is unchanged" >&2
    exit 1
  fi
  mv "$partial" "$target"
  partial=""
}

link_bin() {
  mkdir -p "$bin_dir"
  if [ "$(readlink "$bin_dir/irsim" 2>/dev/null || true)" != "$prefix/current/bin/irsim" ]; then
    ln -sfn "$prefix/current/bin/irsim" "$bin_dir/irsim"
  fi
}

activate() {
  local name="$1"
  ln -sfn "$name" "$prefix/.current.new"
  # mv -T is GNU only, and mv without it moves the link into the folder that current points at.
  node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$prefix/.current.new" "$prefix/current"
  link_bin
}

installs() {
  local command="$1" script="$prefix/current/bin/lib/installs.mjs"
  shift
  [ -f "$script" ] || return 0
  node "$script" "$command" "$prefix" "$@" || echo "install: the $command step failed, the install itself finished" >&2
}

# The folder that holds release $1: the current one, the newest one from --force, or <version>.
installed_release() {
  local version="$1" current name found=""
  current="$(readlink "$prefix/current" 2>/dev/null || true)"
  case "$current" in
    "$version" | "$version+release."*) found="$current" ;;
    *)
      for name in "$prefix/$version" "$prefix/$version+release."*; do
        case "$name" in *.partial) continue ;; esac
        if [ -x "$name/bin/irsim" ]; then found="${name##*/}"; fi
      done
      ;;
  esac
  if [ -n "$found" ] && [ -x "$prefix/$found/bin/irsim" ]; then printf '%s\n' "$found"; fi
}

finish() {
  case ":$PATH:" in
    *":$bin_dir:"*) ;;
    *) echo "install: add $bin_dir to PATH" ;;
  esac
  cat <<'MSG'

next:
  irsim init
  claude plugin marketplace add kafbitai/irsim && claude plugin install irsim@kafbit
MSG
  if command -v agy >/dev/null 2>&1; then
    echo "  irsim connect antigravity"
  fi
  irsim_warn_no_browser install
  installs servers
}

install_remote() {
  local tag version asset target name previous use_gh=0
  if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
    use_gh=1
  else
    command -v curl >/dev/null || { echo "install: curl or an authenticated gh is required" >&2; exit 1; }
  fi

  if [ "$requested" = latest ]; then
    if [ "$use_gh" = 1 ]; then
      tag="$(gh release view --repo "$repo" --json tagName --jq .tagName)"
    else
      tag="$(curl -fsSL "https://api.github.com/repos/$repo/releases/latest" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
      [ -n "$tag" ] || { echo "install: could not read the latest release of $repo" >&2; exit 1; }
    fi
  else
    tag="v${requested#v}"
    if [ "$use_gh" = 1 ]; then
      if ! gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
        echo "install: no release $tag in $repo" >&2
        gh release list --repo "$repo" --limit 10 >&2 || true
        exit 1
      fi
    elif ! curl -fsSL "https://api.github.com/repos/$repo/releases/tags/$tag" >/dev/null 2>&1; then
      echo "install: no release $tag in $repo" >&2
      exit 1
    fi
  fi
  version="${tag#v}"
  asset="irsim-$version-$os-$arch.tar.gz"

  if [ "$force" = 0 ] && [ -n "$(installed_release "$version")" ]; then
    lock_prefix
    name="$(installed_release "$version")"
    if [ -n "$name" ]; then
      if [ "$(readlink "$prefix/current" 2>/dev/null || true)" = "$name" ]; then
        link_bin
        echo "install: irsim $version is already installed in $prefix/$name"
      else
        activate "$name"
        echo "install: switched to irsim $version"
      fi
      finish
      exit 0
    fi
  fi

  echo "install: downloading $asset"
  if [ "$use_gh" = 1 ]; then
    gh release download "$tag" --repo "$repo" --pattern "$asset" --dir "$work"
  else
    curl -fsSL -o "$work/$asset" "https://github.com/$repo/releases/download/$tag/$asset"
  fi
  [ -n "$prefix_lock" ] || lock_prefix
  name="$version"
  if [ -e "$prefix/$name" ]; then name="$version+release.$stamp"; fi
  target="$prefix/$name"
  previous="$(readlink "$prefix/current" 2>/dev/null || true)"
  extract "$work/$asset" "$target" "$version"
  activate "$name"
  installs prune "$previous"
  echo "install: irsim $version installed in $target"
  finish
}

install_local() {
  local dir="" self="" output tarball name version target previous
  if [ -n "$local_dir" ]; then
    dir="$local_dir"
  else
    self="${BASH_SOURCE[0]:-}"
    if [ -n "$self" ] && [ -f "$self" ] && [ -f "$(cd "$(dirname "$self")" && pwd)/scripts/build-release.sh" ]; then
      dir="$(cd "$(dirname "$self")" && pwd)"
    else
      dir="$PWD"
    fi
  fi
  if [ ! -f "$dir/scripts/build-release.sh" ]; then
    echo "install: --local needs a checkout of irsim (no scripts/build-release.sh in $dir)" >&2
    exit 1
  fi
  dir="$(cd "$dir" && pwd)"
  command -v bun >/dev/null || { echo "install: bun is required for --local, see https://bun.sh" >&2; exit 1; }

  take_lock "$dir/dist/.install.lock"
  build_lock="$dir/dist/.install.lock"
  echo "install: building irsim in $dir"
  output="$work/build.log"
  run_build "$dir/scripts/build-release.sh" "$output"
  tarball="$(tail -n 1 "$output")"
  tarball="${tarball#build-release: }"
  [ -f "$tarball" ] || { echo "install: build-release did not produce a tarball" >&2; exit 1; }

  name="$(basename "$tarball" .tar.gz)"
  version="$(tar -xzOf "$tarball" "$name/VERSION" 2>/dev/null | tr -d '[:space:]' || true)"
  if [ -z "$version" ]; then
    version="${name#irsim-}"
    version="${version%-"$os"-"$arch"}"
  fi

  lock_prefix
  name="$version+local.$stamp"
  target="$prefix/$name"
  previous="$(readlink "$prefix/current" 2>/dev/null || true)"
  extract "$tarball" "$target" "$version"
  activate "$name"
  installs prune "$previous"
  echo "install: irsim $version (local build of $dir) installed in $target"
  finish
}

if [ "$mode" = local ]; then
  install_local
else
  install_remote
fi
